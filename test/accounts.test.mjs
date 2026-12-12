import assert from 'node:assert/strict'
import {mkdtemp, rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {test} from 'node:test'
import {createPlatform} from '../server/api.mjs'
import {registerPublishing} from '../server/publishing.mjs'

test('原匿名项目认领后可跨浏览器读写，恢复码撤销旧会话', async t => {
  const root = await mkdtemp(join(tmpdir(), 'forma-account-'))
  const origin = 'http://localhost:3000'
  const config = {root, platformOrigin:origin, artifactOrigin:'http://127.0.0.1:3001', fixture:true}
  let platform = await createPlatform(config, {}, [registerPublishing])
  t.after(async () => {
    await platform.artifact.close()
    await platform.app.close()
    await rm(root,{recursive:true,force:true})
  })
  function browser() {
    const cookies = new Map()
    return async (path, body, status = 200) => {
      const response = await platform.app.inject({
        url:'/api' + path, method:body ? 'POST' : 'GET', payload:body,
        headers:{origin,cookie:[...cookies.values()].join('; ')}
      })
      for (const value of [].concat(response.headers['set-cookie'] ?? [])) {
        const pair = value.split(';')[0]
        cookies.set(pair.split('=')[0],pair)
      }
      assert.equal(response.statusCode,status,response.body)
      return response.json()
    }
  }
  const original = browser()
  const other = browser()
  const initial = await original('/home')
  const {id} = await original('/projects',{template:initial.example.id})
  const folder = await original('/folders',{name:'读书应用'})
  await original('/projects/'+id+'/folder',{folder:folder.id})
  await original('/projects/'+id+'/favorite',{saved:true})
  assert.equal((await other('/home')).folders.length,0)
  const {url} = await original('/projects/' + id + '/publish',{})
  const publicPath = new URL(url).pathname
  const signup = await platform.artifact.inject({method:'POST',url:publicPath+'_data/registrations',
    payload:{fields:{name:'迁移读者',event:'周末共读'},key:'before-claim'}})
  assert.equal(signup.statusCode,200,signup.body)
  const records = await original('/projects/'+id+'/records')
  assert.equal(records[0].value.name,'迁移读者')
  const details = {email:'reader@example.test',display:'读者',password:'correct-passphrase'}
  const {recovery} = await original('/session/register',details)
  assert.equal((await original('/home')).claimable,1)
  assert.deepEqual(await original('/session/claim',{}),{claimed:1})
  assert.deepEqual(await original('/session/claim',{}),{claimed:0})
  await original('/account',{display:'新名称',theme:'light',mode:'plan'})
  await other('/session/login',details)
  const accountHome = await other('/home')
  assert.equal(accountHome.account.display,'新名称')
  assert.equal(accountHome.projects[0].favorite,1)
  assert.equal(accountHome.projects[0].folder,folder.id)
  assert.equal(accountHome.folders[0].name,'读书应用')
  assert.equal((await other('/projects/' + id)).publicUrl,url)
  await platform.artifact.close()
  await platform.app.close()
  platform = await createPlatform(config, {}, [registerPublishing])
  assert.equal((await other('/home')).projects[0].id,id)
  assert.equal((await platform.artifact.inject(new URL(url).pathname)).statusCode,200)
  assert.deepEqual(await other('/projects/'+id+'/records'),records)
  await original('/session/reset',{...details,password:'new-correct-passphrase',recovery})
  await other('/projects/' + id,undefined,404)
})

test('工作区邀请只能使用一次，移除成员撤销已有预览权限', async t => {
  const root = await mkdtemp(join(tmpdir(), 'forma-team-'))
  const origin = 'http://localhost:3000'
  const {app,artifact} = await createPlatform({root, platformOrigin:origin,artifactOrigin:'http://127.0.0.1:3001',fixture:true}, {}, [registerPublishing])
  t.after(async () => {await artifact.close();await app.close();await rm(root,{recursive:true,force:true})})
  function client() {
    const jar = new Map()
    return async (path, payload, status=200) => {
      const response = await app.inject({url:'/api' + path,method:payload ? 'POST' : 'GET',payload,
        headers:{origin,cookie:[...jar.values()].join('; ')}})
      for (const cookie of [].concat(response.headers['set-cookie'] ?? [])) {
        const pair = cookie.split(';')[0]
        jar.set(pair.split('=')[0],pair)
      }
      assert.equal(response.statusCode,status,response.body)
      return response.json()
    }
  }
  const owner = client()
  const reader = client()
  const editor = client()
  await owner('/session/register',{email:'owner@example.test',display:'负责人',password:'some-password'})
  const {account} = await reader('/session/register',{email:'view@example.test',display:'查看者',password:'some-password'})
  await editor('/session/register',{email:'edit@example.test',display:'编辑者',password:'some-password'})
  const team = await owner('/workspaces',{name:'团队'})
  const {example} = await owner('/home')
  const {id} = await owner('/projects',{template:example.id})
  const route = '/projects/' + id
  const viewerInvite = (await owner('/workspaces/' + team.id + '/invite',{role:'viewer'})).url.split('=')[1]
  await reader('/workspaces/join',{token:viewerInvite})
  await editor('/workspaces/join',{token:viewerInvite},404)
  const editorInvite = (await owner('/workspaces/' + team.id + '/invite',{role:'editor'})).url.split('=')[1]
  await editor('/workspaces/join',{token:editorInvite})
  const info = await reader(route)
  assert.equal((await reader('/workspace-storage?workspace=all&project='+id)).projects[0].id,id)
  await reader('/workspaces/'+team.id+'/rename',{name:'只读修改',description:'x'},404)
  await owner('/workspaces/'+team.id+'/rename',{name:'团队',description:'x'.repeat(501)},400)
  assert.equal((await owner('/home')).workspace.description,'')
  const preview = new URL(info.versions[0].previewUrl)
  assert.equal((await artifact.inject(preview.pathname)).statusCode,200)
  assert.equal((await artifact.inject('/preview/' + info.draft + '/')).statusCode,404)
  await reader(route + '/rename',{title:'越权'},403)
  await editor(route + '/records',undefined,403)
  await editor(route + '/publish',{},403)
  await editor(route + '/rename',{title:'新名称'})
  await editor(route + '/archive',{})
  assert.equal((await owner(route)).archived,1)
  await editor(route + '/restore-project',{})
  assert.equal((await reader(route)).title,'新名称')
  const planning = await editor(route+'/runs',{mode:'plan',prompt:'调整活动安排'})
  await owner('/workspaces/' + team.id + '/remove',{account:account.id})
  await reader(route,undefined,404)
  const storage=await reader('/workspace-storage?workspace=all&project='+id)
  assert.deepEqual(storage.entries,[])
  assert.deepEqual(storage.projects,[])
  await reader(route+'/runs/'+planning.runId+'/events',undefined,404)
  assert.equal((await artifact.inject(preview.pathname)).statusCode,404)
})
