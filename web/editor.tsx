import {useCallback, useEffect, useRef, useState} from 'react'
import {SlidersHorizontal, ArrowLeft, ArrowUp, ArrowUpRight, Code2, Database, GitCompareArrows, ChevronDown, ChevronsLeft, ChevronsRight, FolderOpen, History, Monitor, MousePointer2, RefreshCw, Smartphone, Tablet, Type, Palette, Eye, Share2, Search, Square, Menu, Play, MoreHorizontal, Layers, ChevronRight, ChevronLeft, Maximize, Download, Presentation, Terminal, ScanEye, Sparkles, Zap} from 'lucide-react'
import {Drawer,useCompact,useCompactToolbar} from './mobile'
import {ComposerTools,ReferenceChips,themes,useComposerReferences} from './composer-tools'
import {SDKPanel} from './sdk-panel'
import {ProjectOverview,ProjectAssets} from './project-workspace'
import {activityPanel,BuildTerminal,fileActivity} from './follow-agent'
import {RunProgress} from './run-progress'
import {DeliveryMessage} from './agent-message'
import {ModePicker, Popup, submitOnEnter} from './composer'
import {ImportDialog} from './import-dialog'
import {useDataBridge} from './app-view'
import {api, inProgress, previewViewport, type Activity, type Home, type Project, type Version, type RecordItem, type Selection} from './api'

export function Editor({projectId,home,initialProject,initialError}: {projectId:string; home?:Home; initialProject?:Project; initialError?:string}) {
  const refs=useComposerReferences()
  const compact = useCompact()
  const compactToolbar = useCompactToolbar()
  const [drawer,setDrawer] = useState(false)
  const route = '/projects/' + projectId
  const [project, setProject] = useState<Project|undefined>(initialProject)
  const [activities, setActivities] = useState<Record<string, Activity[]>>({})
  const cursors = useRef(new Map<string,number>())
  const completed = useRef(new Set<string>())
  const [inspected,setInspected] = useState<string[]>([])
  const [connections,setConnections] = useState<Record<string,string>>({})
  const sequence = useRef(0)
  const [choice, setChoice] = useState<string>()
  const [requestedPanel, setPanel] = useState(location.hash === '#code' ? '代码' : location.hash==='#sdk'?'应用配置':'预览')
  const [chatHidden,setChatHidden] = useState(false)
  const [following,setFollowing] = useState(true)
  const [pinned,setPinned] = useState<{event?:Activity;runId:string}>()
  const [traceRun,setTraceRun] = useState<string>()
  const [fileQuery,setFileQuery] = useState('')
  const [sharing,setSharing] = useState(false)
  const [renaming,setRenaming] = useState(false)
  const [shareNote,setShareNote] = useState('')
  const [mobileSide, setMobileSide] = useState(location.hash==='#sdk'?'产物':'对话')
  const [device, setDevice] = useState('桌面')
  const [selecting, setSelecting] = useState<''|'element'|'text'>('')
  const [textEdit,setTextEdit] = useState<{target:Selection;value:string}>()
  const [themesOpen,setThemesOpen] = useState(false)
  const [themeQuery,setThemeQuery] = useState('')
  const [selection, setSelection] = useState<Selection>()
  const [nav, setNav] = useState('#/')
  const [frameKey, setFrameKey] = useState(0)
  const [deckFull,setDeckFull]=useState(false)
  const deckPanel=useRef<HTMLElement>(null)
  const [frameError, setFrameError] = useState('')
  const [prompt, setPrompt] = useState('')
  const [queueOpen,setQueueOpen] = useState(false)
  const [queueEdit,setQueueEdit] = useState<{id:string;text:string}>()
  const [mode, setMode] = useState('build')
  const [error, setError] = useState(initialError ?? '')
  const [pending, setPending] = useState(false)
  const [planEdit, setPlanEdit] = useState<{id: string; text: string}>()
  const [files, setFiles] = useState<string[]>([])
  const [file, setFile] = useState('src/main.jsx')
  const [code, setCode] = useState<{text: string; diff: string}>()
  const [diff, setDiff] = useState(false)
  const [records, setRecords] = useState<RecordItem[]>([])
  const [publishOpen, setPublishOpen] = useState(false)
  const conversation = useRef<HTMLDivElement>(null)
  const atBottom = useRef(true)
  const frame = useRef<HTMLIFrameElement>(null)
  const reload = useCallback(async () => {
    const number = ++sequence.current
    const result = await api<Project>(route)
    if (number === sequence.current) setProject(result)
    return result
  }, [route])
  const previousBuilds = useRef<Set<string>|null>(null)
  useEffect(()=>{
    if (!project) return
    const succeeded=project.runs.filter(run=>run.kind==='build' && run.state==='succeeded')
    const previous=previousBuilds.current
    previousBuilds.current=new Set(succeeded.map(run=>run.id))
    const sound=home?.account?.completion_sound
    if (previous && succeeded.some(run=>!previous.has(run.id)) && (sound==='all' || (sound==='first' && !previous.size))) {
      void new Audio('/build-complete.wav').play().catch(()=>{})
    }
  },[project,home?.account?.completion_sound])
  const recent = project?.runs.find(r => r.state === 'running') ?? project?.runs[0]
  const watched = project?.runs.filter(run =>
    inspected.includes(run.id) || inProgress(run) || run.id === recent?.id || (recent?.race && run.race === recent.race)).map(run => run.id).join(',') ?? ''
  useEffect(() => {
    if (!watched) return
    let disposed = false
    const sources = watched.split(',').filter(id=>!completed.current.has(id)).map(id => {
      const stream = new EventSource('/api' + route + '/runs/' + id + '/events?after='+(cursors.current.get(id) ?? 0))
      stream.onopen = () => {if (!disposed) setConnections(prev=>({...prev,[id]:''}))}
      stream.onerror = () => {if (!disposed) setConnections(prev=>({...prev,[id]:stream.readyState === EventSource.CLOSED ? '事件连接已关闭，刷新可重新连接。' : '连接中断，正在从上次进度恢复…'}))}
      stream.onmessage = event => {
        const entry = JSON.parse(event.data) as Activity
        if (disposed || entry.id <= (cursors.current.get(id) ?? 0)) return
        cursors.current.set(id,entry.id)
        if (entry.kind === 'queue_updated' || entry.kind === 'running') void reload().catch(e=>setError(e.message))
        setActivities(prev => {
          const entries = prev[id] ?? []
          return {...prev, [id]: [...entries, entry]}
        })
      }
      stream.addEventListener('complete', () => {stream.close(); if (!disposed) {completed.current.add(id);void reload().catch(e => setError(e.message))}})
      return stream
    })
    return () => {disposed=true;sources.forEach(stream => stream.close())}
  }, [route, watched, reload])
  const running = !!project?.runs.some(inProgress)
  const events = activities[recent?.id ?? ''] ?? []
  const lastTool=events.filter(e=>!!activityPanel(e)).at(-1)
  const auto=following && running && recent && inProgress(recent)
  const panel=auto && lastTool ? activityPanel(lastTool) : requestedPanel
  const selectedEvent=auto ? lastTool : pinned?.event
  const liveFile=selectedEvent && panel==='代码' ? fileActivity(selectedEvent) : null
  const choosePanel = (name:string) => {
    setPinned(undefined);setTraceRun(undefined)
    if (running) setFollowing(false)
    setPanel(name)
    setMobileSide('产物')
  }
  useEffect(() => {
    if (conversation.current && atBottom.current) conversation.current.scrollTop = conversation.current.scrollHeight
  },[events.length, project?.messages.length, running])
  const [uploadBase,setUploadBase] = useState<Version>()
  const version = project?.versions.find(item => item.id === (choice ?? project.draft))
  useDataBridge(frame,'preview',version?.id ?? '',version?.ticket)
  const slidePages=version?.presentation ? version.routes : []
  const deckTitle=version?.presentationTitle || project?.title
  const slideIndex=Math.max(0,slidePages.findIndex(p=>p.path===nav))
  const flipSlide=(index:number)=>{
    const target=slidePages[index]
    if(target){setNav(target.path);sendFrame({type:'atoms:navigate',path:target.path})}
  }
  useEffect(()=>{
    const full=()=>setDeckFull(Boolean(document.fullscreenElement))
    const escape=(e:KeyboardEvent)=>{if(e.key==='Escape')setDeckFull(false)}
    document.addEventListener('fullscreenchange',full);window.addEventListener('keydown',escape)
    return ()=>{document.removeEventListener('fullscreenchange',full);window.removeEventListener('keydown',escape)}
  },[])
  const versionRoute = version ? route + '/versions/' + version.id : ''
  useEffect(() => {
    if (panel !== '代码' || !versionRoute) return
    let current = true
    void api<string[]>(versionRoute + '/files').then(result => {
      if (!current) return
      setFiles(result)
      if (!result.includes(file)) setFile(result.includes('index.html') ? 'index.html' : result[0])
    }).catch(e => setError(e.message))
    return () => {current = false}
  }, [panel, versionRoute, file])
  useEffect(() => {
    if (panel !== '代码' || !versionRoute || !file) return
    let current = true
    setCode(undefined)
    void api<{text: string; diff: string}>(versionRoute + '/file?path=' + encodeURIComponent(file))
      .then(result => {if (current) setCode(result)}).catch(() => {if (current) setCode({text:'无法读取此文件',diff:''})})
    return () => {current = false}
  }, [panel, versionRoute, file])
  const refreshRecords = useCallback(() => {
    void api<RecordItem[]>(route + '/records').then(setRecords).catch(e => setError(e.message))
  }, [route])
  useEffect(() => {if (panel === '数据') refreshRecords()}, [panel, refreshRecords])
  useEffect(() => {
    function receive(event: MessageEvent) {
      if (!frame.current || event.source !== frame.current.contentWindow || event.origin !== 'null') return
      const data = event.data
      if (data?.type === 'atoms:route' && typeof data.path === 'string') setNav(data.path)
      if (data?.type === 'atoms:error' && typeof data.text === 'string') setFrameError(data.text)
      if (data?.type === 'atoms:element' && typeof data.selector === 'string' && typeof data.text === 'string') {
        if (!selecting || project?.role === 'viewer' || project?.archived) return
        const target = {selector:data.selector.slice(0,320),path:String(data.path).slice(0,120),tag:String(data.tag).slice(0,32),text:data.text.slice(0,160)}
        setSelecting('')
        if (selecting === 'text') setTextEdit({target,value:target.text})
        else {
          setSelection(target)
          setMobileSide('对话')
          document.getElementById('iteration')?.focus()
        }
      }
    }
    addEventListener('message', receive)
    return () => removeEventListener('message', receive)
  }, [selecting,project?.role,project?.archived])
  const sendFrame = (data: object) => frame.current?.contentWindow?.postMessage(data, '*')
  const mutate = async<T,>(path: string, data: object, done?: (result: T) => void) => {
    setPending(true)
    setError('')
    try {
      const result = await api<T>(route + path, ['/runs','/race'].includes(path) || /\/(approve|retry)$/.test(path) ? {...data,viewport:previewViewport(frame.current)} : data)
      await reload()
      done?.(result)
    } catch (error) {setError((error as Error).message)}
    finally {setPending(false)}
  }
  if (!project) return <main className="loading"><a href="/">返回首页</a><h1>{error || '正在打开项目…'}</h1></main>
  const canEdit = project.role !== 'viewer' && !project.archived
  const canPublish = project.role === 'owner' && !project.archived && !!project.versions.find(item => item.id === project.draft)?.previewUrl
  const plan = project.plans[0]?.approved ? undefined : project.plans[0]
  const activeRuns = project.runs.filter(inProgress)
  const queued = activeRuns.filter(run=>run.after_run && run.state === 'queued')
  const draftIndex = project.versions.length - project.versions.findIndex(v => v.id === project.draft)
  const queueAfter = !queued.length && activeRuns.length === 1 && recent?.kind === 'build' && !recent.race && mode !== 'race' ? recent.id : undefined
  const question=project.questions?.find(q=>project.runs.some(r=>r.id===q.run && r.state==='needs_input'))
  const answerQuestion=(text:string)=>{
    if(!question || !text.trim() || pending)return
    void mutate('/runs/'+question.run+'/answer',{answer:text.trim(),viewport:previewViewport(frame.current)},()=>setPrompt(current=>current===text?'':current))
  }
  const submit = () => {
    if(question){answerQuestion(prompt);return}
    const text=refs.compose(prompt)
    const request = selection ? `页面 ${selection.path}，元素 ${selection.selector}（${selection.text}）。请只针对该元素执行这项修改：${text}` : text
    if (request.length>8000) {refs.setError('需求与附件合计超过 8000 个字符，请缩短内容。');return}
    void mutate(mode === 'race' ? '/race' : '/runs', {prompt:request,mode,after:queueAfter}, () => {refs.clearSent();setPrompt(current => current === prompt ? '' : current); setSelection(current => current === selection ? undefined : current); setChoice(undefined)})
  }
  const inspectStep=(runId:string,activity:Activity)=>{
    const target=activityPanel(activity)
    if(!target)return
    setFollowing(false);setTraceRun(runId);setPanel(target);setMobileSide('产物')
    const detail=fileActivity(activity), saved=project.versions.find(v=>v.id===runId)
    if(detail && saved){setChoice(saved.id);setFile(detail.path);setPinned(undefined)}
    else setPinned({event:activity,runId})
  }
  function panelButton(Icon:typeof Eye,name:string) {
    return <button key={name} aria-label={name} title={name} aria-pressed={panel===name} className={panel===name?'selected':''} onClick={()=>choosePanel(name)}><Icon size={15}/><span>{name}</span></button>
  }
  const artifactTabs=<div className="tabs artifact-tabs" role="toolbar" aria-label="工作区工具">
    {panelButton(Eye,'预览')}{project.draft && panelButton(Layers,'概览')}{panelButton(Code2,'代码')}{panelButton(FolderOpen,'素材')}
    <Popup label="更多工作区工具" trigger={<><MoreHorizontal size={16}/><span>更多</span></>}>
      {!project.deck_style&&panelButton(SlidersHorizontal,'应用配置')}{panelButton(Terminal,'终端')}{panelButton(History,'历史')}{project.role==='owner' && panelButton(Database,'数据')}
    </Popup>{['终端','历史','数据','应用配置'].includes(panel) && <span className="current-tool">{panel}</span>}
  </div>
  const sendable = question ? !pending && !!prompt.trim() : (!running || !!queueAfter) && !pending && !refs.reading && !!(prompt.trim() || refs.files.length)
  const deliveries = new Set(project.messages.filter(m => m.role !== 'user').map(m => m.text.trim()))
  const conversationItems = [
    ...project.messages.filter(m=>m.role !== 'plan' && !queued.some(run=>run.input_message === m.id)).map(value=>({type:'message' as const,value,time:value.created,order:value.role === 'user' ? 0 : 2})),
    ...project.runs.filter(run=>!queued.includes(run)).map(value=>{
      const request = project.messages.find(m=>m.role === 'user' && m.text === value.prompt && Math.abs(m.created-value.created)<100)
      return {type:'run' as const,value,time:request?.created ?? value.created,order:1}
    })
  ].sort((a,b)=>a.time-b.time || a.order-b.order)
  const designActions = canEdit && panel === '预览' && version?.previewUrl && version.id === project.draft && !running && <>
              {([[MousePointer2,'element','选择元素'],[Type,'text','修改文本']] as const).map(([Icon,key,label]) =>
                <button key={key} aria-label={label} title={label} aria-pressed={selecting === key} onClick={() => {
                  const next = selecting === key ? '' : key
                  setSelecting(next);sendFrame({type:'atoms:select',enabled:!!next,mode:next})
                }}><Icon size={16}/>{compact && label}</button>)}
              <button aria-label="主题" title="主题" onClick={() => {setThemesOpen(true);setSelecting('');sendFrame({type:'atoms:select',enabled:false})}}><Palette size={16}/>{compact && '主题'}</button>
  </>
  const shareUrl = project.publicUrl ?? location.href.split('#')[0]
  const previewTools = version?.previewUrl && panel === '预览' && <div className="preview-toolbar">
            <Popup label="预览设备" trigger={<>{device === '手机' ? <Smartphone size={15}/> : device === '平板' ? <Tablet size={15}/> : <Monitor size={15}/>}</>}>
              {['桌面','平板','手机'].map(name => <button key={name} onClick={() => setDevice(name)} aria-pressed={name === device}>{name}预览</button>)}
            </Popup>
            <span className="divider"/>
            <select aria-label="预览页面" value={nav} onChange={e => {setNav(e.target.value);sendFrame({type:'atoms:navigate',path:e.target.value})}}>
              {(version.routes.some(item => item.path === '#/') ? version.routes : [{label:'首页',path:'#/'},...version.routes]).map(item => <option key={item.path} value={item.path}>{item.label}</option>)}
              {nav !== '#/' && !version.routes.some(item => item.path === nav) && <option value={nav}>{nav}</option>}
            </select>
            <span className="heading-spacer"/>
            <button className="icon-button" aria-label="刷新预览" title="刷新预览" onClick={() => {setFrameError('');setFrameKey(frameKey + 1)}}><RefreshCw size={15}/></button>
            <a className="icon-button" aria-label="独立打开预览" title="独立打开预览" href={version.previewUrl} target="_blank" rel="noreferrer"><ArrowUpRight size={17}/></a>
          </div>
  return <div className={'editor-shell mobile-view-'+(mobileSide === '产物' ? 'artifact' : 'chat') + (chatHidden ? ' chat-hidden' : '')}>
    {compact && drawer && <Drawer onClose={()=>setDrawer(false)}><strong>项目工作区</strong><nav><a href="/">回到首页</a><a href="/my-projects">所有项目</a><a href="/resources">资源</a><a href="/settings">设置</a></nav></Drawer>}
    {uploadBase && <ImportDialog target={{id:project.id, draft:project.draft, base:uploadBase.id,
      label:'V'+(project.versions.length-project.versions.findIndex(item=>item.id===uploadBase.id))}} onClose={()=>setUploadBase(undefined)}/>}
    <header className="editor-head">
      <div className="editor-title">{compact ? <button className="icon-button" aria-label="打开菜单" onClick={()=>setDrawer(true)}><Menu size={18}/></button> : <a className="icon-button" title="回到首页" href="/"><ArrowLeft size={16}/></a>}
        <Popup label="项目菜单" trigger={<><strong>{project.title}</strong><ChevronDown size={12}/></>}>
          {canEdit && <button onClick={() => setRenaming(true)}>重命名</button>}
          {canEdit && version && <button disabled={pending} onClick={() => void mutate<{id:string}>('/versions/'+version.id+'/clone',{},result => location.assign('/projects/'+result.id))}>克隆当前版本</button>}
          <a href="/my-projects"><FolderOpen size={15}/>所有项目</a>
          {!project.deck_style&&<button onClick={()=>choosePanel('应用配置')}><SlidersHorizontal size={15}/>应用配置</button>}
          <button onClick={() => choosePanel('历史')}><History size={15}/>版本历史</button>
          {version && <a href={'/api'+versionRoute+'/export'}>下载当前版本 ZIP</a>}
          {canEdit && version && !version.presentation && <button disabled={running || pending} onClick={()=>setUploadBase(version)}>回传为新草稿</button>}
          <a href="/settings#credits">{home?.account?.show_balance===0?'构建积分':project.credits.available+' 积分'}</a>
        </Popup>
        {project.draft && <span className="badge">V{draftIndex}</span>}
        <span className="heading-spacer"/>
        <button className="icon-button head-history" title="版本历史" aria-label="版本历史" onClick={() => choosePanel('历史')}><History size={15}/></button>
        <button className="icon-button chat-toggle" title={chatHidden ? '展开对话' : '收起对话'} aria-label={chatHidden ? '展开对话' : '收起对话'} onClick={() => setChatHidden(!chatHidden)}>{chatHidden ? <ChevronsRight size={16}/> : <ChevronsLeft size={16}/>}</button>
      </div>
      <div className="editor-tools">{artifactTabs}
        {choice && <button className="quiet" onClick={() => setChoice(undefined)}>返回当前版</button>}
        {running && <button className="quiet follow" aria-pressed={following} aria-label={following?'正在跟随智能体':'跟随智能体'} title={following?'点击退出跟随':'跟随智能体'} onClick={() => {
          if(following){setPanel(panel);setPinned({event:lastTool,runId:recent!.id});setTraceRun(recent!.id)}
          else{setPinned(undefined);setTraceRun(undefined);setPanel('预览')}
          setFollowing(!following)
        }}><ScanEye size={15}/><span>{following ? '正在跟随智能体' : '跟随智能体'}</span></button>}
        {compactToolbar && !chatHidden && previewTools ? <Popup label="预览工具" trigger={<MoreHorizontal size={16}/>}>{previewTools}</Popup> : previewTools}

      </div>
      <div className="editor-actions">{compact && <button className="icon-button open-workspace" aria-label="打开工作区" onClick={()=>{setMobileSide('产物');setPanel('预览');setFollowing(false)}}><Play size={17}/></button>}
        <button className="quiet share" disabled={running || !version} onClick={() => {setSharing(true);setShareNote('')}}><Share2 size={14}/>分享</button>
        {canPublish && <button className="primary" disabled={running || !project.draft} onClick={() => setPublishOpen(true)}>{project.published ? '发布管理' : '发布'}</button>}
      </div>
    </header>
    <div className={'editor-grid mobile-' + (mobileSide === '产物' ? 'artifact' : 'chat')}>
      <section className="conversation">
        <div className="conversation-scroll" ref={conversation} onScroll={e => {
          const el = e.currentTarget
          atBottom.current = el.scrollHeight-el.scrollTop-el.clientHeight < 60
        }}>
          {project.messages[0] && <div className="chat-date"><time dateTime={new Date(project.messages[0].created).toISOString()}>{new Date(project.messages[0].created).toLocaleDateString('zh-CN',{year:'numeric',month:'long',day:'numeric'})}</time></div>}
          {project.messages.length === 0 && <p className="muted">描述你想如何修改这个应用。</p>}
          {conversationItems.map(item => {
            if (item.type === 'message') {
              const message = item.value
              return <div key={'message-'+message.id} className={'message '+message.role}>{message.role === 'user' ? <p>{message.text}</p> : <><small className="agent-byline"><Sparkles size={13}/>Forma</small><DeliveryMessage text={message.text}/></>}</div>
            }
            const run = item.value
            const asked=project.questions?.find(q=>q.run===run.id)
            if(asked && run.state!=='cancelled')return <section key={run.id} className="agent-question" aria-label="智能体提问">
              <small><Sparkles size={14}/>Forma · {asked.answer?'已回答':'需要你确认'}</small>
              <p>{asked.question}</p>
              {asked.answer ? <strong>{asked.answer}</strong> : <><div className="question-options">{asked.options.map(option=>
                <button key={option} disabled={!canEdit || pending} onClick={()=>answerQuestion(option)}>{option}<ArrowUpRight size={14}/></button>)}</div>
                {canEdit && <button className="question-cancel" disabled={pending} onClick={()=>void mutate('/runs/'+run.id+'/cancel',{})}>取消本次任务</button>}</>}
            </section>
            return <RunProgress key={run.id} run={run} events={activities[run.id] ?? []} deliveries={deliveries} onStep={event=>inspectStep(run.id,event)} connection={connections[run.id]} onInspect={() => setInspected(prev=>prev.includes(run.id) ? prev : [...prev,run.id])} actions={<>
            {inProgress(run) && activeRuns.length > 1 ? <button className="quiet" disabled={!canEdit} onClick={() => void mutate('/runs/' + run.id + '/cancel', {})}><Square size={13}/>取消</button>
              : ['failed','cancelled'].includes(run.state) && <button className="quiet" disabled={!canEdit || running || pending} onClick={() => void mutate('/runs/' + run.id + '/retry', {})}><RefreshCw size={14}/>重试</button>}
            {run.race && run.result && <div className="candidate-actions">
              <button className="quiet" onClick={() => {setChoice(run.result!);setPanel('预览');setMobileSide('产物')}}>查看候选</button>
              {project.versions.find(item => item.id === run.result)?.parent === project.draft &&
                <button className="primary" disabled={!canEdit || pending} onClick={() => void mutate('/race/select',{version:run.result}, () => setChoice(undefined))}>选用候选 {run.lane}</button>}
            </div>}
            </>}/>
          })}
          {!!slidePages.length && version && <div className="deck-delivery"><button aria-label={'点击查看：'+deckTitle+'.pptx'} onClick={()=>choosePanel('预览')}><Presentation size={25}/><span><strong>{deckTitle}.pptx</strong><small>点击查看 · {slidePages.length} 页</small></span></button>
            <a aria-label={'下载 '+deckTitle+'.pptx'} href={'/api'+versionRoute+'/presentation'} download><Download size={17}/></a></div>}
          {plan && <div className="plan-card"><strong>构建方案</strong>
            <textarea aria-label="修订计划" readOnly={!canEdit} value={planEdit?.id === plan.id ? planEdit.text : plan.text}
              onChange={e => setPlanEdit({id:plan.id,text:e.target.value})}/>
            <button className="quiet" disabled={!canEdit || pending || planEdit?.id !== plan.id}
              onClick={() => void mutate('/plans/' + plan.id + '/revise',{text:planEdit?.text}, () => setPlanEdit(undefined))}>保存计划</button>
            <button className="primary" disabled={!canEdit || running || pending} onClick={() => void mutate('/plans/' + plan.id + '/approve', {
              text: planEdit?.id === plan.id ? planEdit.text : plan.text
            })}>批准并构建</button></div>}
          {!running && version && <button className="result-version" onClick={() => choosePanel('预览')}><Layers size={17}/><span><strong>版本 {project.versions.length-project.versions.indexOf(version)}</strong><small>{version.label}</small></span><ChevronRight size={15}/></button>}
        </div>
        {queued.map(run=>{
          const path = '/runs/'+run.id
          return <section key={run.id} className="pending-message" aria-label="待处理消息">
            <div><button aria-expanded={queueOpen} onClick={()=>setQueueOpen(!queueOpen)}>队列（{queued.length}）<ChevronDown size={14}/></button>
              {canEdit && <><button disabled={pending} onClick={()=>void mutate(path+'/queue',{paused:!run.paused})}>{run.paused ? '恢复处理' : '暂停处理'}</button>
              <button disabled={pending} onClick={()=>void mutate(path+'/cancel',{})}>移除</button></>}</div>
            {queueOpen && (queueEdit?.id === run.id ? <form onSubmit={e=>{e.preventDefault();void mutate(path+'/queue',{prompt:queueEdit.text},()=>setQueueEdit(undefined))}}>
              <textarea aria-label="待处理的需求" value={queueEdit.text} maxLength={7600} onChange={e=>setQueueEdit({id:run.id,text:e.target.value})}/>
              <button disabled={!canEdit || pending || !queueEdit.text.trim()}>保存修改</button>
              <button type="button" onClick={()=>setQueueEdit(undefined)}>取消编辑</button></form> :
              <p>{run.prompt} {canEdit && <button onClick={()=>setQueueEdit({id:run.id,text:run.prompt})}>编辑</button>}</p>)}
          </section>
        })}
        {canEdit && <form className="composer iteration" onSubmit={e => {e.preventDefault();if (sendable) submit()}}>
          {selection && <button type="button" className="element-chip" onClick={() => setSelection(undefined)}>{selection.selector} · {selection.text || selection.tag} ×</button>}
          <ReferenceChips refs={refs}/>
          <textarea id="iteration" onKeyDown={e => submitOnEnter(e,sendable)} aria-label={question?'回答问题':'修改需求'} maxLength={question?800:7600} value={prompt} onChange={e => setPrompt(e.target.value)} placeholder={question?'选择上方答案，或在这里补充你的想法':queueAfter ? '按 Return 将消息加入队列' : '让智能体团队实现你的想法'}/>
          <div className="compose-actions">{!question && <><ComposerTools refs={refs} race={project.canRace && !running} raceSelected={mode === 'race'} onRace={()=>setMode(mode==='race' ? 'build' : 'race')}/><ModePicker mode={mode} onChange={setMode} race={project.canRace}/></>}<span className="heading-spacer"/>
            {!question && activeRuns.length === 1 && !prompt.trim() && !refs.files.length ? <button type="button" className="stop-run" aria-label="停止任务" title="停止任务" disabled={pending} onClick={()=>void mutate('/runs/'+activeRuns[0].id+'/cancel',{})}><Square size={12} fill="currentColor"/></button> :
            <button className="send" aria-label={question?'提交回答':queueAfter ? '加入队列' : '发送修改'} disabled={!sendable}><ArrowUp size={18}/></button>}</div>
        </form>}
        {error && <p role="alert" className="error editor-error">{error}{error.includes('积分') && <a className="quiet" href="/settings#credits">查看套餐</a>}<button className="quiet" onClick={() => setError('')}>关闭</button></p>}
      </section>
      <section ref={deckPanel} className={'artifact-panel'+(deckFull?' deck-full':'')}>
        {panel === '预览' && version && !version.previewUrl && <div className="preview-empty">
          <h2>源码已导入，等待修复构建</h2>
          <p>可以查看原始代码，或让智能体检查入口和依赖。</p>
          <button className="quiet" onClick={() => choosePanel('代码')}>查看源码</button>
          {canEdit && !running && version.id === project.draft && <button className="primary" onClick={() => {
            setPrompt(current => current || '检查并修复项目的构建问题，保留现有界面、功能和资源，完成后验证预览。')
            setMobileSide('对话')
            setChatHidden(false)
            requestAnimationFrame(() => document.getElementById('iteration')?.focus())
          }}>让智能体修复</button>}
        </div>}
        {panel === '预览' && (!version || version.previewUrl) && (version ? <>
          <div className={'frame-surface ' + (device === '手机' ? 'phone' : device === '平板' ? 'tablet' : '')}><PreviewFrame key={version.id + ':' + frameKey} version={version} route={nav} frame={frame}
              onLoad={() => {if(version.presentation)sendFrame({type:'atoms:deck-controls'});if(selecting)sendFrame({type:'atoms:select',enabled:true,mode:selecting})}}/>
            {!compact && designActions && <div className="design-tools" role="toolbar" aria-label="设计工具">{designActions}
              {selecting && <span>{selecting === 'text' ? '点击要修改的文本' : '点击要修改的元素'}</span>}
            </div>}
          </div>
          {!!slidePages.length && <div className="deck-controls" role="toolbar" aria-label="幻灯片播放">
            <button aria-label="上一张幻灯片" disabled={!slideIndex} onClick={()=>flipSlide(slideIndex-1)}><ChevronLeft size={18}/></button>
            <span aria-live="polite">{slideIndex+1} / {slidePages.length}</span>
            <button aria-label="下一张幻灯片" disabled={slideIndex===slidePages.length-1} onClick={()=>flipSlide(slideIndex+1)}><ChevronRight size={18}/></button>
            <button aria-label={deckFull?'退出全屏':'全屏模式预览'} onClick={()=>{
              if(deckFull){setDeckFull(false);if(document.fullscreenElement)void document.exitFullscreen()}
              else {setDeckFull(true);void deckPanel.current?.requestFullscreen?.().catch(()=>{})}
            }}><Maximize size={16}/></button></div>}
          {frameError && <p className="error">预览错误 · {frameError}</p>}
        </> : <div className={'preview-empty' + (running ? ' building' : '')}><div className="hero-mark"><Zap size={21}/></div><h2>{running ? '正在准备预览' : '预览区'}</h2><p>{running?'预览准备好后会在这里显示。':'第一个可运行版本会出现在这里。'}</p></div>)}
        {panel==='终端' && <BuildTerminal events={activities[traceRun ?? recent?.id ?? ''] ?? []} active={running}/>}
        {panel === '代码' && <div className="code-panel">{liveFile ? <><div className="file-list"><strong>{liveFile.hint}</strong><span>{liveFile.path}</span></div><div className="source-code"><pre>{liveFile.code||liveFile.hint}</pre></div></> : version ?
          <><div className="file-list"><strong>文件</strong><label className="search-field"><Search size={14}/><input aria-label="搜索文件" placeholder="搜索文件" value={fileQuery} onChange={e => setFileQuery(e.target.value)}/></label>{files.filter(name => name.toLowerCase().includes(fileQuery.toLowerCase())).map(name => <button key={name} className={file === name ? 'active' : ''} onClick={() => setFile(name)}>{name}</button>)}</div>
            <div className="source-code"><div className="preview-toolbar"><strong>{file}</strong><span className="heading-spacer"/><button className="quiet" aria-pressed={diff} onClick={() => setDiff(!diff)}><GitCompareArrows size={15}/>{diff ? '查看源码' : '查看差异'}</button></div>
              <pre>{diff ? code?.diff || '无文件差异' : code?.text || '正在读取…'}</pre></div></> : <div className="empty">构建成功后查看源码。</div>}</div>}
        {panel==='应用配置'&&<div className="work-overview"><SDKPanel project={project}/></div>}
        {panel==='概览' && <ProjectOverview project={project} onEdit={canEdit?()=>setRenaming(true):undefined} onPublish={canPublish?()=>setPublishOpen(true):undefined}/>}
        {panel==='素材' && <ProjectAssets route={route} project={project} version={version} canEdit={canEdit}/>}
        {panel === '历史' && <div className="list-panel"><h2>版本历史</h2>{project.versions.map((item,index) => <article key={item.id} className="version-item">
          <div><strong>V{project.versions.length-index} · {item.label}</strong><small>{item.id === project.draft ? '当前草稿' : item.id === project.published ? '线上版本' : item.race ? '赛马候选' : item.id.slice(0,8)}</small></div>
          <div className="version-actions"><button className="quiet" onClick={() => {setChoice(item.id);setPanel(item.previewUrl ? '预览' : '代码')}}>{item.previewUrl ? '预览' : '查看源码'}</button>
            <button className="quiet" disabled={!canEdit || running || pending || item.id === project.draft} onClick={() => void mutate('/versions/' + item.id + '/restore',{}, () => setChoice(undefined))}>恢复</button>
            <button className="quiet" disabled={!canEdit || pending} onClick={() => void mutate<{id:string}>('/versions/' + item.id + '/clone',{}, result => location.assign('/projects/' + result.id))}>克隆</button>
            <a className="quiet" href={'/api' + route + '/versions/' + item.id + '/export'}>ZIP</a>
            {canEdit && !item.presentation && <button className="quiet" disabled={running || pending} onClick={()=>setUploadBase(item)}>回传</button>}</div>
        </article>)}</div>}
        {panel === '数据' && <div className="list-panel"><div className="section-line"><h2>应用记录</h2><button className="quiet" onClick={refreshRecords}><RefreshCw size={14}/>刷新</button></div>
          {!records.length ? <div className="empty">报名等表单提交的记录会显示在这里。访客的私有记录仅本人可见。</div> :
            <table><thead><tr><th>环境</th><th>集合</th><th>内容</th></tr></thead><tbody>{records.map(record => <tr key={record.id}><td>{record.environment === 'live' ? '线上' : '预览'}</td><td>{record.collection}</td><td>{Object.entries(record.value).map(([key,value]) => key + ' = ' + value).join(' · ')}</td></tr>)}</tbody></table>}</div>}
      </section>
    </div>
    {compact && mobileSide === '产物' && <nav className="mobile-workbar" aria-label="工作区操作">
      <button className="quiet" onClick={()=>setMobileSide('对话')}><ArrowLeft size={15}/>返回对话</button>
      <span className="heading-spacer"/>
      <Popup label="工作区视图" align="end" trigger={<MoreHorizontal size={17}/>}>
        {['预览','代码','历史',...(!project.deck_style?['应用配置']:[]),...(project.role==='owner'?['数据']:[])].map(name=><button key={name} onClick={()=>choosePanel(name)}>{name}</button>)}
        {designActions}
        {canPublish && <button disabled={running || !project.draft} onClick={()=>setPublishOpen(true)}>发布</button>}
      </Popup>
      <button className="icon-button" aria-label="刷新工作区预览" disabled={!version} onClick={()=>{choosePanel('预览');setFrameKey(k=>k+1)}}><RefreshCw size={16}/></button>
      {version?.previewUrl && <a className="icon-button" aria-label="独立打开预览" title="独立打开预览" href={version.previewUrl} target="_blank" rel="noreferrer"><ArrowUpRight size={17}/></a>}
      <button className="icon-button" aria-label="分享项目" title="分享项目" disabled={running || !version} onClick={()=>{setSharing(true);setShareNote('')}}><Share2 size={16}/></button>
    </nav>}
    {renaming && <div className="dialog-backdrop"><form className="dialog" role="dialog" aria-modal="true" aria-label="重命名项目" onSubmit={event => {
      event.preventDefault()
      void mutate('/rename',{title:new FormData(event.currentTarget).get('title')},() => setRenaming(false))
    }}><h2>重命名项目</h2><label>项目名称<input autoFocus required maxLength={80} name="title" defaultValue={project.title}/></label>
      <div className="dialog-actions"><button className="quiet" type="button" onClick={() => setRenaming(false)}>取消</button><button className="primary" disabled={pending}>保存</button></div>
      {error && <p role="alert" className="error">{error}</p>}</form></div>}
    {textEdit && <div className="dialog-backdrop"><form className="dialog" role="dialog" aria-modal="true" aria-label="修改文本" onSubmit={e => {
      e.preventDefault()
      if (!textEdit.value.trim() || textEdit.value === textEdit.target.text) return
      const message = '在页面 '+textEdit.target.path+' 中，将 '+textEdit.target.selector+' 的文字从「'+textEdit.target.text+'」改为「'+textEdit.value+'」，保留其余内容。'
      void mutate('/runs',{mode:'build',prompt:message}, () => {setTextEdit(undefined);setSelection(undefined);setPanel('预览');setFollowing(true)})
    }}><h2>修改文本</h2><label>新文本<textarea autoFocus required maxLength={1500} value={textEdit.value} onChange={e => setTextEdit({...textEdit,value:e.target.value})}/></label>
      <div className="dialog-actions"><button type="button" className="quiet" onClick={() => setTextEdit(undefined)}>取消</button>
      <button className="primary" disabled={pending || !textEdit.value.trim() || textEdit.value === textEdit.target.text}>生成新版本 · {project.credits.costs.build} 积分</button></div>{error && <p className="error" role="alert">{error}</p>}</form></div>}
    {themesOpen && <div className="dialog-backdrop"><section className="dialog" role="dialog" aria-modal="true" aria-label="主题"><h2>主题</h2>
      <input aria-label="搜索主题" placeholder="搜索主题" value={themeQuery} onChange={e => setThemeQuery(e.target.value)}/>
      <div className="theme-library">{themes.filter(item => item.name.includes(themeQuery.trim())).map(item => <button key={item.name} onClick={() => {
        setSelection(undefined);setPrompt('将应用主题改为「'+item.name+'」。背景色 '+item.bg+'，文字色 '+item.ink+'，强调色 '+item.accent+'。保留布局和现有功能。')
        setMode('build');setThemesOpen(false);setMobileSide('对话');setChatHidden(false)
      }}><span style={{background:item.bg,color:item.ink}}>Aa <i style={{background:item.accent}}/></span>{item.name}</button>)}</div>
      <div className="dialog-actions"><button className="quiet" onClick={() => setThemesOpen(false)}>关闭</button></div></section></div>}
    {sharing && <div className="dialog-backdrop"><section className="dialog" role="dialog" aria-modal="true" aria-label="分享项目"><h2>分享项目</h2>
      <p>{project.publicUrl ? '任何获得此链接的人都可以打开线上应用。' : home?.workspace ? '工作区成员可用此链接打开项目。发布后可分享给访客。' : '项目链接可在当前访客浏览器打开。发布后可分享给其他人。'}</p>
      <input aria-label="分享链接" readOnly value={shareUrl} onFocus={e => e.target.select()}/>
      <div className="dialog-actions"><button className="quiet" onClick={() => setSharing(false)}>关闭</button><button className="primary" onClick={() => void navigator.clipboard.writeText(shareUrl).then(() => setShareNote('链接已复制')).catch(() => setShareNote('请选中链接后复制'))}>复制链接</button></div>{shareNote && <p role="status">{shareNote}</p>}
    </section></div>}
    {publishOpen && <div className="dialog-backdrop"><section className="dialog" role="dialog" aria-modal="true" aria-label="发布应用">
      <h2>发布应用</h2><p>{project.published === project.draft ? '当前草稿已上线。' : '将当前草稿发布到访客可访问的独立网址。'}</p>
      {project.publicUrl && <a className="published-url" href={project.publicUrl} target="_blank" rel="noreferrer">{project.publicUrl}</a>}
      <div className="dialog-actions"><button className="quiet" onClick={() => setPublishOpen(false)}>关闭</button>
        <button className="primary" disabled={pending || project.draft === project.published} onClick={() => void mutate('/publish',{})}>{project.published ? '更新线上版本' : '确认发布'}</button></div>
    </section></div>}
  </div>
}

function PreviewFrame({version,route,frame,onLoad}:{
  version:Version; route:string; frame:React.RefObject<HTMLIFrameElement|null>; onLoad:()=>void
}) {
  const [initialRoute] = useState(() => route !== '#/' && version.routes.some(item=>item.path === route) ? route : '')
  const params=new URLSearchParams()
  if(version.privateData)params.set('frame','1')
  if(version.presentation)params.set('controls','editor')
  return <iframe ref={frame} title="应用预览" src={version.previewUrl + (params.size?'?'+params:'') + initialRoute}
    sandbox="allow-scripts allow-forms" onLoad={onLoad}/>
}
