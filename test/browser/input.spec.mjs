import {test,expect} from '@playwright/test'

test.use({viewport:{width:390,height:844},hasTouch:true,isMobile:true})

test('视觉视口缩小和上移时，首页和对话的输入及发送区域仍可见',async ({page},testInfo)=>{
  // Desktop browser engines do not launch a native iOS keyboard. Drive the viewport contract directly.
  async function viewport(height,top=0) {
    await page.evaluate(({height,top})=>{
      const v=window.visualViewport
      if (height === null) {
        delete v.height
        delete v.offsetTop
      } else {
        Object.defineProperty(v,'height',{value:height,configurable:true})
        Object.defineProperty(v,'offsetTop',{value:top,configurable:true})
      }
      v.dispatchEvent(new Event('resize'))
    },{height,top})
  }
  const bottom=locator=>locator.evaluate(el=>el.getBoundingClientRect().bottom)
  await page.goto('/')
  await page.getByLabel('应用需求').fill('周末读书会')
  const before=await page.evaluate(()=>scrollY)
  await viewport(440)
  await expect.poll(()=>bottom(page.getByRole('button',{name:'开始',exact:true}))).toBeLessThanOrEqual(440)
  await viewport(null)
  await expect.poll(()=>page.evaluate(()=>scrollY)).toBe(before)
  const origin=new URL(testInfo.project.use.baseURL).origin
  const res=await page.request.post('/api/projects',{headers:{origin},data:{template:'reading-club'}})
  const {id}=await res.json()
  await page.goto('/projects/'+id)
  const input=page.getByLabel('修改需求')
  await input.fill('保留的草稿')
  const editor=page.locator('.editor-shell')
  await viewport(416,38)
  await expect(editor).toHaveCSS('height','416px')
  await expect(editor).toHaveCSS('top','38px')
  await expect.poll(()=>bottom(page.getByRole('button',{name:'发送修改'}))).toBeLessThanOrEqual(454)
  await viewport(null)
  await expect(editor).not.toHaveAttribute('data-keyboard','open')
  await page.setViewportSize({width:844,height:390})
  await expect(input).toHaveValue('保留的草稿')
  await viewport(196)
  await expect.poll(()=>bottom(page.getByRole('button',{name:'发送修改'}))).toBeLessThanOrEqual(196)
  await viewport(null)
  await page.setViewportSize({width:390,height:844})
  await expect(input).toHaveValue('保留的草稿')
})

test('发送后继续输入的新草稿不会被较晚的请求回复清除',async ({page},testInfo)=>{
  const origin=new URL(testInfo.project.use.baseURL).origin
  await page.goto('/')
  const res=await page.request.post('/api/projects',{headers:{origin},data:{template:'reading-club'}})
  const {id}=await res.json()
  await page.goto('/projects/'+id)
  let received,release
  const started=new Promise(resolve=>{received=resolve})
  const gate=new Promise(resolve=>{release=resolve})
  await page.route('**/api/projects/*/runs',async route=>{
    const upstream=await route.fetch()
    received()
    await gate
    await route.fulfill({response:upstream})
  })
  const input=page.getByLabel('修改需求')
  await input.fill('改为预留席位')
  await input.press('Enter')
  await started
  await input.fill('下一条还没有发出的需求')
  release()
  await expect(page.locator('.message.user')).toContainText(['改为预留席位'])
  await expect(input).toHaveValue('下一条还没有发出的需求')
})
