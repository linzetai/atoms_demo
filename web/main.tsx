import {applyTheme} from './theme'
import {useCallback, useEffect, useState} from 'react'
import {createRoot} from 'react-dom/client'
import {ArrowLeft, ArrowUp, ArrowUpRight, BookOpen, Boxes, Compass, FolderOpen, LayoutGrid, ListChecks, Plus, ScanLine, Sparkles, Zap} from 'lucide-react'
import {api, type Home} from './api'
import {Editor} from './editor'
import {WorkspacePicker} from './workspaces'
import {AppView} from './app-view'
import {Settings} from './settings'
import './style.css'

function Logo() {
  return <a href="/" className="brand"><span><Boxes size={20}/></span>Forma</a>
}

function App() {
  const [home, setHome] = useState<Home>()
  const [error, setError] = useState('')
  useEffect(() => { void api<Home>('/home').then(setHome).catch(e => setError(e.message)) }, [])
  useEffect(() => { applyTheme(home?.account?.theme ?? 'system') }, [home])
  if (location.pathname === '/settings') return <Settings key={home ? 'ready' : 'loading'} home={home}/>
  const project = /^\/projects\/([0-9a-f-]+)$/.exec(location.pathname)?.[1]
  return project ? <Editor projectId={project} home={home}/> : <Dashboard key={home?.account?.id ?? 'guest'} home={home} initialError={error}/>
}

function Dashboard({home, initialError}: {home?: Home; initialError: string}) {
  const [tab, setTab] = useState('发现')
  const [page, setPage] = useState('首页')
  const [mode, setMode] = useState<string>(home?.account?.mode ?? 'build')
  const [prompt, setPrompt] = useState('')
  const [error, setError] = useState('')
  const [pending, setPending] = useState(false)
  const [example, setExample] = useState(false)
  const create = useCallback(async (body: object) => {
    setPending(true)
    setError('')
    try {
      const result = await api<{id: string}>('/projects', body)
      location.assign('/projects/' + result.id)
    } catch (error) {
      setError((error as Error).message)
      setPending(false)
    }
  }, [])
  const [updated, setUpdated] = useState<Home['projects']>()
  const [archived, setArchived] = useState(false)
  const [editing, setEditing] = useState('')
  const all = updated ?? home?.projects ?? []
  const projects = all.filter(item => !item.archived)
  const canEdit = home?.workspace?.role !== 'viewer'
  const mutateProject = async (id:string, action:string, body:object) => {
    setError('')
    setPending(true)
    try {
      await api('/projects/' + id + '/' + action, body)
      setUpdated((await api<Home>('/home')).projects)
      setEditing('')
    } catch (e) {setError((e as Error).message)}
    finally {setPending(false)}
  }
  const listed = archived ? all.filter(item => item.archived) : projects
  const list = <>
    <button className="quiet" onClick={() => setArchived(!archived)}>{archived ? '查看进行中的项目' : '查看已归档项目'}</button>
    <div className="project-grid">{listed.length ? listed.map(project =>
      <div className="project-card" key={project.id}>
        <a className="project-link" href={'/projects/' + project.id}>
          <span className="card-symbol"><FolderOpen size={18}/></span><span><strong>{project.title}</strong>
          <small>{project.archived ? '已归档' : project.published ? '已发布' : project.draft ? '草稿' : '项目'}</small></span>
          <ArrowUpRight className="project-arrow" size={17}/>
        </a>
        {canEdit && <div className="project-actions">{project.archived
          ? <button className="quiet" disabled={pending} onClick={() => void mutateProject(project.id,'restore-project',{})}>恢复项目</button>
          : editing === project.id ? <form className="settings-actions" onSubmit={e => {
            e.preventDefault()
            void mutateProject(project.id,'rename',{title:new FormData(e.currentTarget).get('title')})
          }}><input aria-label="项目名称" name="title" defaultValue={project.title} maxLength={80} required/>
            <button className="quiet" disabled={pending}>保存</button></form>
          : <><button className="quiet" onClick={() => setEditing(project.id)}>重命名</button>
            <button className="quiet" disabled={pending} onClick={() => void mutateProject(project.id,'archive',{})}>归档</button></>}
        </div>}
      </div>) : <div className="empty">{archived ? '还没有归档项目。' : '创建应用后，你可以在这里重新打开它。'}</div>}</div>
  </>
  return <div className="dashboard">
    <aside className="sidebar">
      <Logo/>
      <WorkspacePicker home={home}/>
      <button className="new-button" disabled={!canEdit} onClick={() => {setPage('首页'); setExample(false); setTimeout(() => document.getElementById('idea')?.focus(), 0)}}><Plus size={17}/> 新建项目</button>
      <nav aria-label="侧边导航">
        {[[LayoutGrid, '首页'], [FolderOpen, '我的项目'], [Compass, '发现']].map(([Icon, name]) =>
          <button aria-current={page === name ? 'page' : undefined} className={page === name ? 'current' : ''} key={String(name)} onClick={() => {setPage(String(name)); setExample(false)}}>{typeof Icon !== 'string' && <Icon size={17}/>} {String(name)}</button>)}
      </nav>
      {projects.length > 0 && <div className="recents"><small>最近打开</small>{projects.slice(0, 5).map(p =>
        <a href={'/projects/' + p.id} key={p.id}><FolderOpen size={14}/>{p.title}</a>)}</div>}
      <a className="sidebar-foot" aria-label="账户设置" href="/settings"><span className="avatar personal">{home?.account?.display.slice(0,1) ?? '访'}</span><span><strong>{home?.account?.display ?? '登录或注册'}</strong><small>{home?.account ? '账户设置' : '跨设备访问项目'}</small></span></a>
    </aside>
    <main className="dashboard-body">
      <div className="dash-top"><span>{page}</span><div className="settings-actions">{home?.credits && <a className="quiet balance-link" href="/settings#credits">{home.credits.available} 积分</a>}{home?.mode === 'fixture' && <span className="badge">测试适配器</span>}</div></div>
      {page === '首页' && <section className="hero">
        <div className="hero-content">
          <div className="hero-mark"><Sparkles size={24} strokeWidth={1.7}/></div>
          <h1>今天想做一个什么应用？</h1>
          <form className="composer hero-composer" onSubmit={e => {e.preventDefault(); void create({mode,prompt})}}>
            <textarea id="idea" aria-label="应用需求" maxLength={8000} value={prompt} onChange={e => setPrompt(e.target.value)} placeholder="例如，做一个读书会报名应用，包含活动列表、详情和报名表…"/>
            <div className="compose-actions">
              <div className="segmented">
                <button type="button" aria-pressed={mode === 'build'} className={mode === 'build' ? 'selected' : ''} onClick={() => setMode('build')}><Zap size={15}/>构建</button>
                <button type="button" aria-pressed={mode === 'plan'} className={mode === 'plan' ? 'selected' : ''} onClick={() => setMode('plan')}><ListChecks size={15}/>计划</button>
              </div>
              <button className="send" aria-label="开始" disabled={pending || !prompt.trim() || !home || !canEdit}><ArrowUp size={18}/></button>
            </div>
          </form>
          <div className="suggestions">
            {['读书会报名应用', '可筛选的费用清单', '带优先级的待办看板'].map(text => <button key={text} onClick={() => {setPrompt('做一个' + text); document.getElementById('idea')?.focus()}}>{text}</button>)}
          </div>
        </div>
      </section>}
      <section className="library">
        {(error || initialError) && <p className="error" role="alert">{error || initialError}{error.includes('积分') && <a className="quiet" href="/settings#credits">查看套餐</a>}</p>}
        {page === '首页' ? <div className="tabs library-tabs">{['发现','我的项目','模板'].map(item =>
          <button key={item} className={tab === item ? 'selected' : ''} onClick={() => {setTab(item); setExample(false)}}>{item}</button>)}</div>
          : <h2>{page}</h2>}
        {page === '我的项目' || (page === '首页' && tab === '我的项目') ? list : example && home ? <>
          <div className="example-toolbar"><button className="quiet" onClick={() => setExample(false)}><ArrowLeft size={16}/>返回</button>
            <strong>城市读书会</strong><button className="primary" disabled={pending || !canEdit} onClick={() => void create({template: home.example.id})}>克隆为项目</button></div>
          <iframe className="example-frame" title="发现应用预览" sandbox="allow-scripts allow-forms" src={home.example.url}/>
        </> : <div className="discover">
          <button className="discover-card" onClick={() => home && (tab === '模板' && page === '首页' ? canEdit && void create({template: home.example.id}) : setExample(true))}>
            <div className="cover"><div className="cover-window"><span className="cover-icon"><BookOpen size={29}/></span><span>城市读书会</span><span className="cover-line"/><span className="cover-line short"/></div><div className="cover-bubble"><ScanLine size={24}/></div></div>
            <div className="discover-title"><span><strong>城市读书会</strong><small>活动展示与报名</small></span><ArrowUpRight size={18}/></div>
          </button>
        </div>}
      </section>
    </main>
  </div>
}

createRoot(document.getElementById('root')!).render(location.pathname === '/app-view' ? <AppView/> : <App/>)
