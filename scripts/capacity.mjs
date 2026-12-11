import assert from 'node:assert/strict'
import {readFile,writeFile,mkdir} from 'node:fs/promises'
import {availableParallelism,totalmem} from 'node:os'
import {performance} from 'node:perf_hooks'
import {setTimeout} from 'node:timers/promises'
import {client} from './live-client.mjs'

assert.equal(process.platform,'linux','在本机等规格 Linux VM 中运行')
assert.equal(availableParallelism(),2)
assert.ok(totalmem() > 1850 * 1024 ** 2 && totalmem() <= 2048 * 1024 ** 2)
const {info,call,wait} = await client(process.env.ATOMS_TEST_ORIGIN ?? 'http://localhost:3000')
assert.equal(info.mode,'live')
assert.equal(info.race,true)
const seed = await call('/projects',{template:info.example.id})
const route = '/projects/' + seed.id
const {url} = await call(route + '/publish',{})
const report = {cpus:2,totalMiB:Math.round(totalmem()/1024**2),minimumAvailableMiB:Infinity,
  maximumUsedMiB:0,probes:[],ordinary:[],race:[]}
let done = false
async function probes() {
  const total = totalmem()/1024**2
  while (!done) {
    const memory = await readFile('/proc/meminfo','utf8')
    const available = Number(/^MemAvailable:\s+(\d+)/m.exec(memory)[1]) / 1024
    const before = performance.now()
    let status
    try { status = (await fetch(url,{signal:AbortSignal.timeout(2500)})).status }
    catch { status = 'unreachable' }
    report.minimumAvailableMiB = Math.min(report.minimumAvailableMiB,Math.floor(available))
    report.maximumUsedMiB = Math.max(report.maximumUsedMiB,Math.ceil(total-available))
    report.probes.push({status,ms:Math.round(performance.now()-before)})
    await setTimeout(750)
  }
}
const monitoring = probes()
const evidence = process.env.ATOMS_EVIDENCE ?? '.data/capacity-evidence'
try {
  for (const prompt of [
    '做一个可加任务并勾选的轻量待办页，输入和列表可操作。',
    '做一个带四则运算的简洁计算器，操作按钮可用。',
    '做一个可通过类别筛选的咖啡豆库存列表，至少六条示例。'
  ]) {
    const run = await call('/projects',{prompt})
    report.ordinary.push((await wait(run.id,run.runId)).evidence)
    console.log('普通生成完成',run.runId)
  }
  const race = await call(route + '/race',{prompt:'将项目首页改成周末读书会，具有日期筛选与活动简介。'})
  report.race = (await Promise.all(race.runs.map(id => wait(seed.id,id,{allowFailure:true})))).map(item => item.evidence)
  const selected = report.race.find(item => item.state === 'succeeded')
  if (selected) await call(route + '/race/select',{version:selected.result})
} finally {
  done = true
  await monitoring
  const {probes: samples,...summary} = report
  const latency = samples.map(probe => probe.ms).sort((a,b) => a-b)
  const summaryWithProbes = {...summary,probeCount:samples.length,failedProbes:samples.filter(item => item.status !== 200).length,
    p95Ms:latency[Math.max(0,Math.ceil(samples.length * 0.95)-1)]}
  await mkdir(evidence,{recursive:true})
  await writeFile(evidence+'/report.json',JSON.stringify({...summaryWithProbes,probes:samples},null,2))
  console.log(JSON.stringify(summaryWithProbes))
  assert.equal(summaryWithProbes.failedProbes,0)
  assert.ok(summary.minimumAvailableMiB >= 256)
}
assert.equal(report.ordinary.length,3)
assert.ok(report.race.every(item => item.state === 'succeeded'),'赛马候选都应构建成功')
