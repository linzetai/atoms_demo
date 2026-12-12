import {useEffect,useRef,useState} from 'react'
import {ChevronDown} from 'lucide-react'
export type SlideOptions={ratio:string;range:string}
export function SlideOptionsPicker({enabled,value,onChange}:{enabled:boolean;value:SlideOptions|null;onChange:(v:SlideOptions|null)=>void}){
  const [open,setOpen]=useState(false)
  const root=useRef<HTMLDivElement>(null)
  const [last,setLast]=useState<SlideOptions>({ratio:'16:9',range:'1 - 10'})
  useEffect(()=>{if(!open)return;const outside=(e:PointerEvent)=>{if(!root.current?.contains(e.target as Node))setOpen(false)};document.addEventListener('pointerdown',outside);return()=>document.removeEventListener('pointerdown',outside)},[open])
  const pick=(v:SlideOptions)=>{setLast(v);onChange(v)}
  return <div className="slide-option-picker" ref={root} onKeyDown={e=>{if(e.key==='Escape')setOpen(false)}}>
    <button className="quiet" type="button" aria-expanded={open} disabled={!enabled} onClick={()=>setOpen(!open)}>{value?'自定义':'智能'}<ChevronDown size={12}/></button>
    {open&&<div className="slide-options"><div role="group" aria-label="生成模式"><b>生成模式</b><button type="button" role="switch" aria-checked={!value} onClick={()=>value?onChange(null):pick(last)}>智能</button></div>
      {([['比例','ratio',['16:9','4:3','1:1','3:4','9:16']],['页面','range',['1 - 10','10 - 20','20 - 30','30+']]] as const).map(([label,key,options])=>
        <fieldset key={key}><legend>{label}</legend>{options.map(v=><label key={v}><input type="radio" name={'slide-'+key} checked={(value??last)[key]===v} onChange={()=>pick({...last,[key]:v})}/>{v}</label>)}</fieldset>)}
    </div>}
  </div>
}
