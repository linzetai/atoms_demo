import {readFile, writeFile} from 'node:fs/promises'
import {join} from 'node:path'
import {setTimeout} from 'node:timers/promises'

export async function fixtureGenerate({run, dir, emit, signal}) {
  emit('tool', '测试适配器读取项目')
  await setTimeout(200, undefined, {signal})
  if (run.prompt.includes('[fail]')) throw new Error('测试注入的运行失败')
  if (run.kind === 'plan') {
    return '## 页面\n列表、详情与表单。\n\n## 数据\n活动及报名记录。\n\n## 验收\n浏览活动详情、提交报名并查看结果。\n\n' + run.prompt
  }
  const file = join(dir, 'src/main.jsx')
  const previous = await readFile(file, 'utf8')
  if (previous.includes('fixture-app')) {
    const next = previous.replace(/const button = .*\n/, `const button = ${JSON.stringify(run.prompt.includes('预留席位') ? '预留席位' : '保存报名')}\n`)
      .replace(/const title = .*\n/, `const title = ${JSON.stringify(run.prompt.includes('新版') ? '新版读书会' : '城市读书会')}\n`)
    await writeFile(file, next)
  } else {
    await writeFile(file, `import React, {useState} from 'react'
import {createRoot} from 'react-dom/client'
const title = ${JSON.stringify(run.lane === 'B' ? '周末读书会' : '城市读书会')}
const button = '立即报名'
function App() {
  const [detail, setDetail] = useState(location.hash === '#/event')
  const [items, setItems] = useState([])
  const [status, setStatus] = useState('')
  onhashchange = () => setDetail(location.hash === '#/event')
  return <main id="fixture-app" style={{margin:'3rem auto',maxWidth:560,padding:24,fontFamily:'system-ui'}}>
    <h1>{title}</h1><a href="#/event">活动详情</a>
    {detail ? <form onSubmit={async event => {
      event.preventDefault()
      const name = new FormData(event.currentTarget).get('name')
      try { await window.atomsData.create('registrations', {name}); setStatus('报名成功') }
      catch { setStatus('报名失败') }
    }}><label>姓名 <input name="name" required /></label><button id="register">{button}</button><p role="status">{status}</p></form>
    : <><p>周六下午，带上最近在读的一本书。</p><form onSubmit={event => {
      event.preventDefault()
      const value = new FormData(event.currentTarget).get('task')
      setItems([...items,{value,done:false}])
    }}><input name="task" aria-label="新任务" required/><button>添加任务</button></form>
    {items.map((item,index) => <label key={index}><input type="checkbox" checked={item.done} onChange={() => setItems(items.map((task,id) => id === index ? {...task,done:!task.done} : task))}/>{item.value}</label>)}</>}
  </main>
}
createRoot(document.getElementById('root')).render(<App />)
`)
  }
  await writeFile(join(dir, 'app.json'), JSON.stringify({
    routes: [{label: '首页', path: '#/'}, {label: '活动详情', path: '#/event'}],
    collections: {registrations: {name: 'string'}}
  }))
  emit('tool', '测试适配器保存 src/main.jsx')
  emit('source', 'src/main.jsx\n' + (await readFile(file,'utf8')).slice(0,6000))
  return '已完成测试构建源码。'
}
