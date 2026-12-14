import {useEffect,useState} from 'react'
import {api} from './api'
import './sdk.css'

const columns={input:'普通输入',output:'输出',read:'缓存读取',write:'缓存写入'}
type Price=keyof typeof columns
type Model=Record<Price,number>&{id:string;provider:string;model:string;enabled:boolean}
type Config={enabled:boolean;revision:number;conversion:number;markup:number;share:number;defaultId:string;models:Model[];
  guestDaily:number;dailyLimit:number;legacyPrice:number}
type Catalog=Config&{providers:{id:string;name:string;endpoint:string;ready:boolean}[];origins:string[];history:(Config&{created:number})[]}
export function ModelAdmin(){
  const [draft,set]=useState<Catalog>()
  const [note,notify]=useState('')
  const [busy,lock]=useState(false)
  useEffect(()=>{api<Catalog>('/admin/models').then(set).catch(e=>notify(e.message))},[])
  if(!draft)return <p>{note||'读取模型目录…'}</p>
  const update=(patch:Partial<Catalog>)=>set({...draft,...patch})
  const edit=(id:string,patch:Partial<Model>)=>update({models:draft.models.map(m=>m.id===id?{...m,...patch}:m)})
  const factor=draft.conversion*(1+draft.markup/100)
  const fields=(Object.keys(columns) as Price[])
  const number=(key:'conversion'|'markup'|'share'|'guestDaily'|'dailyLimit'|'legacyPrice',label:string,max:number,step=1,min=0)=><label>{label}
    <input type="number" min={min} max={max} step={step} value={draft[key]??''} required onChange={e=>update({[key]:e.target.value===''?undefined:Number(e.target.value)})}/></label>
  const {history,origins,providers,...document}=draft
  return <section className="settings-panel sdk-panel model-admin">
    <header><h2>平台计费策略</h2><strong>第 {draft.revision} 版</strong></header>
    <p>仅影响应用 SDK。模型成本由项目所有者承担，使用者的按次价格由开发者另行设置。</p>
    <details><summary>供应商管理 · {providers.length} 个连接</summary>
      {providers.map(p=><article key={p.id}>{p.name} · {p.ready?'已配置':'凭据不可用'}<small>{p.endpoint}</small></article>)}
      <form onSubmit={async e=>{
        e.preventDefault()
        const form=e.currentTarget
        lock(true)
        try{
          await api('/admin/providers',Object.fromEntries(new FormData(form)))
          form.reset()
          const fresh=await api<Catalog>('/admin/models')
          update({providers:fresh.providers})
          notify('已添加连接，可在模型列表中选择。')
        }catch(e){notify((e as Error).message)}finally{lock(false)}
      }}>
        <label>名称<input name="name" required maxLength={48}/></label>
        <label>服务根地址<input name="endpoint" type="url" required placeholder="https://…/v1"/></label>
        <label>API 密钥<input type="password" name="apiKey" required autoComplete="new-password"/></label>
        <button className="quiet" disabled={busy}>添加供应商</button>
      </form>
      <p>使用兼容 Chat Completions 的接口。密钥加密保存，更换时新建连接并切换模型。允许的服务来源由服务器维护。</p>
      <small>{origins.join(' · ')}</small>
    </details>
    <form className="catalog-edit" onSubmit={async e=>{
      e.preventDefault()
      if(!window.confirm(draft.enabled?'保存并开启全站开发者计费？尚未确认预算的项目将暂停模型服务。':'保存全站设置？模型成本只估算，不从开发者扣费。'))return
      lock(true)
      try{
        await api('/admin/models',document)
        set(await api<Catalog>('/admin/models'))
        notify('平台设置已保存，后续调用采用新版费率。')
      }catch(e){notify((e as Error).message)}finally{lock(false)}
    }}>
      <h3>换算与分成</h3>
      <div className="sdk-grid">{number('conversion','每元兑换积分',10000,.000001,.000001)}{number('markup','成本加价 %',1000,.01)}{number('share','开发者分成 %',100)}</div>
      <h3>项目初始值</h3>
      <div className="sdk-grid">{number('guestDaily','访客每日次数',100)}{number('dailyLimit','日预算建议值',10000,.01,.01)}{number('legacyPrice','计费函数单价',100)}</div>
      <h3>可用模型</h3>
      <p>填入每百万 Token 的供应商成本（元）。下方自动换算为开发者积分，含加价。缓存读写量单独计价。</p>
      {draft.models.map(m=><article key={m.id}>
        <div className="sdk-grid">
          <label>供应商<select value={m.provider} onChange={e=>edit(m.id,{provider:e.target.value})}>{providers.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
          <label>模型 ID<input required maxLength={100} value={m.model} onChange={e=>edit(m.id,{model:e.target.value})}/></label>
        </div>
        <div className="sdk-grid">{fields.map(k=><label key={k}>{columns[k]}<input type="number" required min={0} max={100000} step={.000001} value={m[k]??''} onChange={e=>edit(m.id,{[k]:e.target.value===''?undefined:Number(e.target.value)})}/><small>{Number((m[k]*factor).toFixed(6))||0} 积分</small></label>)}</div>
        <label><input type="checkbox" checked={m.enabled} onChange={e=>edit(m.id,{enabled:e.target.checked})}/> 启用</label>　　
        <label><input type="radio" name="defaultId" disabled={!m.enabled} checked={draft.defaultId===m.id} onChange={()=>update({defaultId:m.id})}/> 默认模型</label>
      </article>)}
      <button className="quiet" type="button" disabled={!providers.length} onClick={()=>update({models:[...draft.models,{id:crypto.randomUUID(),provider:providers[0].id,model:'',input:0,output:0,read:0,write:0,enabled:true}]})}>＋ 添加模型</button>
      <article><label><input type="checkbox" checked={draft.enabled} onChange={e=>update({enabled:e.target.checked})}/> 正式扣除开发者积分</label>
      <small>{draft.enabled?'计费开启后，开发者需确认预算。调价对已确认的项目即时生效。':'当前只估算模型成本，使用者付费和分成照常。'}</small></article>
      <button className="primary" disabled={busy}>保存平台设置</button>
    </form>
    {note&&<div role="status">{note}</div>}
    <details><summary>历史配置 · 最近 20 版</summary>
      {history.map(({created,revision,...copy})=><article key={revision}>
        <header>第 {revision} 版 · {new Date(created).toLocaleString()}<button className="quiet" onClick={()=>{update(copy);notify('已载入历史配置，保存后生效。')}}>载入此版</button></header>
        <small>{copy.models.map(m=>m.model).join(' · ')}　{copy.enabled?'计费':'估算'}　加价 {copy.markup}%</small>
      </article>)}
    </details>
  </section>
}
