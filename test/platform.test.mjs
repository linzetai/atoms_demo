import assert from 'node:assert/strict'
import {execFile} from 'node:child_process'
import {promisify} from 'node:util'
import {mkdtemp, rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {setTimeout} from 'node:timers/promises'
import {test} from 'node:test'
import {unzipSync} from 'fflate'
import {issueCode} from '../server/credits.mjs'
import {createPlatform} from '../server/api.mjs'
import {fixtureGenerate} from '../server/fixture.mjs'
import {registerVersionRoutes} from '../server/versions.mjs'
import {registerPublishing} from '../server/publishing.mjs'
import {registerRace} from '../server/race.mjs'

const plugins = [registerVersionRoutes, registerPublishing, registerRace]

test('项目权限、计划幂等、失败重试、版本、数据与赛马', {timeout: 50_000}, async t => {
  const root = await mkdtemp(join(tmpdir(), 'atoms-api-'))
  const platformOrigin = 'http://localhost:3000'
  const artifactOrigin = 'http://127.0.0.1:3001'
  const config = {root, platformOrigin, artifactOrigin, fixture: true, race: true, modelId: 'fixture', logErrors: true}
  const override = {async generate(context) {
    if (context.run.lane === 'A' && context.run.prompt === '仅让 A 失败') throw new Error('注入候选故障')
    return fixtureGenerate(context)
  }}
  let {app,artifact,db} = await createPlatform(config, override, plugins)
  t.after(async () => {
    await artifact.close()
    await app.close()
    await rm(root, {recursive: true, force: true})
  })
  const home = await app.inject('/api/home')
  let cookie = home.headers['set-cookie'].split(';')[0]
  const query = (url, data, key) => app.inject({
    url: '/api' + url, method: data ? 'POST' : 'GET', headers: {cookie, origin: platformOrigin, ...(key ? {'idempotency-key':key} : {})}, payload: data
  })
  const call = async (url, data) => {
    const response = await query(url, data)
    assert.equal(response.statusCode, 200, response.body)
    return response.json()
  }
  assert.equal((await call('/home')).credits.available,8)
  const account = await query('/session/register',{email:'billing@example.test',display:'计费用例',password:'strong-password'})
  cookie += '; ' + account.headers['set-cookie'].split(';')[0]
  assert.equal((await call('/home')).credits.available,20)
  const code = issueCode(db)
  const pair = await Promise.all([call('/credits/redeem',{code}),call('/credits/redeem',{code})])
  assert.deepEqual(pair[0],pair[1])
  assert.deepEqual(await call('/credits/payments'),[{expires:pair[0].expires}])
  assert.equal((await call('/home')).credits.available,120)
  const viewport = {width:390,height:778,input:'touch',from:'compact'}
  const request = {mode:'plan',prompt:'做活动报名',viewport}
  const firstRequest = (await query('/projects',request,'create-test-001')).json()
  assert.deepEqual((await query('/projects',request,'create-test-001')).json(),firstRequest)
  const {id,runId} = firstRequest
  assert.deepEqual(JSON.parse(db.get("SELECT text FROM events WHERE run=? AND kind='viewport'",runId).text),viewport)
  const route = '/projects/' + id
  const wait = async (id, state = 'succeeded') => {
    for (let attempt=0; attempt<160; attempt++) {
      const project = await call(route)
      const run = project.runs.find(item => item.id === id)
      if (!['queued','running'].includes(run?.state)) {
        assert.equal(run?.state, state, run?.error)
        return project
      }
      await setTimeout(75)
    }
    assert.fail('运行超时')
  }
  assert.equal((await app.inject('/api' + route)).statusCode,404)
  assert.equal((await app.inject({method:'POST',url:'/api'+route+'/publish',headers:{cookie,origin:artifactOrigin}})).statusCode,403)
  await wait(runId)
  const approve = '/plans/' + runId + '/approve'
  await call(route + '/plans/' + runId + '/revise', {text:'补充上限'})
  assert.equal((await call(route)).plans[0].text,'补充上限')
  const first = await call(route + approve, {})
  assert.deepEqual(await call(route + approve, {text:'重复批准'}),first)
  const ready = await wait(first.runId)
  assert.match(ready.runs.find(run => run.id === first.runId).prompt,/补充上限/)
  const v1 = ready.draft
  assert.ok(v1)
  const events = (await query(route + '/runs/' + first.runId + '/events')).body
  assert.match(events,/构建完成/)
  const cursor = [...events.matchAll(/^id: (\d+)/gm)].at(-1)[1]
  const replay = await query(route + '/runs/' + first.runId + '/events?after=' + cursor)
  assert.doesNotMatch(replay.body,/^id:/m)
  const bad = await call(route + '/runs', {prompt:'[fail]'})
  assert.equal((await wait(bad.runId,'failed')).draft,v1)
  const cancelled = await call(route + '/runs', {prompt:'取消后的旧版仍然可用'})
  await call(route + '/runs/' + cancelled.runId + '/cancel',{})
  assert.equal((await wait(cancelled.runId,'cancelled')).draft,v1)
  const retried = await call(route + '/runs/' + bad.runId + '/retry', {})
  assert.equal((await wait(retried.runId,'failed')).draft,v1)
  const {url} = await call(route + '/publish', {})
  const publicPath = new URL(url).pathname
  assert.equal((await artifact.inject(publicPath)).statusCode,200)
  const send = (path,key,name) => artifact.inject({method:'POST',url:path + '_data/registrations',payload:{key,fields:{name}}})
  assert.equal((await send(publicPath,'unique-public','线上用户')).statusCode,200)
  assert.equal((await send(publicPath,'unique-public','重复提交')).statusCode,200)
  assert.equal((await send(new URL(ready.versions.find(item => item.id === v1).previewUrl).pathname,'unique-preview','预览用户')).statusCode,200)
  const records = await call(route + '/records')
  assert.deepEqual(records.map(row => row.environment),['preview','live'])
  assert.equal((await artifact.inject(publicPath + '_data/registrations')).statusCode,404)
  const race = await call(route + '/race', {prompt:'并行改版'})
  await wait(race.runs[0])
  const candidates = await wait(race.runs[1])
  assert.equal(candidates.draft,v1)
  await call(route + '/race/select', {version:race.runs[1]})
  const update = await call(route + '/runs', {prompt:'新版，按钮改成预留席位'})
  const v3 = (await wait(update.runId)).versions[0]
  assert.equal(v3.parent, race.runs[1])
  const file = await call(route + '/versions/' + v3.id + '/file?path=src%2Fmain.jsx')
  assert.match(file.diff,/预留席位/)
  assert.equal((await call(route)).published,v1)
  assert.equal((await call(route + '/publish', {})).url,url)
  const restore = await call(route + '/versions/' + v1 + '/restore',{})
  assert.notEqual(restore.id,v1)
  const clone = await call(route + '/versions/' + restore.id + '/clone',{})
  assert.deepEqual(await call('/projects/' + clone.id + '/records'),[])
  const download = await query(route + '/versions/' + restore.id + '/export')
  assert.ok(unzipSync(download.rawPayload)['package-lock.json'])
  assert.equal((await call(route + '/publish', {})).url,url)
  assert.deepEqual(await call(route + '/records'),records)

  const lead = await call(route+'/runs',{mode:'build',prompt:'补充活动说明'})
  const second = await call(route+'/runs',{mode:'build',prompt:'调整按钮',after:lead.runId})
  const stale = await query(route+'/runs',{mode:'build',prompt:'旧的依赖',after:lead.runId})
  assert.equal(stale.statusCode,409)
  const queueRoute = route+'/runs/'+second.runId+'/queue'
  await call(queueRoute,{paused:true,prompt:'把按钮改为预留席位'})
  const held = await wait(lead.runId)
  assert.equal(held.runs.find(r=>r.id===second.runId).state,'queued')
  assert.equal(held.runs.find(r=>r.id===second.runId).paused,1)
  assert.ok(held.messages.some(m=>m.text==='把按钮改为预留席位'))
  await call(queueRoute,{paused:false})
  const serial = await wait(second.runId)
  assert.equal((await query(queueRoute,{paused:true})).statusCode,409)
  assert.equal(serial.versions.find(v => v.id === second.runId).parent,lead.runId)
  const failing = await call(route+'/runs',{mode:'build',prompt:'[fail] 构建失败'})
  const dependent = await call(route+'/runs',{mode:'build',prompt:'等待失败的构建',after:failing.runId})
  await wait(dependent.runId,'failed')
  assert.equal((await call('/credits/usage')).find(item => item.run === dependent.runId).state,'released')

  const partialRace = await call(route + '/race',{prompt:'仅让 A 失败'})
  await wait(partialRace.runs[0],'failed')
  await wait(partialRace.runs[1])
  await call(route + '/race/select',{version:partialRace.runs[1]})
  assert.equal((await call(route)).draft,partialRace.runs[1])

  const usage = await call('/credits/usage?project=' + id)
  assert.ok(usage.some(item => item.run === bad.runId && item.state === 'released'))
  assert.ok(usage.some(item => item.run === cancelled.runId && item.state === 'released'))
  assert.ok(usage.some(item => item.run === partialRace.runs[0] && item.state === 'released'))
  assert.ok(usage.some(item => item.run === partialRace.runs[1] && item.state === 'charged'))
  const report=await call('/credits/report?period=week')
  assert.equal(report.days,7)
  assert.equal(report.rows.filter(row=>row.project===id).reduce((total,row)=>total+row.amount,0),
    usage.filter(row=>row.state==='charged').reduce((total,row)=>total+row.amount,0))
  assert.equal((await query('/credits/report?period=invalid')).statusCode,400)
  const interrupted = 'test-interrupted-run'
  db.run("INSERT INTO runs(id,project,kind,prompt,state,created) VALUES(?,?,?,?,'running',?)",
    interrupted,id,'build','测试重启',Date.now())
  const accountId = (await call('/home')).account.id
  db.run(`INSERT INTO credit_uses(id,run,wallet,workspace,project,actor,kind,free,pro,state,created)
    VALUES(?,?,?,NULL,?,?,'build',3,0,'reserved',?)`,interrupted,interrupted,accountId,id,accountId,Date.now())
  await artifact.close()
  await app.close()
  ;({app,artifact,db} = await createPlatform(config, {}, plugins))
  const reopened = await call(route)
  assert.equal(reopened.draft,partialRace.runs[1])
  assert.equal(reopened.runs.find(run => run.id === interrupted).state,'failed')
  assert.equal((await call('/credits/usage')).find(item => item.run === interrupted).state,'released')
  const backup = root + '-backup'
  t.after(() => rm(backup,{recursive:true,force:true}))
  await promisify(execFile)(process.execPath,['scripts/backup.mjs',root,backup])
  await artifact.close()
  await app.close()
  ;({app,artifact,db} = await createPlatform({...config,root:backup}, {}, plugins))
  assert.deepEqual(await call(route + '/records'),records)
  assert.equal((await call(route)).publicUrl,url)
  assert.equal((await artifact.inject(publicPath)).statusCode,200)
})

test('运行超时会终止并保留终态', async t => {
  const root = await mkdtemp(join(tmpdir(),'atoms-timeout-'))
  const origin = 'http://localhost:3000'
  const {app,artifact} = await createPlatform({
    root,platformOrigin:origin,artifactOrigin:'http://127.0.0.1:3001',fixture:true,runTimeout:60
  }, {}, plugins)
  t.after(async () => {
    await artifact.close()
    await app.close()
    await rm(root,{recursive:true,force:true})
  })
  const session = await app.inject('/api/home')
  const headers = {origin,cookie:session.headers['set-cookie'].split(';')[0]}
  const start = await app.inject({method:'POST',url:'/api/projects',headers,payload:{mode:'plan',prompt:'超时演练'}})
  const {id,runId} = start.json()
  const events = await app.inject({url:'/api/projects/'+id+'/runs/'+runId+'/events',headers})
  assert.match(events.body,/运行超时/)
  const project = (await app.inject({url:'/api/projects/'+id,headers})).json()
  assert.equal(project.runs[0].state,'failed')
  assert.equal(project.draft,null)
  assert.equal((await app.inject({url:'/api/home',headers})).json().credits.available,8)
})
