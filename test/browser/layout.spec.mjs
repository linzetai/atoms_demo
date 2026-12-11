import {test,expect} from '@playwright/test'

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
    await expect(page.getByLabel('切换工作区')).toBeVisible()
    await expect(page.getByRole('link',{name:'20 积分'})).toBeVisible()
    await capture('home')
    await page.getByRole('navigation',{name:'侧边导航'}).getByRole('button',{name:'我的项目'}).click()
    const card = page.locator('.project-grid').getByRole('link',{name:/城市读书会/})
    await expect(card).toBeVisible()
    await capture('projects')
    await card.click()
    await expect(page).toHaveURL(new RegExp(id+'$'))
    if (width === 390) await page.getByRole('button',{name:'产物',exact:true}).click()
    await expect(page.frameLocator('iframe[title="应用预览"]').getByRole('heading',{name:'城市读书会'})).toBeVisible()
    await capture('editor')
    await page.getByRole('link',{name:'回到首页'}).click()
    await page.getByRole('link',{name:'账户设置'}).click()
    await expect(page.getByRole('heading',{name:'你的账户'})).toBeVisible()
    await capture('account')
    await page.getByLabel('主题').selectOption('dark')
    await page.getByRole('button',{name:'保存设置'}).click()
    await expect(page.getByRole('status')).toHaveText('设置已保存')
    await page.reload()
    await expect(page.getByLabel('主题')).toHaveValue('dark')
    await expect(page.locator('html')).toHaveCSS('color-scheme','dark')
    await page.getByRole('navigation',{name:'设置导航'}).getByRole('link',{name:'套餐与积分'}).click()
    await expect(page.getByRole('heading',{name:'积分流水'})).toBeVisible()
    await capture('credits')
    await page.goBack()
    await expect(page.getByLabel('显示名')).toHaveValue('林舟')
  })
}
