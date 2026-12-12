import {test,expect} from '@playwright/test'

test('刷新等待期间不会挂载访客首页或临时项目加载页',async ({page},testInfo)=>{
  const origin=new URL(testInfo.project.use.baseURL).origin
  await page.goto('/')
  const post=(path,data)=>page.request.post('/api'+path,{headers:{origin},data})
  const display='首帧检查'
  expect((await post('/session/register',{email:'refresh@example.test',display,password:'refresh-test-password'})).ok()).toBe(true)
  const project=await (await post('/projects',{template:'reading-club'})).json()
  for (const [url,apiPath] of [['/','/api/home'],['/projects/'+project.id,'/api/projects/'+project.id]]) {
    let release,received
    const gate=new Promise(r=>{release=r})
    const started=new Promise(r=>{received=r})
    await page.route('**'+apiPath,async route=>{received();await gate;await route.continue()})
    await page.goto(url,{waitUntil:'domcontentloaded'})
    await started
    expect(await page.locator('.workspace,.loading,.hero h1').count()).toBe(0)
    release()
    if(url==='/') await expect(page.locator('.hero h1')).toContainText(display)
    else await expect(page.locator('.editor-head')).toBeVisible()
    await page.unroute('**'+apiPath)
  }
})
