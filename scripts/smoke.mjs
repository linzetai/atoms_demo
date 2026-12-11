import assert from 'node:assert/strict'
import {readFile, writeFile, mkdir} from 'node:fs/promises'
import {chromium} from '@playwright/test'
import {verifyTodo} from './live-todo.mjs'
import {client} from './live-client.mjs'

process.env.ATOMS_TEST_ACCOUNT ??= '1'
const session = await client(process.env.ATOMS_TEST_ORIGIN ?? 'http://localhost:3000')
const {call,wait,info} = session
assert.equal(info.mode, 'live', '真实验收要求运行中的平台连接实际模型')
let report = {model:info.model, scenarios:[]}
const evidenceDir = process.env.ATOMS_EVIDENCE ?? '.data/live-evidence'
await mkdir(evidenceDir, {recursive:true})
if (process.env.ATOMS_SCENARIO) {
  const previous = await readFile(evidenceDir + '/report.json', 'utf8').then(JSON.parse).catch(() => null)
  if (previous?.model === info.model) report = previous
}
const browser = await chromium.launch({executablePath: process.env.ATOMS_CHROME})

async function verify(scenario, sessionPage) {
  const created = await call('/projects',{prompt:scenario.prompt, mode:scenario.mode})
  const route = '/projects/' + created.id
  let result = await wait(created.id, created.runId)
  const history = [result.evidence]
  if (scenario.mode === 'plan') {
    const [plan] = result.state.plans
    const {runId} = await call(route + '/plans/' + plan.id + '/approve',{text:plan.text + '\n活动限额 25 人。'})
    result = await wait(created.id,runId)
    history.push(result.evidence)
  }
  const preview = result.state.versions.find(item => item.id === result.state.draft).previewUrl
  const openPreview = async url => {
    await sessionPage.goto(url)
    return new URL(sessionPage.url()).pathname === '/app-view'
      ? sessionPage.frameLocator('iframe[title="应用"]') : sessionPage
  }
  await scenario.check(await openPreview(preview))
  const update = await call(route + '/runs',{prompt:scenario.update})
  result = await wait(created.id, update.runId)
  history.push(result.evidence)
  const latest = result.state.versions.find(item => item.id === result.state.draft).previewUrl
  await scenario.check(await openPreview(latest),true)
  await sessionPage.screenshot({path:evidenceDir + '/' + scenario.name + '.png'})
  let publishedVerified = false
  if (scenario.name === 'reading-club') {
    const {url} = await call(route + '/publish',{})
    const visitor = await browser.newContext()
    try {
      const publicPage = await visitor.newPage()
      await publicPage.goto(url)
      await publicPage.locator('a[href="#/event"]').first().click()
      await publicPage.getByRole('textbox', {name:'姓名', exact:true}).fill('真实验收读者')
      await publicPage.getByRole('button',{name:'预留席位',exact:true}).click()
      await publicPage.getByText('报名成功',{exact:true}).waitFor()
      const records = await call(route + '/records')
      assert.ok(records.some(item => item.environment === 'live' && item.value.name === '真实验收读者'))
      publishedVerified = true
    } finally {await visitor.close()}
  }
  return {scenario:scenario.name,project:created.id,history,publishedVerified}
}

const scenarios = [
  {name:'reading-club', mode:'plan',
    prompt:'做一个中文城市读书会报名应用。首页有三张活动卡和第一个活动进入详情的链接，使用 #/event。详情包含活动信息，下方有可访问的单独标签「姓名」和按钮「立即报名」。必须声明 registrations 集合且包含 name 字符串，真实提交调用 window.atomsData.create。成功后显示独立文字「报名成功」。请做优雅的阅读品牌设计。',
    update:'只将详情页报名按钮的文字「立即报名」改为「预留席位」，保留原全部功能和标签。',
    async check(page, updated) {
      await page.locator('a[href="#/event"]').first().click()
      await page.getByRole('textbox',{name:'姓名',exact:true}).waitFor()
      await page.getByRole('button',{name:updated ? '预留席位' : '立即报名',exact:true}).waitFor()
    }},
  {name:'expenses', mode:'build',
    prompt:'做一个有精致版式的中文可筛选费用清单。表格至少有「咖啡」和「地铁」记录；搜索输入使用精确可访问名称「搜索费用」，输入后按标题即时筛选。显示金额汇总。',
    update:'只新增一个标题为「费用总览」的 h1，若有原来的 h1 直接更名，保留筛选。',
    async check(page,updated) {
      if (updated) await page.getByRole('heading',{name:'费用总览',exact:true}).waitFor()
      const coffee = page.getByRole('row').filter({hasText:'咖啡'})
      await coffee.first().waitFor()
      await page.getByLabel('搜索费用',{exact:true}).fill('地铁')
      await page.getByRole('row').filter({hasText:'地铁'}).first().waitFor()
      assert.equal(await coffee.count(),0)
    }}
]
try {
  for (const scenario of scenarios.filter(item => !process.env.ATOMS_SCENARIO || item.name === process.env.ATOMS_SCENARIO)) {
    const page = await browser.newPage({viewport:{width:1280,height:800}})
    try {
      const evidence = await verify(scenario,page)
      report.scenarios = [...report.scenarios.filter(item => item.scenario !== evidence.scenario),evidence]
      console.log(evidence.scenario, evidence.history.map(run => run.id).join(', '), '通过')
      await writeFile(evidenceDir + '/report.json', JSON.stringify(report,null,2))
    } finally {await page.close()}
  }
  if (!process.env.ATOMS_SCENARIO || process.env.ATOMS_SCENARIO === 'todo') {
    await verifyTodo(session,browser,evidenceDir)
  }
} finally { await browser.close() }
