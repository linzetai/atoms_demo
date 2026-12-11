import {test} from 'node:test'
import assert from 'node:assert/strict'
import {mkdtemp,rm,writeFile} from 'node:fs/promises'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {createPlatform} from '../server/api.mjs'
import {registerPublishing} from '../server/publishing.mjs'

import {registerVersionRoutes} from '../server/versions.mjs'

test('访客私有集合按项目、环境及访客隔离，重试创建不会重复', async t => {
  const root = await mkdtemp(join(tmpdir(),'forma-data-'))
  const origin = 'http://localhost:3000'
  const config = {root,fixture:true,platformOrigin:origin,artifactOrigin:'http://127.0.0.1:3001'}
  const start = () => createPlatform(config,{},[registerPublishing,registerVersionRoutes])
  let {app,artifact} = await start()
  t.after(async () => {await artifact.close();await app.close();await rm(root,{recursive:true,force:true})})
  const first = await app.inject('/api/home')
  const owner = first.headers['set-cookie'].split(';')[0]
  const other = (await app.inject('/api/home')).headers['set-cookie'].split(';')[0]
  const post = async (cookie,path,payload,status=200) => {
    const reply = await app.inject({method:'POST',url:'/api'+path,headers:{cookie,origin},payload})
    assert.equal(reply.statusCode,status,reply.body)
    return reply.json()
  }
  const {id} = await post(owner,'/projects',{template:first.json().example.id})
  const route = '/projects/'+id
  const project = (await app.inject({url:'/api'+route,headers:{cookie:owner}})).json()
  const data = {collections:{tasks:{mode:'private',fields:{title:'string',done:'boolean'}}}}
  await writeFile(join(root,'versions',project.draft,'source','app.json'),JSON.stringify(data))
  const {url} = await post(owner,route+'/publish',{})
  const live = '/app-data' + new URL(url).pathname.replace(/\/$/,'')
  const query = (action,extra={}) => ({collection:'tasks',action,...extra})
  const create = query('create',{key:'demo-record',fields:{title:'阅读',done:false}})
  const record = await post(owner,live,create)
  assert.deepEqual(await post(owner,live,create),record)
  assert.deepEqual(await post(other,live,query('list')),[])
  await post(other,live,query('update',{id:record.id,fields:{done:true}}),404)
  await post(other,live,query('delete',{id:record.id}),404)
  const updated = await post(owner,live,query('update',{id:record.id,fields:{done:true}}))
  assert.deepEqual(await post(owner,live,query('list')),[updated])
  const preview = '/app-data/preview/'+project.draft
  assert.deepEqual(await post(owner,preview,query('list',{ticket:project.versions[0].ticket})),[])
  await post(owner,preview,query('list'),404)
  const previewRecord = await post(owner,preview,{...create,ticket:project.versions[0].ticket})
  const storedInPreview = async () => {
    const info = (await app.inject({url:'/api'+route,headers:{cookie:owner}})).json()
    const version = info.versions.find(v => v.id === info.draft)
    return post(owner,'/app-data/preview/'+version.id,query('list',{ticket:version.ticket}))
  }
  const history = route+'/versions/'+project.draft
  await post(owner,history+'/restore',{})
  assert.equal((await post(owner,route+'/publish',{})).url,url)
  assert.deepEqual(await storedInPreview(),[previewRecord])
  const clone = await post(owner,history+'/clone',{})
  const cloned = await post(owner,'/projects/'+clone.id+'/publish',{})
  assert.deepEqual(await post(owner,'/app-data'+new URL(cloned.url).pathname.slice(0,-1),query('list')),[])
  await artifact.close()
  await app.close()
  ;({app,artifact} = await start())
  assert.deepEqual(await storedInPreview(),[previewRecord])
  assert.deepEqual(await post(owner,live,query('list')),[updated])
  assert.deepEqual((await app.inject({url:'/api'+route+'/records',headers:{cookie:owner}})).json(),[])
  await post(owner,live,query('delete',{id:record.id}))
  assert.deepEqual(await post(owner,live,query('list')),[])
})
