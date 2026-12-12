import { test, expect } from '@playwright/test'

let session
let project
test.beforeAll(async ({ request }, testInfo) => {
  const origin = testInfo.project.use.baseURL
  const post = (path, data) => request.post('/api' + path, { headers: { origin }, data })
  const email = 'settings-' + Date.now() + '@example.test'
  expect(
    (await post('/session/register', { display: '设置验收', email, password: 'settings-suite-test' })).ok()
  ).toBeTruthy()
  const response = await post('/projects', { prompt: '做一个城市读书会' })
  expect(response.ok()).toBeTruthy()
  project = (await response.json()).id
  await expect
    .poll(async () => (await (await request.get('/api/projects/' + project)).json()).runs[0].state, {
      timeout: 30000
    })
    .toBe('succeeded')
  session = await request.storageState()
})
const sections = [
  ['workspace', '工作区设置'],
  ['members', '成员'],
  ['connectors', '连接器'],
  ['account', '你的账户'],
  ['preferences', '偏好设置'],
  ['credits', '构建积分'],
  ['cloud', '云与AI'],
  ['billing', '账单'],
  ['storage', '磁盘空间']
]
for (const width of [1440, 390]) {
  for (const [hash, name] of sections) {
    test(width + 'px 设置 / ' + name, async ({ page }, testInfo) => {
      const mobile = width === 390
      await page.context().addCookies(session.cookies)
      await page.setViewportSize({ width, height: 844 })
      await page.goto('/settings')
      const nav = page.getByRole('navigation', { name: '设置导航' })
      await nav.getByRole('link', { name, exact: true }).click()
      const title = hash === 'preferences' ? '账户偏好设置' : name
      await expect(page.getByRole('heading', { name: title, exact: true }).first()).toBeVisible()
      await expect(page).toHaveURL(new RegExp('#' + hash + '$'))
      const content = page.locator('.settings-inner')
      if (!mobile) {
        const wide = ['members', 'connectors', 'credits', 'cloud', 'billing', 'storage'].includes(hash)
        expect(Math.round((await content.boundingBox()).x)).toBe(wide ? 345 : 456)
        await expect(nav.getByRole('link', { name, exact: true })).toHaveAttribute('aria-current', 'page')
      } else await expect(nav).toBeHidden()
      switch (hash) {
        case 'workspace': {
          const field = page.getByLabel('描述', { exact: true })
          const saved = await field.inputValue()
          const update = page.getByRole('button', { name: '更新', exact: true })
          await expect(update).toBeDisabled()
          await field.fill('取消修改')
          await page.getByRole('button', { name: '取消', exact: true }).click()
          await expect(field).toHaveValue(saved)
          await field.fill('团队说明 ' + width)
          await Promise.all([page.waitForEvent('load'), update.click()])
          await expect(update).toBeDisabled()
          await expect(field).toHaveValue('团队说明 ' + width)
          break
        }
        case 'members':
          await expect(
            mobile
              ? content.getByRole('article').filter({ hasText: '设置验收' })
              : page.getByRole('row', { name: /设置验收.*所有者/ })
          ).toBeVisible()
          await expect(page.getByText('暂无成员', { exact: true })).toBeVisible()
          break
        case 'connectors':
          await expect(content.getByRole('article')).toHaveCount(11)
          await expect
            .poll(() => content.locator('.provider-icon img').evaluateAll(images =>
              images.filter(image => image.complete && image.naturalWidth > 0).length
            ))
            .toBe(11)
          await expect(content.getByRole('heading', { name: 'GitHub', exact: true })).toBeVisible()
          await expect(content.getByRole('heading', { name: 'Linear', exact: true })).toBeVisible()
          await expect(content.getByRole('button', { name: '待接入' })).toHaveCount(10)
          await expect(content.getByRole('button', { name: '待接入' }).first()).toBeDisabled()
          await content.getByRole('button', { name: '连接', exact:true }).click()
          await expect(page.getByRole('dialog', {name:'GitHub 连接器'})).toBeVisible()
          await page.getByLabel('仓库地址').fill('错误地址')
          await page.getByRole('button',{name:'连接仓库'}).click()
          await expect(page.getByRole('alert')).toHaveText(/请输入 GitHub 仓库地址/)
          await page.getByRole('button',{name:'关闭',exact:true}).click()
          break
        case 'account':
          await page.getByRole('button', { name: '修改用户名' }).click()
          await page.getByLabel('显示名').fill('未保存名称')
          await page.getByRole('button', { name: '取消' }).click()
          await expect(page.getByRole('button', { name: '修改用户名' })).toHaveText('设置验收')
          break
        case 'preferences': {
          const sound = page.getByRole('radio', {
            name: mobile ? '适用于每次构建' : '仅适用于首次构建',
            exact: true
          })
          await sound.check()
          await page.getByRole('button', { name: '保存设置' }).click()
          await expect(page.getByRole('status')).toHaveText('设置已保存')
          await page.reload()
          await expect(sound).toBeChecked()
          break
        }
        case 'credits': {
          await page.getByLabel('周期', { exact: true }).selectOption('week')
          await expect(page.getByRole('img', { name: /共 3 积分/ })).toBeVisible()
          await page.getByRole('button', { name: '按项目', exact: true }).click()
          await page.getByLabel('按名称或 ID 搜索').fill(project)
          await expect(page.getByRole('row').filter({ hasText: project })).toHaveCount(1)
          await page.getByLabel('按名称或 ID 搜索').fill('无此项目')
          await expect(page.getByText('暂无匹配记录')).toBeVisible()
          await page.getByRole('button', { name: '刷新', exact: true }).click()
          await expect(page.getByText('暂无匹配记录')).toBeVisible()
          break
        }
        case 'cloud':
          await expect(page.getByRole('button', { name: '充值', exact: true })).toBeDisabled()
          for (const item of ['交易', '发票']) {
            await page.getByRole('button', { name: item, exact: true }).click()
            await expect(page.getByText('暂无' + item + '记录')).toBeVisible()
          }
          break
        case 'billing':
          await expect(page.getByRole('progressbar', { name: '剩余积分' })).toHaveAttribute('value', '17')
          await page.getByRole('tab', { name: '支付' }).click()
          await expect(page.getByText('暂无支付或兑换记录')).toBeVisible()
          await page.getByRole('tab', { name: '计划' }).click()
          await page.getByRole('link', { name: '兑换 Pro' }).click()
          await page.getByLabel('兑换码').fill('invalid-test-code')
          await page.getByRole('button', { name: '兑换 Pro' }).click()
          await expect(page.getByRole('alert')).toHaveText('兑换码无效或已使用')
          await page.goBack()
          break
        case 'storage':
          await page.getByLabel('搜索项目').fill('无此项目')
          await expect(page.getByText('暂无匹配项目')).toBeVisible()
          await page.getByLabel('搜索项目').fill('')
          await page.getByRole('button', { name: '查看文件' }).click()
          await expect(page.getByRole('cell', { name: '源文件', exact: true }).first()).toBeVisible()
          await page.getByRole('button', { name: '下一页' }).click()
          await expect(page.getByRole('button', { name: '上一页' })).toBeEnabled()
          await page.getByRole('combobox', { name: '每页行数' }).selectOption('20')
          await expect(page.getByRole('cell', { name: '构建产物', exact: true }).first()).toBeVisible()
          await page.getByRole('button', { name: '返回所有项目' }).click()
          await expect(page.getByRole('link', { name: '前往项目' })).toHaveAttribute(
            'href',
            '/projects/' + project
          )
          break
      }
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)
      await page.screenshot({ path: testInfo.outputPath(hash + '.png') })
      await page.reload()
      await expect(page.getByRole('heading', { name: title, exact: true }).first()).toBeVisible()
      if (mobile) {
        await page.getByRole('link', { name: '返回', exact: true }).click()
        await expect(nav.getByRole('link', { name, exact: true })).toBeVisible()
      }
    })
  }
}

test('提示音偏好只在新构建完成时触发，刷新不会重播', async ({ page }, testInfo) => {
  await page.context().addCookies(session.cookies)
  await page.setViewportSize({ width: 1440, height: 844 })
  await page.goto('/settings#preferences')
  await page.getByRole('radio', { name: '适用于每次构建', exact: true }).check()
  await page.getByRole('button', { name: '保存设置' }).click()
  await expect(page.getByRole('status')).toHaveText('设置已保存')
  expect((await page.request.get('/build-complete.wav')).ok()).toBeTruthy()
  await page.addInitScript(() => {
    window.completionAudio = []
    HTMLMediaElement.prototype.play = function () {
      window.completionAudio.push(this.src)
      return Promise.resolve()
    }
  })
  await page.goto('/projects/' + project)
  await expect(page.getByLabel('修改需求')).toBeVisible()
  expect(await page.evaluate(() => window.completionAudio)).toEqual([])
  await page.getByLabel('修改需求').fill('将报名按钮改为预留席位')
  await page.getByRole('button', { name: '发送修改' }).click()
  await expect
    .poll(() => page.evaluate(() => window.completionAudio), { timeout: 30000 })
    .toEqual([testInfo.project.use.baseURL + '/build-complete.wav'])
  await page.reload()
  await expect(page.getByLabel('修改需求')).toBeVisible()
  expect(await page.evaluate(() => window.completionAudio)).toEqual([])
})

test('GitHub 连接、刷新、引用仓库资料和断开', async ({page}) => {
  await page.context().addCookies(session.cookies)
  const repo = {id:17,name:'sample/docs',branch:'main',description:'项目文档',language:'TypeScript',private:false,updated:1}
  let repository=null
  await page.route('**/api/connectors/github**', async route=>{
    const path = new URL(route.request().url()).pathname
    if (path.endsWith('/reference')) return route.fulfill({json:{name:'GitHub · sample/docs',text:'仓库 README 验收'}})
    if (path.endsWith('/connect')) {
      expect(route.request().postDataJSON().repository).toBe('sample/docs')
      repository=repo
    } else if (path.endsWith('/disconnect')) repository=null
    else if (path.endsWith('/refresh')) repository={...repo,branch:'trunk'}
    await route.fulfill({json:{repository}})
  })
  const section='/settings#connectors'
  await page.goto(section)
  await page.getByRole('button',{name:'连接',exact:true}).click()
  await page.getByLabel('仓库地址').fill('sample/docs')
  await page.getByRole('button',{name:'连接仓库'}).click()
  await expect(page.getByRole('link',{name:'sample/docs'})).toBeVisible()
  await page.getByRole('button',{name:'刷新资料'}).click()
  await expect(page.getByText('trunk',{exact:true})).toBeVisible()
  await page.goto('/')
  await page.getByRole('button',{name:'更多',exact:true}).click()
  await page.getByRole('button',{name:'连接器',exact:true}).click()
  await page.getByRole('button',{name:'引用 GitHub 仓库资料'}).click()
  await expect(page.getByRole('button',{name:'移除附件 GitHub · sample/docs'})).toBeVisible()
  await page.goto(section)
  await page.getByRole('button',{name:'已连接'}).click()
  await page.getByRole('button',{name:'断开连接'}).click()
  await expect(page.getByLabel('仓库地址')).toBeVisible()
  await page.reload()
  await expect(page.getByRole('button',{name:'连接',exact:true})).toBeVisible()
})
