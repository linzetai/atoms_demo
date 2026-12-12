import assert from 'node:assert/strict'
import {test} from 'node:test'
import {mkdtemp, rm, stat} from 'node:fs/promises'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {createPlatform} from '../server/api.mjs'

test('GitHub 连接按账户和工作区隔离，凭据加密，读取、刷新、撤销和断开', async t => {
  const root = await mkdtemp(join(tmpdir(),'atoms-github-'))
  const origin = 'http://localhost:3000'
  const token = 'github_pat_fixture_only_abcdefghijkl'
  let upstream = 200
  let repoId = 17
  const data = {full_name:'sample/docs', default_branch:'main', language:'TypeScript', private:true, description:'示例'}
  const config = {root,platformOrigin:origin,artifactOrigin:'http://127.0.0.1:3001',fixture:true,
    githubFetch: async (url, options) => {
      assert.equal(options.redirect,'manual')
      assert.match(url,/^https:\/\/api\.github\.com\/repos\/sample\/docs(\/readme)?$/)
      assert.equal(options.headers.Authorization,'Bearer '+token)
      return Response.json(url.endsWith('/readme')
        ? {encoding:'base64',content:Buffer.from('# 仓库说明').toString('base64')}
        : {...data,id:repoId},{status:upstream})
    }}
  let platform = await createPlatform(config,{})
  async function close() {await platform.artifact.close();await platform.app.close()}
  t.after(async()=>{await close();await rm(root,{recursive:true,force:true})})
  function browser() {
    const jar = new Map()
    return async (path,body,status=200) => {
      const response = await platform.app.inject({url:'/api'+path,method:body?'POST':'GET',payload:body,
        headers:{origin,cookie:[...jar.values()].join('; ')}})
      for (const cookie of [].concat(response.headers['set-cookie'] ?? [])) {
        const pair=cookie.split(';')[0]
        jar.set(pair.split('=')[0],pair)
      }
      assert.equal(response.statusCode,status,response.body)
      assert.ok(!response.body.includes(token))
      return response.json()
    }
  }
  const owner=browser(), other=browser(), base='/connectors/github'
  await owner(base,undefined,401)
  for(const [call,name] of [[owner,'owner'],[other,'other']]) await call('/session/register',{email:name+'@example.test',display:name,password:'connector-password'})
  const personal=(await owner('/home')).workspace.id
  await owner(base+'/connect',{repository:'https://example.org/sample/docs'},400)
  const connected=await owner(base+'/connect',{repository:'https://github.com/sample/docs.git',token})
  assert.equal(connected.repository.branch,'main')
  const stored=platform.db.get('SELECT credential FROM github_connections').credential
  assert.ok(stored && !stored.includes(token))
  assert.equal((await stat(join(root,'github-connector.key'))).mode & 0o777,0o600)
  await close()
  platform=await createPlatform(config,{})
  assert.equal((await owner(base)).repository.name,'sample/docs')
  assert.equal((await other(base)).repository,null)
  await owner('/workspaces',{name:'另一工作区'})
  assert.equal((await owner(base)).repository,null)
  await owner('/workspaces/select',{id:personal})
  assert.match((await owner(base+'/reference',{})).text,/# 仓库说明/)
  data.default_branch='trunk'
  assert.equal((await owner(base+'/refresh',{})).repository.branch,'trunk')
  upstream=401
  await owner(base+'/reference',{},422)
  await owner(base+'/connect',{repository:'sample/docs',token},422)
  assert.equal((await owner(base)).repository.name,'sample/docs')
  upstream=200
  repoId=99
  await owner(base+'/refresh',{},409)
  await owner(base+'/disconnect',{})
  assert.equal((await owner(base)).repository,null)
  await owner(base+'/reference',{},409)
})
