import {test, expect} from '@playwright/test'
import {zipSync, unzipSync, strToU8} from 'fflate'
import {mkdir, readFile, writeFile} from 'node:fs/promises'
import {join} from 'node:path'

const preview = page => page.frameLocator('iframe[title="应用预览"]')
const openImport = page => page.getByRole('button', {name:'导入项目', exact:true}).click()
const submit = page => page.getByRole('button', {name:'导入并打开'}).click()

test('导入 ZIP 中的静态网站，运行脚本、查看代码并发布', async ({page}) => {
  await page.goto('/')
  await openImport(page)
  const files = zipSync({
    'demo/index.html':strToU8('<!doctype html><html><head><title>示例</title></head><body><button>开始</button><script src="./js/action.js"></script></body></html>'),
    'demo/js/action.js':strToU8("document.querySelector('button').onclick=e=>e.target.textContent='完成'"),
    'demo/.env':strToU8('SHOULD_BE_IGNORED=1'),
    'demo/node_modules/foo/index.js':strToU8(''),
    'demo/package.json':strToU8('{"scripts":{"build":"exit 1"}}')
  })
  await page.getByLabel('ZIP 或 HTML 文件').setInputFiles({name:'网站.zip',mimeType:'application/zip',buffer:Buffer.from(files)})
  await expect(page.getByText(/3 个文件 ·/)).toBeVisible()
  await expect(page.getByLabel('项目名称')).toHaveValue('网站')
  let releaseScript
  const delayed = new Promise(resolve => { releaseScript = resolve })
  await page.route('**/js/action.js', async route => {
    await delayed
    await route.continue()
  }, {times:1})
  await submit(page)
  await preview(page).getByText('开始').waitFor({state:'attached'})
  await expect(preview(page).getByText('开始')).toBeHidden()
  releaseScript()
  await preview(page).getByText('开始').click()
  await expect(preview(page).getByText('完成')).toBeVisible()
  await page.reload()
  await expect(page.getByLabel('修改需求')).toBeVisible()
  await page.getByRole('button',{name:'代码',exact:true}).click()
  await page.getByRole('button',{name:'js/action.js'}).click()
  await expect(page.locator('pre')).toContainText('完成')
  await page.getByRole('button',{name:'发布',exact:true}).click()
  await page.getByRole('button',{name:'确认发布'}).click()
  const url = await page.getByRole('dialog').getByRole('link').getAttribute('href')
  await page.goto(url)
  await page.getByText('开始').click()
  await expect(page.getByText('完成')).toBeVisible()
})

test('单文件 HTML 在移动端可导入，内联脚本能运行', async ({page}) => {
  await page.setViewportSize({width:390,height:844})
  await page.goto('/my-projects')
  await openImport(page)
  const picker = page.getByLabel('ZIP 或 HTML 文件')
  await picker.setInputFiles({name:'bad.zip', mimeType:'application/zip', buffer:Buffer.from('invalid')})
  await expect(page.getByRole('alert')).toContainText('ZIP')
  await picker.setInputFiles({name:'时钟.html',mimeType:'text/html',buffer:Buffer.from(
    '<!doctype html><button onclick="this.textContent=label">启动</button><script>const label="计时中"</script>')})
  await submit(page)
  await page.getByRole('button',{name:/版本 1/}).click()
  await preview(page).getByText('启动').click()
  await expect(preview(page).getByText('计时中')).toBeVisible()
})

test('从文件夹导入 React 项目', async ({page}, testInfo) => {
  const root = testInfo.outputPath('example')
  await mkdir(join(root, 'src'), {recursive:true})
  await writeFile(join(root, 'index.html'), '<div id="root"></div><script type="module" src="/src/main.tsx"></script>')
  await writeFile(join(root, 'src','main.tsx'), "import {createRoot} from 'react-dom/client';createRoot(document.getElementById('root')!).render(<h1>已导入页面</h1>)")
  await page.goto('/my-projects')
  await openImport(page)
  await page.getByLabel('项目文件夹').setInputFiles(root)
  await submit(page)
  await expect(preview(page).getByText('已导入页面')).toBeVisible()
})

test('外层目录中保留分离前端和 npm 清单，导出后回传成新草稿',async ({page})=>{
  await page.goto('/')
  await openImport(page)
  const entries={
    'demo/client/index.html':strToU8('<h1>首版客户端</h1>'),
    'demo/client/package.json':strToU8('{"dependencies":{"react":"19.2.0"}}'),
    'demo/.env':strToU8('hidden')
  }
  const file=buffer=>page.getByLabel('ZIP 或 HTML 文件').setInputFiles({name:'demo.zip',mimeType:'application/zip',buffer})
  await file(Buffer.from(zipSync(entries)))
  await submit(page)
  await expect(preview(page).getByText('首版客户端')).toBeVisible()
  const url=page.url()
  await page.getByLabel('项目菜单').click()
  const pending=page.waitForEvent('download')
  await page.getByText('下载当前版本 ZIP').click()
  const bundle=unzipSync(await readFile(await (await pending).path()))
  expect(bundle['client/package.json']).toBeDefined()
  expect(bundle['.env']).toBeUndefined()
  bundle['client/index.html']=strToU8('<h1>外部修改版</h1>')
  if(!await page.getByText('回传为新草稿',{exact:true}).isVisible()) await page.getByLabel('项目菜单').click()
  await page.getByText('回传为新草稿',{exact:true}).click()
  await file(Buffer.from(zipSync(bundle)))
  await page.getByRole('button',{name:'上传为新版本'}).click()
  await expect(preview(page).getByText('外部修改版')).toBeVisible()
  await expect(page).toHaveURL(url)
  await expect(page.locator('.editor-head .badge').first()).toHaveText('V2')
})
