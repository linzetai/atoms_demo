import {test,expect} from '@playwright/test'

test('跟随实时文件和构建，暂停固定视图，手动回看再恢复',async({page,request},info)=>{
  const origin=info.project.use.baseURL
  const result=await request.post('/api/projects',{headers:{origin},data:{template:'reading-club'}})
  const {id}=await result.json()
  const project=(await (await request.get('/api/projects/'+id)).json())
  await page.context().addCookies((await request.storageState()).cookies)
  const run={id:'follow-test',kind:'build',state:'running',created:Date.now(),prompt:'修改页面',result:null}
  let done=false
  await page.route('**/api/projects/'+id,route=>route.fulfill({json:{...project,runs:[{...run,state:done?'succeeded':'running'}]}}))
  await page.addInitScript(()=>{
    const Native=window.EventSource
    window.EventSource=class extends EventTarget {
      static CLOSED=Native.CLOSED
      constructor(url){super();if(url.includes('follow-test'))window.testStream=this}
      close(){}
    }
  })
  await page.goto('/projects/'+id)
  const emit=async(kind,text,n)=>page.evaluate(({kind,text,n})=>{
    window.testStream.onmessage({data:JSON.stringify({id:n,kind,text,created:Date.now()})})
  },{kind,text,n})
  const toolbar=page.getByRole('toolbar',{name:'工作区工具'})
  const tab=name=>toolbar.getByRole('button',{name,exact:true})
  const follow=page.getByRole('button',{name:'正在跟随智能体',exact:true})
  await expect(follow).toBeVisible()
  await emit('writing',JSON.stringify({path:'src/site.css',characters:82}),1)
  await expect(tab('代码')).toHaveAttribute('aria-pressed','true')
  await emit('source','src/site.css\nheader { color: red; }',2)
  await expect(page.locator('.source-code pre')).toHaveText('header { color: red; }')
  await follow.click()
  await emit('build','开始构建应用',3)
  await expect(tab('代码')).toHaveAttribute('aria-pressed','true')
  await page.getByRole('button',{name:'跟随智能体',exact:true}).click()
  await expect(page.getByRole('log',{name:'构建日志'})).toContainText('开始构建应用')
  await page.getByRole('button',{name:/已保存文件.*site.css/}).click()
  await expect(tab('代码')).toHaveAttribute('aria-pressed','true')
  await expect(page.getByRole('button',{name:'跟随智能体',exact:true})).toBeVisible()
  await page.getByRole('button',{name:'跟随智能体',exact:true}).click()
  await emit('tool','list_files',4)
  await emit('tool','read_file app.json',5)
  const earlier=page.getByRole('button',{name:'显示 2 个更多'})
  await expect(earlier).toBeVisible()
  await expect(page.getByRole('button',{name:/已保存文件.*site.css/})).toHaveCount(0)
  await earlier.click()
  await page.getByRole('button',{name:/已保存文件.*site.css/}).click()
  await expect(page.locator('.source-code pre')).toHaveText('header { color: red; }')
  await page.getByRole('button',{name:'收起较早步骤'}).click()
  await emit('tool','read_file 返回错误',6)
  await expect(page.getByText('读取文件失败',{exact:true})).toBeVisible()
  await page.getByRole('button',{name:'跟随智能体',exact:true}).click()
  done=true
  await emit('succeeded','版本可预览',7)
  await page.evaluate(()=>window.testStream.dispatchEvent(new Event('complete')))
  await expect(tab('预览')).toHaveAttribute('aria-pressed','true')
  await expect(follow).toHaveCount(0)
})
