import {useEffect,useRef,useState} from 'react'
import {FileText,Folder,Image,Presentation,Upload} from 'lucide-react'
import {SDKPanel} from './sdk-panel'
import {api,type Project,type Version} from './api'

export function ProjectOverview({project,onEdit,onPublish}:{project:Project;onEdit?:()=>void;onPublish?:()=>void}){
  return <section className="work-overview"><header><span className="work-icon">{project.deck_style?<Presentation/>:<Folder/>}</span><div><h2>{project.title}</h2><small>{project.deck_style?'幻灯片':'应用'}</small></div>{onEdit&&<button className="quiet" onClick={onEdit}>编辑应用信息</button>}</header>
    <section><h2>{project.publicUrl?'线上应用':'发布你的 app'}</h2><p>{project.publicUrl?'当前线上版本可通过下方链接访问。':'发布后会生成访问链接，你仍然可以在工作区继续编辑。'}</p>
      {project.publicUrl&&<p><a href={project.publicUrl} target="_blank" rel="noreferrer">打开线上应用 ↗</a></p>}
      {onPublish&&<button className="primary" onClick={onPublish} disabled={!project.draft}>{project.publicUrl?'发布管理':'发布应用'}</button>}</section>
    <dl><div><dt>线上应用版本</dt><dd>{project.published?'V'+(project.versions.length-project.versions.findIndex(v=>v.id===project.published)):'尚未发布'}</dd></div>
      <div><dt>当前草稿</dt><dd>{project.draft?'V'+(project.versions.length-project.versions.findIndex(v=>v.id===project.draft)):'生成中'}</dd></div></dl>
    {!project.deck_style&&<SDKPanel project={project}/>}
  </section>
}

type Asset={id:string;name:string;category:string;bytes:number;created:number}
export function ProjectAssets({route,project,version,canEdit}:{route:string;project:Project;version?:Version;canEdit:boolean}){
  const [items,setItems]=useState<Asset[]>([]),[category,setCategory]=useState('全部'),[view,setView]=useState('卡片'),[query,setQuery]=useState(''),[error,setError]=useState('')
  const [busy,setBusy]=useState(false),[creating,setCreating]=useState(false),[name,setName]=useState(''),[content,setContent]=useState('')
  const file=useRef<HTMLInputElement>(null)
  const base=route+'/assets'
  useEffect(()=>{let active=true;api<Asset[]>(base).then(list=>{if(active)setItems(list)}).catch(e=>{if(active)setError(e.message)});return()=>{active=false}},[base])
  async function save(f:File){
    setError('');setBusy(true)
    try{
      if(f.size>2*1024*1024)throw Error('单份素材上限为 2 MB')
      const reader=new FileReader()
      const encoded=await new Promise<string>((resolve,reject)=>{reader.onload=()=>resolve(String(reader.result).split(',')[1]);reader.onerror=()=>reject(Error('无法读取素材'));reader.readAsDataURL(f)})
      await api(base,{name:f.name,content:encoded})
      setItems(await api<Asset[]>(base));setCreating(false);setContent('');setName('');setQuery('');setCategory('全部')
    }catch(e){setError((e as Error).message)}finally{setBusy(false);if(file.current)file.current.value=''}
  }
  const list=items.map(a=>({...a,href:'/api'+base+'/'+a.id}))
  if(version?.presentation)list.unshift({id:version.id,name:(version.presentationTitle||project.title)+'.pptx',category:'演示文稿',bytes:0,created:0,href:'/api'+route+'/versions/'+version.id+'/presentation'})
  const visible=list.filter(a=>(category==='全部'||a.category===category)&&a.name.toLowerCase().includes(query.toLowerCase()))
  return <section className="work-assets"><header><div className="pill-tabs" role="tablist" aria-label="查看">{['卡片','树'].map(v=><button key={v} role="tab" aria-selected={view===v} onClick={()=>setView(v)}>{v}</button>)}</div>
    <input aria-label="搜索素材" placeholder="搜索素材" value={query} onChange={e=>setQuery(e.target.value)}/></header>
    <nav aria-label="素材类别">{['全部',...new Set(list.map(a=>a.category))].map(c=><button key={c} aria-pressed={category===c} onClick={()=>setCategory(c)}>{c}</button>)}</nav>
    {error&&<p role="alert">{error}</p>}
    <div className={view==='卡片'?'asset-cards':'asset-tree'}>{visible.map(a=><a key={a.id} href={a.href} download={a.name}>
      {a.category==='图片'?<Image size={20}/>:a.category==='演示文稿'?<Presentation size={20}/>:<FileText size={20}/>}<strong>{a.name}</strong><small>{a.category}</small></a>)}</div>
    {!visible.length&&<p className="empty">{query?'没有匹配的素材':'暂无资源'}</p>}
    {canEdit&&<footer><input ref={file} type="file" hidden accept=".png,.jpg,.jpeg,.webp,.pdf,.pptx,.txt,.md,.csv" onChange={e=>{const f=e.target.files?.[0];if(f)void save(f)}}/>
      <button disabled={busy} className="quiet" onClick={()=>file.current?.click()}><Upload size={14}/>上传</button>
      <button disabled={busy} className="primary" onClick={()=>setCreating(true)}>创建</button></footer>}
    {creating&&<form onSubmit={e=>{e.preventDefault();void save(new File([content],name.endsWith('.md')?name:name+'.md',{type:'text/markdown'}))}}>
      <label>文档名称<input required maxLength={110} value={name} onChange={e=>setName(e.target.value)}/></label><label>文档内容<textarea required value={content} onChange={e=>setContent(e.target.value)}/></label>
      <button type="button" className="quiet" onClick={()=>setCreating(false)}>取消</button><button className="primary" disabled={busy}>保存素材</button></form>}
  </section>
}
