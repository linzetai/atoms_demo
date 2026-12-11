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
  const {url} = await original('/projects/' + id + '/publish',{})
  const details = {email:'reader@example.test',display:'读者',password:'correct-passphrase'}
  const {recovery} = await original('/session/register',details)
  assert.equal((await original('/home')).claimable,1)
  assert.deepEqual(await original('/session/claim',{}),{claimed:1})
  assert.deepEqual(await original('/session/claim',{}),{claimed:0})
  await original('/account',{display:'新名称',theme:'light',mode:'plan'})
  await other('/session/login',details)
  assert.equal((await other('/home')).account.display,'新名称')
  assert.equal((await other('/projects/' + id)).publicUrl,url)
  await platform.artifact.close()
  await platform.app.close()
  platform = await createPlatform(config, {}, [registerPublishing])
  assert.equal((await other('/home')).projects[0].id,id)
  assert.equal((await platform.artifact.inject(new URL(url).pathname)).statusCode,200)
  await original('/session/reset',{...details,password:'new-correct-passphrase',recovery})
  await other('/projects/' + id,undefined,404)
})
