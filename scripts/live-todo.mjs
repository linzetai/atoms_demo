import assert from 'node:assert/strict'
import {expect} from '@playwright/test'
import {mkdir,writeFile} from 'node:fs/promises'

export async function verifyTodo({call,wait,info}, browser, evidenceDir) {
  assert.equal(info.mode,'live')
  const prompt = '做一个中文私有待办应用。任务保存到访客私有 tasks 集合，使用 atomsData。输入框可访问名称为「任务名称」，按钮「添加」，初始列表为空。用 li 展示每条任务，内含任务文字、复选框和「删除」按钮。'
  const {id,runId} = await call('/projects',{prompt})
  const result = await wait(id,runId)
  const route = '/projects/' + id
  const {url} = await call(route + '/publish',{})
  await verifyPublishedTodo(browser,url)
  await mkdir(evidenceDir,{recursive:true})
  await writeFile(evidenceDir + '/todo.json',JSON.stringify({id,url,run:result.evidence,model:info.model,
    verified:['create','reload','update','visitor-isolation','delete']},null,2))
}

export async function verifyPublishedTodo(browser,url) {
  const context = await browser.newContext()
  try {
    const page = await context.newPage()
    await page.goto(url)
    const frame = page.frameLocator('iframe[title="应用"]')
    await frame.getByLabel('任务名称',{exact:true}).fill('回访读者')
    await frame.getByRole('button',{name:'添加',exact:true}).click()
    await frame.getByText('回访读者',{exact:true}).waitFor()
    await page.reload()
    const row = frame.getByRole('listitem').filter({hasText:'回访读者'})
    const done = row.getByRole('checkbox')
    await done.click()
    await expect(done).toBeChecked()
    await page.reload()
    await expect(done).toBeChecked()
    const visitor = await browser.newPage()
    const listed = tab => tab.waitForResponse(reply => reply.url().includes('/api/app-data/apps/') && reply.request().postDataJSON()?.action === 'list' && reply.ok())
    const [visitorList] = await Promise.all([listed(visitor),visitor.goto(url)])
    assert.deepEqual(await visitorList.json(),[])
    const other = visitor.frameLocator('iframe[title="应用"]')
    await other.getByLabel('任务名称',{exact:true}).waitFor()
    assert.equal(await other.getByText('回访读者',{exact:true}).count(),0)
    await row.getByRole('button',{name:/删除/}).click()
    await frame.getByText('回访读者',{exact:true}).waitFor({state:'detached'})
    // A freshly opened tab has the same visitor cookie and no pending list requests from the deleted row.
    const reopened = await context.newPage()
    const [afterDelete] = await Promise.all([listed(reopened),reopened.goto(url)])
    assert.deepEqual(await afterDelete.json(),[])
    const after = reopened.frameLocator('iframe[title="应用"]')
    await after.getByLabel('任务名称',{exact:true}).waitFor()
    assert.equal(await after.getByText('回访读者',{exact:true}).count(),0)
    await visitor.close()
  } finally {await context.close()}
}
