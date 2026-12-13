import {test,expect} from '@playwright/test'
import {unzipSync} from 'fflate'

async function submitHome(page,text) {
  await page.goto('/')
  await page.getByRole('textbox',{name:'应用需求'}).fill(text)
  await page.getByRole('button',{name:'开始',exact:true}).click()
  await page.waitForURL('**/projects/*')
}
async function project(page) {
  return (await page.request.get('/api'+new URL(page.url()).pathname)).json()
}

test('首页长材料末尾要求幻灯片直接交付 PPTX，PPT 模板网站仍生成网页',async({page})=>{
  await submitHome(page,'稳定性与运行耗时\n'+'11 月耗时从 5.88 秒降至 3.70 秒。\n'.repeat(50)+'帮我把以上内容做一个幻灯片')
  const file=page.getByRole('link',{name:/下载 .*\.pptx/})
  await expect(file).toBeVisible({timeout:30000})
  expect(unzipSync(await (await page.request.get(await file.getAttribute('href'))).body())['ppt/presentation.xml']).toBeTruthy()
  expect((await project(page)).questions).toEqual([])
  await submitHome(page,'做一个展示 PPT 模板的网站')
  await expect.poll(async()=>(await project(page)).runs[0].state).toBe('succeeded')
  expect((await project(page)).versions[0].presentation).toBe(false)
})

for(const width of [390,1440])test(width+' 问题刷新后仍可回答，选项或自然语言回复后只构建一次',async({page})=>{
  await page.setViewportSize({width,height:844})
  await submitHome(page,'这里有几条活动数据，帮我整理一下，看情况再定')
  const card=page.getByRole('region',{name:'智能体提问'})
  await expect(card).toBeVisible()
  const before=await project(page)
  expect(before.versions).toHaveLength(0)
  expect(before.credits.reserved).toBe(0)
  expect(before.credits.available).toBe(8)
  await page.reload()
  if(width===390){
    await page.getByRole('textbox',{name:'回答问题'}).fill('用来现场讲解，做成 4 页幻灯片')
    let release
    const hold=new Promise(resolve=>{release=resolve})
    await page.route('**/runs/*/answer',async route=>{await hold;await route.continue()})
    await page.getByRole('button',{name:'提交回答'}).click()
    await page.getByRole('textbox',{name:'回答问题'}).fill('下一轮请加上日期')
    release()
    await expect(page.getByRole('textbox',{name:'修改需求'})).toHaveValue('下一轮请加上日期')
  }else await card.getByRole('button',{name:'制作现场讲解的幻灯片'}).click()
  await expect(page.getByRole('link',{name:/下载 .*\.pptx/})).toBeVisible()
  const done=await project(page)
  expect(done.versions).toHaveLength(1)
  expect(done.credits.available).toBe(5)
  const q=done.questions[0]
  const retry=await page.request.post('/api'+new URL(page.url()).pathname+'/runs/'+q.run+'/answer',{headers:{origin:new URL(page.url()).origin},data:{answer:q.answer}})
  expect((await retry.json()).runId).toBe(q.continuation)
  expect((await project(page)).versions).toHaveLength(1)
})
test('已有网页可以转成幻灯片，历史版本仍可查看',async({page,request},info)=>{
  const origin=info.project.use.baseURL
  const {id}=await (await request.post('/api/projects',{headers:{origin},data:{template:'reading-club'}})).json()
  await page.context().addCookies((await request.storageState()).cookies)
  await page.goto('/projects/'+id)
  await page.getByRole('textbox',{name:'修改需求'}).fill('把当前网页整理成演示文稿，做 4 页幻灯片')
  await page.getByRole('button',{name:'发送修改'}).click()
  await expect(page.getByRole('link',{name:/下载 .*\.pptx/})).toBeVisible()
  const p=await project(page)
  expect(p.versions.map(v=>v.presentation)).toEqual([true,false])
  await page.getByRole('textbox',{name:'修改需求'}).fill('把这套演示转成可供在线报名的网站')
  await page.getByRole('button',{name:'发送修改'}).click()
  await expect.poll(async()=>(await project(page)).versions.map(v=>v.presentation)).toEqual([false,true,false])
  await page.getByRole('button',{name:'版本历史',exact:true}).click()
  await page.locator('.version-item').nth(1).getByRole('button',{name:'预览'}).click()
  const frame=page.frameLocator('iframe[title="应用预览"]')
  await expect(frame.getByRole('button',{name:'缩略图'})).toBeVisible()
  await expect(frame.getByRole('button',{name:'下一页'})).toHaveCount(0)
  await page.getByRole('button',{name:'下一张幻灯片'}).click()
  await expect(frame.getByRole('heading',{name:'活动流程'})).toBeVisible()
})

test('提问取消后关闭回答入口，其他访客不能代答',async({page,playwright},info)=>{
  await submitHome(page,'有些活动数据，帮我整理一下，看情况再定')
  const card=page.getByRole('region',{name:'智能体提问'})
  await expect(card).toBeVisible()
  const p=await project(page)
  const origin=info.project.use.baseURL
  const answer=origin+'/api/projects/'+p.id+'/runs/'+p.questions[0].run+'/answer'
  const outsider=await playwright.request.newContext()
  try {
    const res=await outsider.post(answer,{headers:{origin},data:{answer:'制作网页'}})
    expect(res.status()).toBe(404)
  } finally {await outsider.dispose()}
  await card.getByRole('button',{name:'取消本次任务'}).click()
  await expect(card).toHaveCount(0)
  await page.reload()
  await expect(page.getByRole('textbox',{name:'修改需求'})).toBeVisible()
  expect((await page.request.post(answer,{headers:{origin},data:{answer:'制作网页'}})).status()).toBe(409)
  const ended=await project(page)
  expect(ended.credits.available).toBe(p.credits.available)
  expect(ended.versions).toHaveLength(0)
})
