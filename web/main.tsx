import {applyTheme} from './theme'
import {useCallback, useState} from 'react'
import {createRoot} from 'react-dom/client'
import {ArrowLeft, ArrowUp, ArrowUpRight, Boxes, FolderOpen, House, Library, PanelLeftClose, PanelLeftOpen, Menu, X, Plus, Star, Bookmark, Gamepad2, Presentation, Copy, ExternalLink, ChevronRight, Search, Upload} from 'lucide-react'
import {ImportDialog} from './import-dialog'
import {api, syncSessionTabs, previewViewport, type Home, type Project} from './api'
import {Drawer,useCompact,useComposerViewport} from './mobile'
import {ModePicker, submitOnEnter} from './composer'
import {ComposerTools,ReferenceChips,useComposerReferences} from './composer-tools'
import {Editor} from './editor'
import {WorkspacePicker} from './workspaces'
import {AppView} from './app-view'
import {AccountFooter,Profile} from './account-menu'
import {Settings} from './settings'
import {SlideOptionsPicker,type SlideOptions} from './slide-options'
import {SlideFan,SlideGallery,type SlideTheme} from './slide-gallery'
import './slides.css'
import './style.css'
import './surfaces.css'
import './account.css'

function Logo() {
  return <a href="/" className="brand"><span><Boxes size={20}/></span>Forma</a>
}

type PageData = {home?:Home;project?:Project;error?:string}
const projectId = /^\/projects\/([0-9a-f-]+)$/.exec(location.pathname)?.[1]

function App({home,project,error}:PageData) {
  useComposerViewport()
  if (location.pathname.startsWith('/profile/')) return <Profile home={home}/>
  if (location.pathname === '/settings') return <Settings home={home}/>
  return projectId ? <Editor projectId={projectId} initialProject={project} initialError={error} home={home}/> : <Dashboard home={home} initialError={error ?? ''}/>

}

function Dashboard({home, initialError}: {home?: Home; initialError: string}) {
  const refs=useComposerReferences()
  const [tab, setTab] = useState('发现')
  const paths: Record<string,string> = {'/':'首页','/game':'游戏','/slides':'幻灯片','/my-projects':'项目','/resources':'资源','/discover':'发现','/templates':'模板','/discover/reading-club':'城市读书会','/discover/snake':'方格贪吃蛇'}
  const page = paths[location.pathname] ?? '首页'
  const [collapsed,setCollapsed] = useState(sessionStorage.getItem('sidebar') === 'collapsed')
  const [showGameLink,setShowGameLink] = useState(()=>!sessionStorage.getItem('game-banner-dismissed'))
  const [filter,setFilter] = useState('全部')
  const [addingFolder,setAddingFolder] = useState(false)
  const [importing, setImporting] = useState(false)
  const folderId = new URLSearchParams(location.search).get('folder')
  const folder = home?.folders.find(item => item.id === folderId)
  const [query,setQuery] = useState('')
  const [saved,setSaved] = useState<boolean>()
  const example = home?.examples.find(item => location.pathname === '/discover/'+item.id)
  const isSaved = saved ?? example?.saved
  const snake = home?.examples.find(item => item.id === 'snake')
  const [showGame,setShowGame] = useState(true)
  const resourceFilter = new URLSearchParams(location.search).get('filter') ?? '全部'
  const isLibraryPage = ['资源','模板','发现'].includes(page)
  const [notice,setNotice] = useState('')
  const [mode, setMode] = useState<string>(home?.account?.mode ?? 'build')
  const [prompt, setPrompt] = useState(new URLSearchParams(location.search).get('prompt')?.slice(0,8000) ?? '')
  const [error, setError] = useState('')
  const [pending, setPending] = useState(false)
  const create = useCallback(async (body: object) => {
    setPending(true)
    setError('')
    try {
      const result = await api<{id: string}>('/projects', {...body,viewport:previewViewport()})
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
  const importButton = home && canEdit && <button type="button" className="quiet" disabled={pending}
    onClick={() => setImporting(true)}><Upload size={15}/>导入项目</button>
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
  const slides=page==='幻灯片'
  const [slideOptions,setSlideOptions]=useState<SlideOptions|null>(null)
  const [slideTheme,setSlideTheme]=useState<SlideTheme|null>(null)
  const starter = page === '游戏' || page === '幻灯片'
  const ready = !!home && canEdit && !pending && !refs.reading && !!(prompt.trim() || refs.files.length)
  const listed = (archived ? all.filter(item => item.archived) : projects)
    .filter(item => (!folderId || item.folder === folderId) && (filter !== '已收藏' || item.favorite) && item.title.toLowerCase().includes(query.trim().toLowerCase()))
  const examples = (home?.examples ?? []).filter(item => {
    if (page === '游戏') return item.category === page
    if (!isLibraryPage || resourceFilter === '全部') return true
    return resourceFilter === '已保存' ? item.saved : item.category === resourceFilter
  })
  const list = <>
    <div className="project-filters"><div className="pill-tabs">{['全部','已收藏'].map(name =>
      <button key={name} aria-pressed={filter === name} onClick={() => setFilter(name)}>{name}</button>)}</div>
      <label className="search-field"><Search size={15}/><input aria-label="搜索项目" placeholder="搜索项目" value={query} onChange={e => setQuery(e.target.value)}/></label>
    <button className="quiet" onClick={() => setArchived(!archived)}>{archived ? '查看进行中的项目' : '查看已归档项目'}</button></div>
    <div className="project-grid">{listed.length ? listed.map(project =>
      <div className="project-card" key={project.id}>
        <a className="project-link" href={'/projects/' + project.id}>
          <span className="card-symbol"><FolderOpen size={18}/></span><span><strong>{project.title}</strong>
          <small>{project.archived ? '已归档' : project.published ? '已发布' : project.draft ? '草稿' : '项目'}</small></span>
          <ArrowUpRight className="project-arrow" size={17}/>
        </a>
        <div className="project-actions"><button className="quiet" aria-label={(project.favorite ? '取消收藏 ' : '收藏 ') + project.title} aria-pressed={!!project.favorite} disabled={pending}
          onClick={() => void mutateProject(project.id,'favorite',{saved:!project.favorite})}><Star size={15} fill={project.favorite ? 'currentColor' : 'none'}/></button>{canEdit && (project.archived
          ? <button className="quiet" disabled={pending} onClick={() => void mutateProject(project.id,'restore-project',{})}>恢复项目</button>
          : editing === project.id ? <form className="settings-actions" onSubmit={e => {
            e.preventDefault()
            void mutateProject(project.id,'rename',{title:new FormData(e.currentTarget).get('title')})
          }}><input aria-label="项目名称" name="title" defaultValue={project.title} maxLength={80} required/>
            <button className="quiet" disabled={pending}>保存</button></form>
          : <><button className="quiet" onClick={() => setEditing(project.id)}>重命名</button>
            {(home?.folders.length ?? 0) > 0 && <select aria-label={'移动 '+project.title+' 到文件夹'} value={project.folder ?? ''} disabled={pending} onChange={e => void mutateProject(project.id,'folder',{folder:e.target.value || null})}>
              <option value="">无文件夹</option>{home?.folders.map(f => <option key={f.id} value={f.id}>{f.name}</option>)}</select>}
            <button className="quiet" disabled={pending} onClick={() => void mutateProject(project.id,'archive',{})}>归档</button></>)}
        </div>
      </div>) : <div className="empty">{query ? '没有匹配的项目。' : filter === '已收藏' ? '还没有收藏的项目。' : archived ? '还没有归档项目。' : '创建应用后，你可以在这里重新打开它。'}</div>}</div>
  </>
  function toggleSidebar() {
    sessionStorage.setItem('sidebar',collapsed ? 'expanded' : 'collapsed')
    setCollapsed(!collapsed)
  }
  const compact = useCompact()
  const [drawer,setDrawer] = useState(false)
  const sidebar = <>
      <div className="brand-row"><Logo/><button className="icon-button sidebar-toggle" aria-label={collapsed ? '展开侧栏' : '收起侧栏'} onClick={toggleSidebar}>{collapsed ? <PanelLeftOpen size={17}/> : <PanelLeftClose size={17}/>}</button></div>
      <WorkspacePicker home={home}/>
      <nav aria-label="侧边导航">
        {[[House,'首页','/'],[Library,'资源','/resources'],[FolderOpen,'项目','/my-projects']].map(([Icon,name,path]) =>
          <a aria-current={page === name ? 'page' : undefined} href={String(path)} key={String(name)} title={String(name)}>{typeof Icon !== 'string' && <Icon size={17}/>}<span>{String(name)}</span></a>)}
      </nav>
      <div className="folder-nav"><small>文件夹</small>{home?.folders.map(f => <a href={'/my-projects?folder='+f.id} key={f.id} aria-current={folderId === f.id ? 'page' : undefined}><FolderOpen size={15}/>{f.name}</a>)}
        {canEdit && (addingFolder ? <form onSubmit={async e => {
          e.preventDefault()
          const name = new FormData(e.currentTarget).get('name')
          setPending(true)
          try {const f = await api<{id:string}>('/folders',{name});location.assign('/my-projects?folder='+f.id)}
          catch (e) {setError((e as Error).message);setPending(false)}
        }}><input aria-label="文件夹名称" name="name" required autoFocus maxLength={64}/><button disabled={pending}>创建</button><button type="button" onClick={() => setAddingFolder(false)}>取消</button></form>
          : <button onClick={() => setAddingFolder(true)}><Plus size={14}/>创建文件夹</button>)}</div>
      <div className="recents"><div className="recent-head"><small>最近</small>
      <button className="icon-button new-project" aria-label="新建项目" title="新建项目" disabled={!canEdit} onClick={() => {
        if (page !== '首页') location.assign('/#idea')
        else document.getElementById('idea')?.focus()
      }}><Plus size={16}/></button>
      </div>{projects.slice(0,5).map(p => <a href={'/projects/'+p.id} key={p.id}>{p.title}</a>)}</div>
      <AccountFooter home={home} compact={compact}/>
  </>
  return <div className={'dashboard' + (collapsed && !compact ? ' rail' : '')}>
    {importing && <ImportDialog folder={folder?.id} onClose={() => setImporting(false)}/>}
    {compact ? drawer && <Drawer onClose={()=>setDrawer(false)}>{sidebar}</Drawer> : <aside className="sidebar">{sidebar}</aside>}
    <main className="dashboard-body">
      {compact && page === '首页' && showGameLink && <div className="game-banner">
        <Gamepad2 size={16}/><strong>一句话生成贪吃蛇</strong><a href="/game">去试玩 <ArrowUpRight size={13}/></a>
        <button className="icon-button" aria-label="关闭游戏推荐" onClick={()=>{sessionStorage.setItem('game-banner-dismissed','1');setShowGameLink(false)}}><X size={15}/></button>
      </div>}
      <div className="dash-top">{compact && <button className="icon-button" aria-label="菜单" onClick={()=>setDrawer(true)}><Menu size={18}/></button>}<span>{page === '首页' ? '' : page}</span><div className="settings-actions">{home?.credits && home.account?.show_balance!==0 && <a className="quiet balance-link" href="/settings#credits">{home.credits.available} 积分</a>}{home?.mode === 'fixture' && <span className="badge">测试适配器</span>}</div></div>
      {(page === '首页' || starter) && <section className={'hero'+(page === '游戏' ? ' game-hero' : slides ? ' slide-hero' : '')}>
        <div className="hero-content">
          {slides ? <SlideFan/> : <img className="team-portrait" src="/team.png" alt=""/>}
          <h1>{slides ? '你想创建什么样的幻灯片？' : starter ? '你想创建什么'+page+'？' : '你的下一个产品从这里开始'+(home?.account ? '，'+home.account.display : '')+'。'}</h1>
          {page === '游戏' && snake && <div className="game-intro">{showGame && <iframe title="贪吃蛇试玩" sandbox="allow-scripts" src={snake.url+'#/mini'}/>}
            <button onClick={() => setShowGame(!showGame)}>{showGame ? '收起试玩' : '展开试玩'}</button></div>}
          <form className="composer hero-composer" onSubmit={e => {
            e.preventDefault()
            if (!ready) return
            const request=refs.compose(starter && !slides ? prompt+'\n产物类型：'+page : prompt)
            if (request.length>8000) {refs.setError('需求与附件合计超过 8000 个字符，请缩短内容。');return}
            void create({mode,prompt:request,...(slides ? {productType:'slides',slideOptions,slideTheme:slideTheme?.id.startsWith('custom-')?slideTheme:slideTheme?.id} : {})})
          }}>
            {slides && slideTheme && <button type="button" className="slide-chip" aria-label="删除模板" onClick={()=>setSlideTheme(null)}><Presentation size={14}/>{slideTheme.name} ×</button>}<ReferenceChips refs={refs}/>
            <textarea id="idea" aria-label="应用需求" maxLength={8000} value={prompt} onKeyDown={e => submitOnEnter(e,ready)} onChange={e => setPrompt(e.target.value)} placeholder={slides ? '描述演示主题、受众和页数' : page === '游戏' ? '描述你想构建的游戏，或浏览下方的游戏示例' : '让智能体团队实现你的想法'}/>
            <div className="compose-actions">
              <ComposerTools home refs={refs}/>{slides && <span className="slide-mode">幻灯片</span>}
              <span className="heading-spacer"/>{slides && <SlideOptionsPicker enabled={!!slideTheme||!!prompt.trim()} value={slideOptions} onChange={setSlideOptions}/>}<ModePicker mode={mode} onChange={setMode}/>
              <button className="send" aria-label="开始" disabled={!ready}><ArrowUp size={18}/></button>
            </div>
          </form>
          <div className="starter-links">{slides ? null : starter ? <><a href="/">返回首页</a>
            <button onClick={() => {setPrompt(page === '游戏' ? '做一个中文贪吃蛇网页游戏，支持方向键、触屏方向按钮、暂停、重开和分数。' : '制作一个可用方向键翻页的产品发布演示文稿，包含封面、用户需求、解决方案和总结。');document.getElementById('idea')?.focus()}}>使用{page === '游戏' ? '贪吃蛇' : '产品发布'}示例需求</button></>
            : <><a href="/slides"><Presentation size={15}/>幻灯片</a><a href="/game"><Gamepad2 size={15}/>游戏</a>{importButton}</>}</div>
        </div>
      </section>}
      <section className="library">
        {(error || initialError) && <p className="error" role="alert">{error || initialError}{error.includes('积分') && <a className="quiet" href="/settings#credits">查看套餐</a>}</p>}
        {page === '首页' ? <div className="library-head"><div className="pill-tabs">{['发现','项目','模板'].map(item =>
          <button key={item} aria-pressed={tab === item} onClick={() => setTab(item)}>{item}</button>)}</div>
          <a className="quiet" href={tab === '项目' ? '/my-projects' : tab === '模板' ? '/templates' : '/discover'}>查看全部<ChevronRight size={14}/></a></div>
          : page === '项目' ? <div className="library-head"><h2>{folder?.name ?? page}</h2>{importButton}</div>
          : slides ? null : <h2>{page === '游戏' ? '游戏示例' : page}</h2>}
        {isLibraryPage && <div className="resource-nav"><div className="pill-tabs">
          <a href="/discover" aria-current={page !== '模板' ? 'page' : undefined}>发现</a><a href="/templates" aria-current={page === '模板' ? 'page' : undefined}>模板</a></div>
          <nav aria-label="资源分类">{['全部','网站','游戏','已保存'].map(name => <a className="quiet" key={name} aria-current={resourceFilter === name ? 'page' : undefined} href={location.pathname+'?filter='+encodeURIComponent(name)}>{name}</a>)}</nav></div>}
        {slides ? <SlideGallery onPick={theme=>{setSlideTheme(theme);document.getElementById('idea')?.focus()}}/> : page === '项目' || (page === '首页' && tab === '项目') ? list : example ? <>
          <div className="example-toolbar"><a className="quiet" href="/discover"><ArrowLeft size={16}/>返回发现</a><span className="heading-spacer"/>
            <a className="quiet" href={example.url} target="_blank" rel="noreferrer"><ExternalLink size={15}/>在浏览器中打开</a>
            <button className="quiet" onClick={() => void navigator.clipboard.writeText(location.href).then(() => setNotice('链接已复制')).catch(() => setNotice(location.href))}><Copy size={15}/>复制链接</button>
            <button className="quiet" aria-pressed={!!isSaved} disabled={pending} onClick={async () => {
              setPending(true)
              try {const result = await api<{saved:boolean}>('/examples/'+example.id+'/save',{saved:!isSaved});setSaved(result.saved)}
              catch (e) {setError((e as Error).message)}
              finally {setPending(false)}
            }}><Bookmark size={15}/>{isSaved ? '已保存' : '保存'}</button>
            <button className="primary" disabled={pending || !canEdit} onClick={() => void create({template: example.id})}>克隆为项目</button></div>
          {notice && <p role="status">{notice}</p>}
          <iframe className="example-frame" title="发现应用预览" sandbox="allow-scripts allow-forms" src={example.url}/>
        </> : <div className="discover">{examples.map(item =>
          <a key={item.id} className="discover-card" href={'/discover/'+item.id}>
            <img className="app-cover" src={'/'+item.id+'.jpg'} alt=""/>
            <div className="discover-title"><span><strong>{item.label}</strong><small>{item.description}</small></span><ArrowUpRight size={18}/></div>
          </a>)}{home && examples.length === 0 && <p className="empty">还没有保存的资源。</p>}
        </div>}
      </section>
    </main>
  </div>
}

async function start() {
  syncSessionTabs()
  const root = createRoot(document.getElementById('root')!)
  if (location.pathname === '/app-view') {root.render(<AppView/>);return}
  const data:PageData = {}
  try {
    const [home,project] = await Promise.all([api<Home>('/home'),projectId ? api<Project>('/projects/'+projectId) : undefined])
    data.home = home
    data.project = project
  } catch (error) {data.error=(error as Error).message}
  if (data.home?.account) applyTheme(data.home.account.theme)
  root.render(<App {...data}/>)
}
void start()
