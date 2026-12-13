import {useState, type ReactNode} from 'react'
import {Sparkles, CheckCheck, ChevronDown, ChevronRight, CircleAlert, CirclePause, Clock3, FileCode2, FileSearch, FolderOpen, LoaderCircle, Terminal} from 'lucide-react'
import {activityPanel, fileActivity} from './follow-agent'
import {AgentMessage} from './agent-message'
import {inProgress, type Activity, type Run} from './api'

type Step = {id:number;kind:string;label:string;path?:string;event?:Activity}
const toolNames:Record<string,string> = {list_files:'浏览项目文件',read_file:'读取文件',write_file:'写入文件',build_app:'检查构建'}
function stepsOf(events:Activity[]) {
  const steps:Step[] = []
  const writes = new Map<string,number>()
  for (const event of events) {
    const {id,kind,text} = event
    const last = steps.at(-1)
    if (kind === 'reply_start') {steps.push({id,kind:'reply',label:''}); continue}
    if (kind === 'reply_delta') {
      if (last?.kind === 'reply') last.label += text
      else steps.push({id,kind:'reply',label:text})
      continue
    }
    if (kind === 'source' || kind === 'writing' || (kind === 'tool' && text.startsWith('write_file ') && !text.endsWith('返回错误'))) {
      const file=fileActivity(event)
      if(!file)continue
      const {path}=file
      const row = {id,event,kind:'file',label:kind === 'source' ? '已保存文件' : '正在编写',path}
      const index = writes.get(path)
      if (index === undefined) {
        writes.set(path,steps.length)
        steps.push(row)
      } else if (kind !== 'tool') {
        steps[index] = {...row,id:steps[index].id}
      }
      if (kind === 'source') writes.delete(path)
      continue
    }
    if (['viewport','queued','running','succeeded','cancelled','failed','model','stage'].includes(kind)) continue
    const [name,...args] = text.split(' ')
    if(kind==='tool' && text.endsWith(' 返回错误')){
      steps.push({id,kind:'error',label:(toolNames[name] ?? '工具调用')+'失败'})
    }else if((kind==='build' && ['开始构建应用','构建完成'].includes(text)) || (kind==='tool' && name==='build_app')){
      const row={id,event,kind:'build',label:text==='构建完成'?'构建通过':'检查构建'}
      if(last?.kind==='build')steps[steps.length-1]={...row,id:last.id}
      else steps.push(row)
    }else if (kind === 'tool' && toolNames[name]) steps.push({id,event,kind:name,label:toolNames[name],path:args.join(' ')})
    else steps.push({id,event,kind,label:text})
  }
  return steps.filter(s=>s.label.trim())
}

function groupSteps(steps:Step[]) {
  const groups:Step[][]=[]
  for(const step of steps){
    const last=groups.at(-1)
    if(last && !['reply','error'].includes(last[0].kind) && !['reply','error'].includes(step.kind))last.push(step)
    else groups.push([step])
  }
  return groups
}

function ToolGroup({steps,onStep}:{steps:Step[];onStep:(event:Activity)=>void}){
  const [open,setOpen]=useState(false)
  const hidden=Math.max(0,steps.length-2)
  return <li className="tool-group">
    {hidden>0 && <button className="tool-toggle" aria-expanded={open} onClick={()=>setOpen(!open)}><ChevronRight size={12}/>{open?'收起较早步骤':'显示 '+hidden+' 个更多'}</button>}
    {(open?steps:steps.slice(-2)).map(step=>{
      const Icon=step.kind==='file'?FileCode2:step.kind==='read_file'?FileSearch:step.kind==='list_files'?FolderOpen:Terminal
      const content=<><Icon size={14}/><span>{step.label}</span>{step.path && <small title={step.path}>{step.path.split('/').at(-1)}</small>}</>
      const event=step.event
      return event && activityPanel(event) ? <button type="button" key={step.id} className="workflow-tool" title={step.path || step.label} onClick={()=>onStep(event)}>{content}<ChevronRight size={12}/></button> :
        <div key={step.id} className="workflow-tool">{content}</div>
    })}
  </li>
}

function elapsed(ms:number) {
  const seconds = Math.max(0,Math.round(ms/1000))
  return seconds < 60 ? seconds+' 秒' : Math.floor(seconds/60)+' 分 '+seconds%60+' 秒'
}

export function RunProgress({run,events,deliveries,connection,onInspect,onStep,actions}:{
  run:Run;events:Activity[];deliveries:Set<string>;connection?:string;onInspect:()=>void;onStep:(e:Activity)=>void;actions:ReactNode
}) {
  const [expanded,setExpanded] = useState<boolean>()
  const terminal = events.filter(e=>['succeeded','failed','cancelled'].includes(e.kind)).at(-1)
  const state = terminal?.kind ?? (events.some(e=>e.kind === 'running') && run.state === 'queued' ? 'running' : run.state)
  const active = !terminal && inProgress(run)
  const failed = state === 'failed'
  const show = expanded ?? (active || (events.length > 0 && failed))
  const steps = stepsOf(events)
  const verb = run.kind === 'plan' ? '规划' : '构建'
  const states:Record<string,string> = {queued:'等待开始',running:'正在'+verb,succeeded:verb+'完成',failed:verb+'失败',cancelled:'已取消'}
  const StatusIcon = failed ? CircleAlert : state === 'queued' ? Clock3 : state === 'cancelled' ? CirclePause : active ? LoaderCircle : CheckCheck
  const duration = terminal && events[0] ? elapsed(terminal.created-events[0].created) : ''
  const endReply = !active && state === 'succeeded' ? steps.filter(s=>s.kind === 'reply').at(-1) : undefined
  const history = steps.filter(step=>step !== endReply || !deliveries.has((run.lane ? '候选 '+run.lane+'\n' : '') + step.label.trim()))
  return <section className={'run-progress state-'+state}>
    {active && <small className="agent-byline run-author"><Sparkles size={14}/>Forma<span>{run.kind === 'plan' ? '规划' : '工程师'}</span></small>}
    <button className="run-heading" aria-expanded={show} onClick={() => {if (!show) onInspect();setExpanded(!show)}}>
      <StatusIcon size={15} className={active && state === 'running' ? 'spin' : ''}/>
      <strong>{run.lane ? '候选 '+run.lane+' · ' : ''}{states[state] ?? state}</strong>
      <span>{active ? '工作流程' : steps.length ? '已处理 '+steps.length+' 步'+(duration?' · '+duration:'') : '查看过程'}</span><ChevronDown size={14} className={show ? 'up' : ''}/>
    </button>
    {connection && <div className="stream-notice" role="status">{connection}</div>}
    {show && <><ol className="run-steps" aria-label={verb+'步骤'}>
      {groupSteps(history).map(group=>{
        const step=group[0]
        if(step.kind==='reply')return <li key={step.id} className="reply"><AgentMessage text={step.label}/></li>
        if(step.kind==='error')return <li key={step.id} className="tool-error"><CircleAlert size={14}/>{step.label}</li>
        return <ToolGroup key={step.id} steps={group} onStep={onStep}/>
      })}
    </ol>{!steps.length && active && <p className="stream-notice">{state === 'queued' ? '任务已加入队列' : events.filter(e=>e.kind==='stage').at(-1)?.text || '正在处理需求…'}</p>}
      {run.error && <p className="error">{run.error}</p>}
    </>}
    {(active || failed || state === 'cancelled' || run.race) && <div className="run-actions">{actions}</div>}
  </section>
}
