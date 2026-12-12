import {useState, type ReactNode} from 'react'
import {Sparkles, CheckCheck, ChevronDown, CircleAlert, CirclePause, Clock3, FileCode2, FileSearch, FolderOpen, LoaderCircle, Terminal} from 'lucide-react'
import {activityPanel} from './follow-agent'
import {AgentMessage} from './agent-message'
import {inProgress, type Activity, type Run} from './api'

type Step = {id:number;kind:string;label:string;detail?:string;event?:Activity}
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
      let path = text.split('\n',1)[0], detail = ''
      if (kind === 'writing') {
        const update = JSON.parse(text) as {path:string;characters:number}
        path = update.path
        detail = update.characters.toLocaleString('zh-CN')+' 字符'
      }
      if (kind === 'tool') path = text.slice('write_file '.length)
      const row = {id,event,kind:'file',label:kind === 'source' ? '已保存文件' : '正在编写',detail:path+(detail ? ' · '+detail : '')}
      const index = writes.get(path)
      if (index === undefined) {
        writes.set(path,steps.length)
        steps.push(row)
      } else if (kind !== 'tool' || !steps[index].detail?.includes(' · ')) {
        steps[index] = {...row,id:steps[index].id}
      }
      if (kind === 'source') writes.delete(path)
      continue
    }
    if (['viewport','queued','running','succeeded','cancelled','failed'].includes(kind)) continue
    const [name,...args] = text.split(' ')
    const tools:Record<string,string> = {list_files:'浏览项目文件',read_file:'读取文件',build_app:'检查构建'}
    if (kind === 'model') steps.push({id,kind,label:'连接生成模型',detail:text.replace(/^连接\s+/,'')})
    else if (kind === 'tool' && tools[name]) steps.push({id,event,kind:name,label:tools[name],detail:args.join(' ')})
    else steps.push({id,event,kind,label:text})
  }
  return steps.filter(s=>s.label.trim())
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
  const latest = history.at(-1)
  const lastReply = history.filter(step=>step.kind === 'reply').at(-1)
  const visibleSteps = show ? history : active ? history.filter(step=>step === latest || step === lastReply) : []
  return <section className={'run-progress state-'+state}>
    {active && <small className="agent-byline run-author"><Sparkles size={14}/>Forma<span>{run.kind === 'plan' ? '规划' : '工程师'}</span></small>}
    <button className="run-heading" aria-expanded={show} onClick={() => {if (!show) onInspect();setExpanded(!show)}}>
      <StatusIcon size={15} className={active && state === 'running' ? 'spin' : ''}/>
      <strong>{run.lane ? '候选 '+run.lane+' · ' : ''}{states[state] ?? state}</strong>
      <span>{active ? '工作流程' : steps.length ? '已处理 '+steps.length+' 步'+(duration?' · '+duration:'') : '查看过程'}</span><ChevronDown size={14} className={show ? 'up' : ''}/>
    </button>
    {connection && <div className="stream-notice" role="status">{connection}</div>}
    {(show || active) && <><ol className={'run-steps'+(show ? '' : ' live-summary')} aria-label={verb+'步骤'}>
      {visibleSteps.map((step,i,visible)=>{
        const current = active && i === visible.length-1
        const Icon = step.kind === 'file' ? FileCode2 : step.kind === 'read_file' ? FileSearch : step.kind === 'list_files' ? FolderOpen : Terminal
        return <li key={step.id} className={(current ? 'current ' : '')+step.kind}>
          {step.event && activityPanel(step.event) ? <button className="workflow-tool" onClick={()=>onStep(step.event!)}><Icon size={14}/><span>{step.label}</span>{step.detail && <small>{step.detail}</small>}<ChevronDown size={12}/></button> : step.kind === 'reply' ? <AgentMessage text={step.label}/> :
            <><Icon size={14}/><div><span>{step.label}</span>{step.detail && <small>{step.detail}</small>}</div></>}
        </li>
      })}
    </ol>{!steps.length && active && <p className="stream-notice">{state === 'queued' ? '任务已加入队列' : '正在准备项目文件…'}</p>}
      {run.error && <p className="error">{run.error}</p>}
    </>}
    {(active || failed || state === 'cancelled' || run.race) && <div className="run-actions">{actions}</div>}
  </section>
}
