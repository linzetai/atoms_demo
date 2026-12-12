import {useEffect, useRef, type KeyboardEvent, type ReactNode} from 'react'
import {Check, ChevronDown, ListChecks, Zap} from 'lucide-react'

export function submitOnEnter(event: KeyboardEvent<HTMLTextAreaElement>, enabled: boolean) {
  if (event.key !== 'Enter' || event.shiftKey || event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229) return
  event.preventDefault()
  if (enabled && !event.repeat) event.currentTarget.form?.requestSubmit()
}

export function Popup({label, trigger, children, align = 'start'}: {
  label:string; trigger:ReactNode; children:ReactNode; align?:'start'|'end'
}) {
  const ref = useRef<HTMLDetailsElement>(null)
  useEffect(() => {
    function outside(event:PointerEvent) {
      if (ref.current && !ref.current.contains(event.target as Node)) ref.current.open = false
    }
    document.addEventListener('pointerdown',outside)
    return () => document.removeEventListener('pointerdown',outside)
  }, [])
  return <details className={'popup align-' + align} ref={ref} onKeyDown={event => {
    if (event.key === 'Escape' && ref.current) {
      ref.current.open = false
      ref.current.querySelector('summary')?.focus()
    }
  }}><summary className="quiet" aria-label={label} title={label}>{trigger}</summary>
    <div className="popup-body" onClick={event => {
      if ((event.target as Element).closest('button,a') && ref.current) ref.current.open = false
    }}>{children}</div></details>
}

export function ModePicker({mode,onChange,race}: {mode:string;onChange:(mode:string)=>void;race?:boolean}) {
  const options = [
    {id:'build',name:'构建',description:'直接生成可运行的应用',Icon:Zap},
    {id:'plan',name:'计划',description:'先讨论方案，确认后开始构建',Icon:ListChecks},
    ...(race ? [{id:'race',name:'赛马',description:'生成两个候选版本供选择',Icon:Zap}] : [])
  ]
  const current = options.find(item => item.id === mode) ?? options[0]
  return <Popup label={'运行方式 · ' + current.name} align="end" trigger={<><current.Icon size={15}/>{current.name}<ChevronDown size={12}/></>}>
    {options.map(({id,name,description,Icon}) => <button key={id} type="button" aria-label={name} aria-pressed={mode === id} onClick={() => onChange(id)}>
      <Icon size={16}/><span>{name}<small>{description}</small></span>{mode === id && <Check size={14}/>}</button>)}
  </Popup>
}
