import {test} from 'node:test'
import assert from 'node:assert/strict'
import {mkdtemp, rm, readFile, writeFile, readdir} from 'node:fs/promises'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {setTimeout as delay} from 'node:timers/promises'
import {unzipSync} from 'fflate'
import {createPlatform} from '../server/api.mjs'
import {registerVersionRoutes} from '../server/versions.mjs'
import {registerPublishing} from '../server/publishing.mjs'

const origin = 'http://localhost:3100'
const file = (path, text) => ({path, content:Buffer.from(text).toString('base64')})
const index = file('index.html', '<!doctype html><title>测试站点</title><h1>保留原文</h1><script src="app.js"></script>')

async function setup(t) {
  const root = await mkdtemp(join(tmpdir(),'forma-import-'))
  const config = {root, fixture:true, platformOrigin:origin, artifactOrigin:'http://127.0.0.1:3101'}
  const {app, artifact} = await createPlatform(config, {
    async generate({dir}) {
      const entry = join(dir, 'index.html')
      const html = await readFile(entry, 'utf8')
      assert.match(html, /保留原文/)
      await writeFile(entry, html.replace('保留原文','已完成优化'))
      return '已完成标题修改'
    }
  }, [registerVersionRoutes, registerPublishing])
  t.after(async () => {
    await artifact.close()
    await app.close()
    await rm(root, {recursive:true,force:true})
  })
  const session = await app.inject('/api/home')
  const cookie = session.headers['set-cookie'].split(';')[0]
  const request = (path, payload, key) => app.inject({
    url:'/api'+path, method:payload ? 'POST' : 'GET', payload,
    headers:{origin,cookie,...(key ? {'idempotency-key':key} : {})}
  })
  const call = async (...args) => {
    const response = await request(...args)
    assert.equal(response.statusCode, 200, response.body.slice(0,200))
    return response.json()
  }
  return {root, app, artifact, request, call}
}

test('上传源码后可迭代、查看差异、恢复、发布和再次导入导出包', async t => {
  const {root, app, artifact, request, call} = await setup(t)
  const folder = await call('/folders', {name:'原型'})
  const initial = await readdir(join(root,'versions'))
  const script = file('app.js','document.body.dataset.loaded = "yes"')
  const payload = {title:'示例', folder:folder.id, files:[index,script,file('images/星星.png',[137,80,78,71])]}
  const [result, retry] = await Promise.all([1,2].map(() => call('/projects/import', payload, 'import-request-1')))
  assert.deepEqual(result, retry)
  const {id, version} = result
  const route = '/projects/' + id
  assert.equal((await readdir(join(root,'versions'))).length,initial.length+1)
  const home = await call('/home')
  assert.equal(home.projects.length,1)
  assert.equal(home.projects[0].folder, folder.id)
  assert.equal(home.credits.available,8)
  assert.equal((await app.inject('/api' + route)).statusCode,404)
  const project = await call(route)
  assert.equal(project.draft,version)
  const path = new URL(project.versions[0].previewUrl).pathname
  assert.match((await artifact.inject(path)).body,/保留原文/)
  assert.equal((await artifact.inject(path + 'images/' + encodeURIComponent('星星.png'))).statusCode,200)
  assert.equal((await artifact.inject(path + 'package.json')).statusCode,404)
  const {runId} = await call(route + '/runs', {prompt:'优化标题'})
  let next
  for (let attempt=0;attempt<100;attempt++) {
    next = await call(route)
    if (next.runs[0].state === 'succeeded') break
    await delay(80)
  }
  assert.equal(next.draft, runId)
  assert.equal(next.versions[0].parent, version)
  const changed = await call(route+'/versions/'+runId+'/file?path=index.html')
  assert.match(changed.diff,/保留原文/)
  assert.match(changed.diff,/已完成优化/)
  const {url} = await call(route + '/publish', {})
  await call(route+'/versions/'+version+'/restore', {})
  assert.equal((await call(route)).versions[0].source,version)
  assert.match((await artifact.inject(new URL(url).pathname)).body,/已完成优化/)
  const download = await request(route+'/versions/'+version+'/export')
  const bundle = unzipSync(download.rawPayload)
  assert.equal(Buffer.from(bundle['app.js']).toString('base64'),script.content)
  assert.equal(JSON.parse(Buffer.from(bundle['forma-export.json'])).version,version)
  const upload = {base:version,draft:(await call(route)).draft,files:[index,file('app.js','// external edits')]}
  const saved = await call(route+'/import',upload,'return-request-1')
  assert.deepEqual(await call(route+'/import',upload,'return-request-1'),saved)
  assert.equal((await request(route+'/import',upload)).statusCode,409)
  const returned = await call(route)
  assert.equal(returned.draft,saved.version)
  assert.equal(returned.versions[0].parent,version)
  assert.equal(returned.published,runId)
  assert.equal(returned.folder,folder.id)
  const files = Object.entries(bundle).filter(([name]) => ['index.html','app.js'].includes(name))
    .map(([path,bytes]) => file(path,bytes))
  const copy = await call('/projects/import',{title:'再导入',files})
  assert.notEqual(copy.id,id)
})

test('拒绝非法路径、配置、重复文件和错误的后端声明，失败后无残留', async t => {
  const {root, request, call} = await setup(t)
  const initial = await readdir(join(root,'versions'))
  for (const path of ['../test.js','a\\b.js','.env','src/.env.js','/app.js','package.json',
    'node_modules/entry.js','postcss.config.js','backend/.env.js','Index.html','C:/project/file.js']) {
    const reply = await request('/projects/import',{title:'失败示例',files:[index,file(path,'sample')]})
    assert.equal(reply.statusCode,400,path)
  }
  for (const files of [[file('app.js','text')],[index,file('app.json','{')],[index,file('backend/index.mjs','')]]) {
    assert.equal((await request('/projects/import',{title:'无效',files})).statusCode,400)
  }
  for(const dependency of ['file:../../secret','git+ssh://example/repo','https://example.com/foo.tgz']) {
    const files=[index,file('package.json',JSON.stringify({dependencies:{foo:dependency}}))]
    assert.equal((await request('/projects/import',{title:'外部地址',files})).statusCode,400)
  }
  const large = file('large.js',Buffer.alloc(192*1024+1,65))
  assert.equal((await request('/projects/import',{title:'无效',files:[index,large]})).statusCode,413)
  assert.equal((await call('/home')).projects.length,0)
  assert.deepEqual(await readdir(join(root,'versions')),initial)
})

test('依赖不可用时保留可修复的源码并阻止发布失败构建', async t => {
  const {request, call} = await setup(t)
  const files = [file('index.html','<script type="module" src="/main.js"></script>'),
    file('main.js',"import 'unavailable-project-dependency'")]
  const {id, version} = await call('/projects/import',{title:'需要适配',files})
  const route = '/projects/'+id
  const project = await call(route)
  assert.equal(project.versions[0].previewUrl,null)
  assert.match(project.messages[0].text,/首次构建未通过/)
  assert.equal((await request(route+'/publish',{})).statusCode,409)
  const source = await call(route+'/versions/'+version+'/file?path=main.js')
  assert.match(source.text,/unavailable-project-dependency/)
})
