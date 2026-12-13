import {useEffect,useRef} from 'react'
import {Terminal} from 'lucide-react'
import type {Activity} from './api'

export function fileActivity(event:Activity) {
  if(event.kind==='source'){
    const end=event.text.indexOf('\n')
    return {path:end<0?event.text:event.text.slice(0,end),code:end<0?'':event.text.slice(end+1),hint:'已保存文件'}
  }
  if(event.kind==='writing'){
    try {
      const value=JSON.parse(event.text) as {path:string;characters:number}
      return {path:value.path,code:'',hint:'正在写入 · '+value.characters.toLocaleString()+' 字符'}
    }catch{return null}
  }
  if(event.kind==='tool' && /^(read_file|write_file) (?:src\/.+|index\.html|app\.json)$/.test(event.text)){
    return {path:event.text.slice(event.text.indexOf(' ')+1),code:'',hint:event.text.startsWith('read')?'正在读取文件':'正在写入文件'}
  }
  return null
}
export function activityPanel(event:Activity) {
  if(fileActivity(event))return '代码'
  if(event.kind==='build'||(event.kind==='tool' && event.text.startsWith('build_app')))return '终端'
  return ''
}
export function BuildTerminal({events,active}:{events:Activity[];active:boolean}){
  const log=useRef<HTMLDivElement>(null)
  const bottom=useRef(true)
  const rows=events.filter(e=>['running','build','succeeded','failed','cancelled'].includes(e.kind)||e.kind==='tool'&&e.text.startsWith('build_app'))
  useEffect(()=>{if(log.current && bottom.current)log.current.scrollTop=log.current.scrollHeight},[rows.length])
  return <section className="build-terminal"><header><Terminal size={16}/>终端 <small>会话 1</small></header>
    <div role="log" aria-label="构建日志" ref={log} onScroll={e=>{const el=e.currentTarget;bottom.current=el.scrollHeight-el.scrollTop-el.clientHeight<40}}>
      {rows.map(e=><p key={e.id}><time>{new Date(e.created).toLocaleTimeString('zh-CN',{hour12:false})}</time>{e.text}</p>)}
      {!rows.length&&<p>{active?'等待构建输出…':'暂无构建日志'}</p>}
    </div></section>
}
