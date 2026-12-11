import React, {useEffect, useState} from 'react'
import {createRoot} from 'react-dom/client'
import './style.css'

const sessions = [
  {title:'夜航西飞',group:'非虚构',date:'周六 · 14:00',room:'林地书房 · 二楼',note:'从二十世纪的东非出发，聊聊迁徙、飞行与自由。'},
  {title:'长日将尽',group:'小说',date:'周日 · 15:30',room:'林地书房 · 阅览室',note:'从管家史蒂文斯的公路旅行读起，讨论责任与自我。'},
  {title:'植物的故事',group:'自然',date:'下周六 · 14:00',room:'温室咖啡 · 花园',note:'带一本植物笔记，在阅读之后交换一份观察。'}
]
const currentIndex = () => {
  const match = /^#\/event(?:-(\d))?$/.exec(location.hash)
  return match ? Math.min(Number(match[1] ?? 0),sessions.length-1) : -1
}

function App() {
  const [index,setIndex] = useState(currentIndex)
  const [filter,setFilter] = useState('全部')
  const [status,setStatus] = useState('')
  const [sending,setSending] = useState(false)
  useEffect(() => {
    function change() {setIndex(currentIndex());setStatus('')}
    addEventListener('hashchange',change)
    return () => removeEventListener('hashchange',change)
  },[])
  const event = sessions[index]
  async function register(formEvent) {
    formEvent.preventDefault()
    const form = formEvent.currentTarget
    const name = String(new FormData(form).get('name')).trim()
    if (!name) return setStatus('请输入姓名')
    setSending(true)
    try {
      const result = await window.atomsData.create('registrations',{name,event:event.title})
      setStatus(result.id === 'example' ? '示例报名成功' : '报名成功')
      form.reset()
    } catch {
      setStatus('提交失败，请重试')
    } finally {
      setSending(false)
    }
  }
  return <div className="site">
    <header><a href="#/" className="wordmark"><span>林</span><strong>城市读书会</strong></a><a href="#/">活动一览</a></header>
    {event ? <main className="detail">
      <a className="back" href="#/">返回活动</a>
      <p className="eyebrow">{event.group} / 共读活动</p>
      <h1>{event.title}</h1><p>{event.note}</p>
      <dl><div><dt>时间</dt><dd>{event.date}</dd></div><div><dt>地点</dt><dd>{event.room}</dd></div></dl>
      <section className="form-card">
        <h2>预订座位</h2>
        <form onSubmit={register}>
          <label htmlFor="name">姓名</label><input id="name" name="name" required maxLength={80}/>
          <button id="register" disabled={sending}>{sending ? '正在提交' : '立即报名'}</button>
          {status && <p role="status">{status}</p>}
        </form>
      </section>
    </main> : <main>
      <div className="hero"><div><p className="eyebrow">周末共读</p><h1>城市读书会</h1><p>带上正在读的书，留一段周末的时间。</p></div><div className="books" aria-hidden="true"><i/><i/><i/></div></div>
      <section className="catalog" aria-label="共读活动">
        <div className="section-head"><h2>近期活动</h2><div className="filters">{['全部','非虚构','小说','自然'].map(label =>
          <button key={label} aria-pressed={filter === label} onClick={() => setFilter(label)}>{label}</button>)}</div></div>
        <div className="grid">{sessions.map((item,i) => (filter === '全部' || filter === item.group) && <article key={item.title}>
          <p className="eyebrow">{item.group} · {item.date}</p><h3>{item.title}</h3><p>{item.note}</p>
          <a href={i ? '#/event-' + i : '#/event'} aria-label={i ? item.title + '活动详情' : '活动详情'}>活动详情</a>
        </article>)}</div>
      </section>
    </main>}
  </div>
}
createRoot(document.getElementById('root')).render(<App/>)
