import {useEffect,useRef,useState} from 'react'
import type {CSSProperties} from 'react'
import {Upload,X,Presentation} from 'lucide-react'
import themes from '../server/slides/themes.json'

export type SlideTheme=typeof themes[number]
const storeKey='forma-slide-templates-v1'
export function SlideCover({theme,page=0}:{theme:SlideTheme;page?:number}) {
  return <div aria-hidden="true" className={'slide-cover '+theme.style} style={{'--deck-bg':'#'+theme.bg,'--deck-ink':'#'+theme.ink,'--deck-accent':'#'+theme.accent} as CSSProperties}>
    <small>{theme.label.toUpperCase()}</small><strong>{page ? ['','Overview','Our approach','Next steps'][page] : theme.label}</strong><i/><span>{String(page+1).padStart(2,'0')} / 04</span>
  </div>
}
export function SlideFan(){return <div className="slide-fan" aria-hidden="true">{themes.slice(0,5).map((theme,i)=><div key={theme.id} style={{'--angle':(i-2)*8+'deg','--rise':Math.abs(i-2)*6+'px'} as CSSProperties}><SlideCover theme={theme}/></div>)}</div>}
export function SlideGallery({onPick}:{onPick:(theme:SlideTheme)=>void}) {
  const [custom,setCustom]=useState<SlideTheme[]>(()=>{
    try{return JSON.parse(localStorage.getItem(storeKey)||'[]')}catch{return []}
  })
  const [category,setCategory]=useState('全部')
  const [preview,setPreview]=useState<SlideTheme|null>(null)
  const [error,setError]=useState('')
  const [loading,setLoading]=useState(false)
  const dialog=useRef<HTMLDialogElement>(null)
  const file=useRef<HTMLInputElement>(null)
  useEffect(()=>{if(preview)dialog.current?.showModal()},[preview])
  async function importFile(f?:File) {
    if(!f)return
    setError('');setLoading(true)
    try{
      const {importSlideStyle}=await import('./slide-import')
      const theme=await importSlideStyle(f)
      const list=[theme,...custom].slice(0,30)
      localStorage.setItem(storeKey,JSON.stringify(list));setCustom(list);setCategory('我的模板');setPreview(theme)
    }catch(e){setError((e as Error).message)}finally{setLoading(false);if(file.current)file.current.value=''}
  }
  const catalog=category==='我的模板'?custom:[...custom,...themes].filter(t=>category==='全部'||category===t.category)
  return <section className="slide-gallery"><h2>选择模板</h2>
    <div className="slide-tags" role="group" aria-label="按标签过滤">{['全部','我的模板',...themes.map(t=>t.category)].map(c=><button key={c} aria-pressed={category===c} onClick={()=>setCategory(c)}>{c}</button>)}</div>
    <div className="slide-grid"><input type="file" hidden ref={file} accept=".pptx,.pdf" onChange={e=>void importFile(e.target.files?.[0])}/>
      <button className="slide-import" disabled={loading} onClick={()=>file.current?.click()}><Upload size={22}/><strong>{loading?'读取模板中…':'导入模板'}</strong><small>上传 .pptx 或 .pdf 文件</small></button>
      {catalog.map(t=><button className="slide-card" key={t.id} aria-label={'预览 '+t.name} onClick={()=>setPreview(t)}><SlideCover theme={t}/><strong>{t.name}</strong></button>)}</div>
    {error&&<p role="alert">{error}</p>}
    <dialog className="slide-dialog" ref={dialog} onClose={()=>setPreview(null)} aria-label={preview?.name}>{preview&&<>
      <div className="slide-samples" role="region" aria-label="预览">{[0,1,2,3].map(n=><SlideCover key={n} theme={preview} page={n}/>)}</div>
      <aside><button className="icon-button" aria-label="关闭" onClick={()=>dialog.current?.close()}><X size={18}/></button><Presentation size={23}/><h3>{preview.name}</h3>
        <h4>模板提示词</h4><p>采用{preview.label}配色，封面突出主题。内容页按大纲使用分栏、时间线和要点列表，保持 16∶9 画布。</p>
        <button className="primary" onClick={()=>{onPick(preview);dialog.current?.close()}}>使用模板</button></aside>
    </>}</dialog></section>
}
