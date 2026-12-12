import {test,expect} from '@playwright/test'

test('正文上下滚动时，展开、收起和设置侧栏均固定在视口内',async ({page}) => {
  async function checkScroll(anchors,heading) {
    const positions = () => anchors.evaluateAll(nodes => nodes.map(node => node.getBoundingClientRect().top))
    const scroll = () => page.evaluate(() => window.scrollY)
    await page.evaluate(() => document.fonts.ready)
    const initial = await positions()
    const headingTop = (await heading.boundingBox()).y
    await page.mouse.move(850,250)
    await page.mouse.wheel(0,250)
    await expect.poll(scroll).toBeGreaterThan(50)
    expect(await positions()).toEqual(initial)
    expect((await heading.boundingBox()).y).toBeLessThan(headingTop-50)
    await page.mouse.wheel(0,-500)
    await expect.poll(scroll).toBe(0)
    expect(await positions()).toEqual(initial)
  }
  await page.setViewportSize({width:1024,height:440})
  await page.goto('/')
  await expect(page.locator('.discover-card').first()).toBeVisible()
  const homeAnchors = page.locator('.brand-row,.sidebar nav,.sidebar-foot')
  await expect(homeAnchors).toHaveCount(3)
  await checkScroll(homeAnchors,page.locator('.hero h1'))
  await page.getByRole('button',{name:'收起侧栏'}).click()
  await checkScroll(homeAnchors,page.locator('.hero h1'))
  await page.setViewportSize({width:1024,height:320})
  await page.goto('/settings')
  await expect(page.locator('.settings-tabs')).toBeVisible()
  await checkScroll(page.locator('.settings-back,.settings-rail h1,.settings-tabs'),page.locator('.settings-panel h2').first())
})

test('手机打开菜单时背景停止滚动，关掉后恢复',async ({page}) => {
  await page.setViewportSize({width:390,height:700})
  await page.goto('/')
  await page.getByRole('button',{name:'菜单',exact:true}).click()
  const root = page.locator('html')
  await expect(root).toHaveCSS('overflow-y','hidden')
  await page.mouse.move(375,550)
  await page.mouse.wheel(0,400)
  await page.getByRole('button',{name:'关闭菜单'}).click()
  expect(await page.evaluate(() => window.scrollY)).toBe(0)
  await page.mouse.move(375,550)
  await page.mouse.wheel(0,400)
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(50)
})

for (const width of [1440,390]) {
  test(`${width}px 的首页、项目、预览、账户与套餐可访问`,async ({page},testInfo) => {
    await page.setViewportSize({width,height:width === 390 ? 844 : 900})
    await page.emulateMedia({colorScheme:'light'})
    const origin = new URL(testInfo.project.use.baseURL).origin
    const create = async (path, data) => {
      const reply = await page.request.post('/api'+path,{headers:{origin},data})
      expect(reply.ok()).toBe(true)
      return reply.json()
    }
    await create('/session/register',{email:`layout-${width}@example.test`,display:'林舟',password:'layout-test-password'})
    const {id} = await create('/projects',{template:'reading-club'})
    async function capture(name) {
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)
      await page.screenshot({path:testInfo.outputPath(name+'.png')})
    }

    await page.goto('/')
    if (width === 390) await page.getByRole('button',{name:'菜单',exact:true}).click()
    await expect(page.getByLabel('切换工作区')).toBeVisible()
    await expect(page.getByRole('link',{name:'20 积分'})).toBeVisible()
    await expect(page.locator('html')).toHaveCSS('background-color','rgb(248, 248, 246)')
    await expect(page.locator('.sidebar')).toHaveCSS('background-color','rgb(243, 243, 240)')
    if (width === 390) await page.getByRole('button',{name:'关闭菜单'}).click()
    await expect(page.locator('.hero-composer')).toHaveCSS('background-color','rgb(255, 255, 255)')
    await expect(page.getByRole('button',{name:'开始',exact:true})).toHaveCSS('background-color','rgba(12, 12, 12, 0.3)')
    const idea = page.getByLabel('应用需求')
    await idea.fill('打开按钮')
    await expect(page.getByRole('button',{name:'开始',exact:true})).toHaveCSS('background-color','rgb(66, 103, 255)')
    await idea.fill('')
    await expect(page.locator('.hero-composer')).toHaveCSS('height',width === 390 ? '162px' : '156px')
    if (width === 1440) {
      await expect(page.locator('.sidebar')).toHaveCSS('width','270px')
      await expect(page.locator('.hero-composer')).toHaveCSS('width','712px')
      await page.getByRole('button',{name:'收起侧栏'}).click()
      await expect(page.locator('.sidebar')).toHaveCSS('width','60px')
      await page.getByRole('button',{name:'展开侧栏'}).click()
    }
    await capture('home')
    if (width === 390) await page.getByRole('button',{name:'菜单',exact:true}).click()
    await page.getByRole('navigation',{name:'侧边导航'}).getByRole('link',{name:'项目',exact:true}).click()
    const card = page.locator('.project-grid').getByRole('link',{name:/城市读书会/})
    await expect(card).toBeVisible()
    await page.getByRole('button',{name:'收藏 城市读书会'}).click()
    await page.getByRole('button',{name:'已收藏'}).click()
    await page.reload()
    await expect(page.getByRole('button',{name:'取消收藏 城市读书会'})).toHaveAttribute('aria-pressed','true')
    await capture('projects')
    await card.click()
    await expect(page).toHaveURL(new RegExp(id+'$'))
    if (width === 390) await page.getByRole('button',{name:'打开工作区',exact:true}).click()
    await expect(page.frameLocator('iframe[title="应用预览"]').getByRole('heading',{name:'城市读书会'})).toBeVisible()
    if (width === 1440) {
      await expect(page.locator('.editor-head')).toHaveCSS('height','44px')
      await expect(page.locator('.conversation')).toHaveCSS('width','500px')
      await page.getByRole('button',{name:'收起对话'}).click()
      await expect(page.locator('.conversation')).toBeHidden()
      await page.getByRole('button',{name:'展开对话'}).click()
    }
    await capture('editor')
    if (width === 390) {
      await page.getByRole('button',{name:'返回对话'}).click()
      await page.getByRole('button',{name:'打开菜单'}).click()
    }
    await page.getByRole('link',{name:'回到首页'}).click()
    if (width === 390) await page.getByRole('button',{name:'菜单',exact:true}).click()
    await page.getByRole('link',{name:'账户设置'}).click()
    if (width === 390) await page.getByRole('link',{name:'你的账户'}).click()
    await expect(page.getByRole('heading',{name:'你的账户'})).toBeVisible()
    await capture('account')
    if (width === 390) await page.getByRole('link',{name:'返回',exact:true}).click()
    await page.getByRole('link',{name:'偏好设置'}).click()
    await page.getByLabel('主题').selectOption('dark')
    await page.getByRole('button',{name:'保存设置'}).click()
    await expect(page.getByRole('status')).toHaveText('设置已保存')
    await page.reload()
    await expect(page.getByLabel('主题')).toHaveValue('dark')
    await expect(page.locator('html')).toHaveCSS('color-scheme','dark')
    if (width === 390) await page.getByRole('link',{name:'返回',exact:true}).click()
    await page.getByRole('navigation',{name:'设置导航'}).getByRole('link',{name:'构建积分'}).click()
    await expect(page.getByRole('heading',{name:'积分流水'})).toBeVisible()
    await expect(page.locator('html')).toHaveCSS('background-color','rgb(35, 35, 36)')
    await expect(page.locator('.settings-panel').first()).toHaveCSS('background-color','rgb(53, 53, 54)')
    const redeem = page.getByRole('button',{name:'兑换 Pro'})
    await expect(redeem).toHaveCSS('background-color','rgb(66, 103, 255)')
    await redeem.hover()
    await expect(redeem).toHaveCSS('background-color','rgb(66, 92, 225)')
    await page.mouse.move(0,0)
    await capture('credits')
    await page.goBack()
    if (width === 390) await page.goBack()
    await expect(page.getByLabel('主题')).toHaveValue('dark')
  })
}

test('编辑器在手机、横屏、平板及桌面之间切换并保留当前预览',async ({page},testInfo) => {
  const origin = new URL(testInfo.project.use.baseURL).origin
  await page.goto('/')
  const response = await page.request.post('/api/projects',{headers:{origin},data:{template:'reading-club'}})
  expect(response.ok()).toBe(true)
  const {id} = await response.json()
  const sizes = [[390,844],[767,600],[768,1024],[844,390],[1024,768],[1440,900]]
  await page.setViewportSize({width:390,height:844})
  await page.goto('/projects/'+id)
  await page.getByRole('button',{name:'打开工作区',exact:true}).click()
  const frame = page.locator('iframe[title="应用预览"]')
  for (const [width,height] of sizes) {
    await page.setViewportSize({width,height})
    const compact = width < 768
    await expect(frame).toBeVisible()
    await expect.poll(() => frame.evaluate(el=>[el.clientWidth,el.clientHeight])).toEqual(
      compact ? [width,height-66] : [width-510,height-54])
    expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBe(width)
    await expect(frame.contentFrame().getByRole('heading',{name:'城市读书会'})).toBeVisible()
  }
})
