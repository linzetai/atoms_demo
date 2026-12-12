import {useEffect,useId,useLayoutEffect,useRef,useState} from 'react'
import {createPortal} from 'react-dom'
import {ArrowLeft, CalendarClock, Check, ChevronRight, FileText, FolderOpen, LayoutTemplate, Palette, Paperclip, Plug, Plus, Search, Trophy, Users, Video, X} from 'lucide-react'
import {api} from './api'
import {useCompact} from './mobile'

export const themes = [
  {name:'清透蓝',bg:'#f7f9ff',ink:'#17213c',accent:'#4267ff'},
  {name:'墨绿纸页',bg:'#f7f4e9',ink:'#182f27',accent:'#22705a'},
  {name:'午夜紫',bg:'#181822',ink:'#eeeeff',accent:'#b79bff'}
]

type Reference = {name:string;text:string}
export function useComposerReferences() {
  const [files,setFiles] = useState<Reference[]>([])
  const [theme,setTheme] = useState<typeof themes[number]>()
  const [error,setError] = useState('')
  const [reading,setReading] = useState(false)
  function addReferences(added:Reference[]) {
    const merged = [...files.filter(file=>!added.some(item=>item.name===file.name)),...added]
    if (merged.reduce((n,file)=>n+file.name.length+file.text.length,0)>7600) throw Error('附件内容过长，请保留本次需求相关的部分。')
    setFiles(current=>[...current.filter(file=>!added.some(item=>item.name===file.name)),...added])
  }
  async function attachGitHub() {
    if (reading) return
    setError('')
    setReading(true)
    try { addReferences([await api<Reference>('/connectors/github/reference',{})]) }
    catch(e) {setError((e as Error).message)}
    finally {setReading(false)}
  }
  async function attach(list:FileList|null) {
    if (!list?.length) return
    setReading(true)
    setError('')
    try {
      const items = Array.from(list)
      if (items.length>30 || items.reduce((n,file)=>n+file.size,0)>32000) throw Error('请选择较小的文本附件，每次最多 30 个文件、32 KB。')
      const added:Reference[] = []
      for (const file of items) {
        if (!/\.(txt|md|csv|json|ya?ml|html?|css|jsx?|tsx?|xml)$/i.test(file.name)) throw Error('当前支持文本、表格文本和代码附件。无法读取 '+file.name)
        const text = await file.text()
        if (text.includes('\0') || text.includes('\uFFFD')) throw Error('请将 '+file.name+' 保存为 UTF-8 文本。')
        added.push({name:file.webkitRelativePath || file.name,text})
      }
      addReferences(added)
    } catch(e) {setError((e as Error).message)}
    finally {setReading(false)}
  }
  function compose(prompt:string) {
    const parts=[prompt]
    if (theme) parts.push('使用「'+theme.name+'」主题，背景 '+theme.bg+'，文字 '+theme.ink+'，强调色 '+theme.accent+'。')
    for (const file of files) parts.push('参考文件 '+file.name+'\n'+file.text)
    return parts.filter(Boolean).join('\n\n')
  }
  function clearSent() {
    setFiles(current=>current.filter(item=>!files.includes(item)))
    setTheme(current=>current===theme ? undefined : current)
    setError('')
  }
  return {files,theme,setTheme,reading,error,setError,attach,attachGitHub,compose,clearSent,remove:(file:Reference)=>setFiles(current=>current.filter(item=>item!==file))}
}
type References=ReturnType<typeof useComposerReferences>
export function ReferenceChips({refs}:{refs:References}) {
  return <>{(refs.theme || refs.files.length>0) && <div className="composer-references">
    {refs.theme && <button type="button" aria-label={'移除主题 '+refs.theme.name} onClick={()=>refs.setTheme(undefined)}><Palette size={13}/>{refs.theme.name}<X size={12}/></button>}
    {refs.files.map(file=><button type="button" key={file.name} aria-label={'移除附件 '+file.name} onClick={()=>refs.remove(file)}><Paperclip size={13}/>{file.name}<X size={12}/></button>)}
  </div>}{refs.error && <p role="alert" className="composer-reference-error">{refs.error}</p>}</>
}

type MenuProps = {home?:boolean;refs:References;race?:boolean;raceSelected?:boolean;onRace?:()=>void}
export function ComposerTools({home=false,refs,race,raceSelected,onRace}:MenuProps) {
  const compact = useCompact()
  const trigger=useRef<HTMLButtonElement>(null), panel=useRef<HTMLDialogElement>(null)
  const fileInput=useRef<HTMLInputElement>(null), directory=useRef<HTMLInputElement>(null)
  const drag=useRef<number>(0)
  const id=useId()
  const [open,setOpen]=useState(false)
  const [child,setChild]=useState<''|'附件'|'主题'|'连接器'>('')
  const [side,setSide]=useState({left:0,top:0})
  const sub=useRef<HTMLDivElement>(null)
  function reveal(name:'附件'|'主题'|'连接器',element:HTMLElement) {
    const r=element.getBoundingClientRect()
    const left=r.right+188<=innerWidth ? r.right+6 : Math.max(4,r.left-188)
    setSide({left,top:Math.min(r.top,innerHeight-(name==='附件'?96:132))})
    setChild(name)
  }
  function branch(name:'附件'|'主题'|'连接器',Icon:typeof Plus) {
    if (compact && name==='附件') return row('附件',Paperclip,undefined,()=>pick(false))
    return <button type="button" aria-expanded={child===name} aria-haspopup="true" onPointerEnter={e=>{if(!compact && e.pointerType==='mouse')reveal(name,e.currentTarget)}}
      onClick={e=>reveal(name,e.currentTarget)}><Icon size={17}/><span>{name}</span><ChevronRight size={14}/></button>
  }
  function dismiss() {setOpen(false);setChild('');trigger.current?.focus({preventScroll:true})}
  useLayoutEffect(()=>{
    const box=panel.current
    if (!open || !box || !trigger.current) return
    if (compact) box.showModal()
    else box.show()
    const position=()=>{
      if (compact || !trigger.current) return
      const anchor=trigger.current.getBoundingClientRect()
      const h=box.offsetHeight
      const below=innerHeight-anchor.bottom-8, above=anchor.top-8
      box.style.left=Math.max(8,Math.min(anchor.left,innerWidth-box.offsetWidth-8))+'px'
      box.style.top=Math.max(8,Math.min(above>=h || above>below ? anchor.top-h-6 : anchor.bottom+6,innerHeight-h-8))+'px'
    }
    position()
    const observer=new ResizeObserver(position)
    observer.observe(box)
    window.addEventListener('resize',position)
    window.addEventListener('scroll',position,true)
    return ()=>{box.close();observer.disconnect();window.removeEventListener('resize',position);window.removeEventListener('scroll',position,true)}
  },[open,compact])
  useEffect(()=>{
    if(!open)return
    function outside(e:PointerEvent) {
      if(!compact && !panel.current?.contains(e.target as Node) && !sub.current?.contains(e.target as Node) && !trigger.current?.contains(e.target as Node)) {setOpen(false);setChild('')}
    }
    document.addEventListener('pointerdown',outside)
    return ()=>document.removeEventListener('pointerdown',outside)
  },[open,compact])
  const unavailable='当前 Demo 暂未开放'
  const toggle=<span className="tool-switch" aria-hidden="true"/>
  const row=(label:string,Icon:typeof Plus,tail?:React.ReactNode,action?:()=>void)=><button type="button" title={action ? undefined : unavailable} disabled={!action} onClick={action}><Icon size={17}/><span>{label}</span>{tail}</button>
  function pick(folder:boolean) {
    const input=folder ? directory.current : fileInput.current
    dismiss()
    input?.click()
  }
  const items=<>
    {row('团队模式',Users,toggle)}
    {home && <a href="/templates"><LayoutTemplate size={17}/><span>使用模板创建</span></a>}
    {row('定时任务',CalendarClock)}
    <hr/>
    <div className="tool-section">{branch('附件',Paperclip)}
    {branch('连接器',Plug)}</div>
    <hr/><div className="tool-section">
    {row('视频',Video,<>{compact && home && <small>新增</small>}<small>{home ? 'Seedance 2.0' : 'HappyWan'}</small></>)}
    {home && row('深度研究',Search,toggle)}
    {row('竞赛模式',Trophy,raceSelected ? <Check size={15}/> : undefined,race && onRace ? ()=>{onRace();dismiss()} : undefined)}</div>
    {home && <><hr/>{branch('主题',Palette)}</>}
  </>
  const children=child==='连接器' ? <>
    {row('引用 GitHub 仓库资料',Plug,undefined,refs.reading ? undefined : ()=>{dismiss();void refs.attachGitHub()})}
    <a href="/settings#connectors" target="_blank" rel="noreferrer"><Plug size={17}/><span>管理连接器</span></a>
  </> : child==='附件' ? <>{row('上传文件',FileText,undefined,()=>pick(false))}{row('上传文件夹',FolderOpen,undefined,()=>pick(true))}</> :
          themes.map(item=><button key={item.name} type="button" onClick={()=>{refs.setTheme(item);dismiss()}}><i className="theme-swatch" style={{background:item.bg,borderColor:item.accent}}/><span>{item.name}</span>{refs.theme===item && <Check size={14}/>}</button>)
  return <>
    <button type="button" className="composer-plus" title="更多" aria-label="更多" aria-haspopup="dialog" aria-controls={open?id:undefined} aria-expanded={open} ref={trigger} onClick={()=>open ? dismiss() : setOpen(true)}><Plus size={18}/></button>
    <input hidden type="file" ref={fileInput} multiple accept=".txt,.md,.csv,.json,.yaml,.yml,.html,.htm,.css,.js,.jsx,.ts,.tsx,.xml" onChange={e=>{void refs.attach(e.target.files);e.target.value=''}}/>
    <input hidden type="file" ref={el=>{directory.current=el;el?.setAttribute('webkitdirectory','')}} multiple onChange={e=>{void refs.attach(e.target.files);e.target.value=''}}/>
    {open && createPortal(<><dialog ref={panel} id={id} aria-label={child || '更多工具'} className={'composer-tool-panel'+(compact?' sheet':'')+(home?'':' editor-tool-panel')}
      onCancel={e=>{e.preventDefault();if(child)setChild('');else dismiss()}}
      onKeyDown={e=>{if(e.key==='Escape'){e.preventDefault();if(child)setChild('');else dismiss()}}}
      onClick={e=>{if(e.target===panel.current){const r=panel.current.getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)dismiss()}}}>
      {compact && <button className="sheet-handle" aria-label="关闭面板" onClick={dismiss}
        onTouchStart={e=>{drag.current=e.touches[0].clientY}} onTouchEnd={e=>{if(e.changedTouches[0].clientY-drag.current>40)dismiss()}}><i/></button>}
      <div className="composer-tool-list" onPointerOver={e=>{if(!compact && e.pointerType==='mouse' && (e.target as Element).closest('button,a')?.getAttribute('aria-haspopup')!=='true')setChild('')}}>
        {compact && child && <button type="button" className="tool-back" onClick={()=>setChild('')}><ArrowLeft size={16}/>{child}</button>}
        {compact && child ? children : items}
      </div>
    </dialog>{!compact && child && <div ref={sub} role="group" aria-label={child} className="composer-tool-panel composer-submenu" style={side}
      onKeyDown={e=>{if(e.key==='Escape'){e.preventDefault();panel.current?.querySelector<HTMLButtonElement>('[aria-expanded=true]')?.focus();setChild('')}}}>
      <div className="composer-tool-list">{children}</div></div>}</>,document.body)}
  </>
}
