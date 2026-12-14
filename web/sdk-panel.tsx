import {useEffect,useState} from 'react'
import {api,type Project} from './api'
import './sdk.css'

type FunctionPrice={name:string;draft:number|null;live:number|null}
type Usage={operation:string;environment:string;model:string;provider:string;calls:number;measured:number;prompt:number|null;completion:number|null;tokens:number|null;estimate:number|null;charged:number;cost:number;earnings:number;cacheRead:number;cacheWrite:number}
type Settings={model:string;enabled:number;dailyLimit:number;guestDaily:number;networkDaily:number;updated:number;accepted:number}
const labels={input:'普通输入',output:'输出',read:'缓存读取',write:'缓存写入'}
type Rate=keyof typeof labels
type SDK={paused:string[];actions:FunctionPrice[];rows:Usage[];registered:boolean;spent:number;available:number;share:number;billing:boolean;revision:number;
  models:{id:string;provider:string;model:string;rates:Record<Rate,number>}[];settings:Settings;collections:string[];functions:string[]}
const value=(n:number|null)=>n==null||!Number.isFinite(n)?'—':n.toLocaleString('zh-CN',{maximumFractionDigits:6})
export function SDKPanel({project}:{project:Project}){
  const route='/projects/'+project.id+'/sdk'
  const [info,setInfo]=useState<SDK>()
  const [status,setStatus]=useState('')
  const [busy,setBusy]=useState(false)
  const [prices,price]=useState<Record<string,number>>({})
  const [tokens,estimate]=useState({input:1500,output:500,read:0,write:0})
  function load(data:SDK){
    setInfo(data)
    price(Object.fromEntries(data.actions.map(a=>[a.name,a.live??a.draft??0])))
  }
  useEffect(()=>{
    let open=true
    api<SDK>(route).then(data=>{if(open)load(data)}).catch(e=>{if(open)setStatus(e.message)})
    return ()=>{open=false}
  },[route,project.draft,project.published])
  const owner=project.role==='owner'&&!project.archived&&info?.registered
  const settings=info?.settings
  const model=info?.models.find(m=>m.id===settings?.model)
  const fields=Object.keys(labels) as Rate[]
  const cost=model?fields.reduce((s,k)=>s+tokens[k]*model.rates[k],0)/1e6:0
  function edit(change:Partial<Settings>){if(info)setInfo({...info,settings:{...info.settings,...change}})}
  function permission(key:string,title:string){
    if(!info)return null
    const paused=info.paused.includes(key)
    return <article key={key}><header>{title}
      <label><input type="checkbox" disabled={!owner||busy} checked={!paused} onChange={async()=>{
        if(!window.confirm((paused?'恢复':'暂停')+'「'+title+'」？更改对线上和预览立即生效。'))return
        setBusy(true)
        try{
          await api(route+'/access',{capability:key,enabled:paused})
          setInfo({...info,paused:paused?info.paused.filter(x=>x!==key):[...info.paused,key]})
          setStatus('权限已更新')
        }catch(e){setStatus((e as Error).message)}finally{setBusy(false)}
      }}/> {paused?'已暂停':'已启用'}</label>
    </header></article>
  }
  async function save(){
    if(!info||busy||!settings||!window.confirm('新设置对预览和公开应用立即生效。'+(info.billing&&settings.enabled?'确认从工作区所有者扣除模型费用，每日上限 '+settings.dailyLimit+' 积分？':'确认保存？')))return
    setBusy(true)
    try{
      await api(route,{...settings,accepted:!!settings.enabled&&info.billing,enabled:!!settings.enabled,prices,revision:info.revision})
      load(await api<SDK>(route))
      setStatus('已保存。已打开的应用请刷新后使用。')
    }catch(e){setStatus((e as Error).message)}
    finally{setBusy(false)}
  }
  return <section className="sdk-panel">
    <header><h2>应用配置</h2><a className="quiet" href="/api/forma-sdk.zip" download>下载 Forma SDK ↗</a></header>
    <p>导出项目附带 SDK 和 Agent 指南。费率、额度和密钥留在平台，回传版本沿用本项目的设置。</p>
    {info&&settings&&<>
      <article>云函数　{info.functions.join('、')||'未声明'}<small>存储　{info.collections.join('，')||'未声明'}</small></article>
      {!!(info.collections.length||info.functions.length)&&<details>
        <summary>云函数和存储权限 · {info.paused.length} 项已暂停</summary>
        <p>开关独立生效。暂停写入会禁止新增和编辑，用户仍可查看和删除自己的记录。</p>
        {info.functions.map(name=>permission('function/'+name,'云函数 · '+name))}
        {[...new Set(info.collections.map(row=>row.split(' ')[0]))].map(name=>permission('write/'+name,'写入 · '+name))}
      </details>}
      {!info.actions.length&&status&&<div role="status">{status}</div>}
      {!info.actions.length?<p>可让 Agent 为项目添加模型函数，随后在这里设置价格。</p>:<>
      <h3>开发者成本 · {info.billing?'按量计费':'仅估算'}</h3>
      <div className="revenue-grid">
        <span>账户可用<strong>{value(info.available)}</strong></span>
        <span>今日消耗及预留<strong>{value(info.spent)}</strong></span>
        <span>今日剩余预算<strong>{value(Math.max(0,settings.dailyLimit-info.spent))}</strong></span>
      </div>
      <p>{info.billing?'模型费用由工作区所有者支付，优先用开发积分。调用前按上限预留，成功后按实际用量结算。':'平台暂未开启开发者扣费。当前费率仅用于估算，正式计费后需重新确认预算。'}</p>
      {info.billing&&!settings.accepted&&<p role="alert">模型已暂停，请确认费用并保存。</p>}
      <form onSubmit={e=>{e.preventDefault();void save()}}>
        <fieldset disabled={!owner||busy}>
          <label><input type="checkbox" checked={!!settings.enabled} onChange={e=>edit({enabled:+e.target.checked})}/> 启用应用模型</label>
          <div className="sdk-grid">
            <label>模型<select value={settings.model} onChange={e=>edit({model:e.target.value})}>
              {!model&&<option value={settings.model}>已停用，请重选</option>}
              {info.models.map(m=><option key={m.id} value={m.id}>{m.provider} · {m.model}</option>)}</select></label>
            <label>每日预算（积分）<input required type="number" min={.01} max={10000} step={.01} value={Number.isFinite(settings.dailyLimit)?settings.dailyLimit:''} onChange={e=>edit({dailyLimit:e.target.valueAsNumber})}/></label>
          </div>
          <h3>使用者付费</h3>
          {info.actions.map(a=><article key={a.name}><strong>{a.name}</strong> · {a.live!==null?'线上 ':''}{a.draft!==null?'草稿':''}
            <div className="sdk-grid">
              <label>登录用户<select aria-label={a.name+' 收费方式'} value={prices[a.name]===0?'free':'paid'} onChange={e=>price({...prices,[a.name]:e.target.value==='free'?0:1})}>
                <option value="free">免费使用</option><option value="paid">按次收费</option></select></label>
              {prices[a.name]!==0&&<label>每次积分<input type="number" aria-label={a.name+' 单次积分'} min={1} max={100} required value={Number.isFinite(prices[a.name])?prices[a.name]:''} onChange={e=>price({...prices,[a.name]:e.target.value===''?NaN:Number(e.target.value)})}/></label>}
            </div>
            <small>公开应用每次有效付费分成 {value(prices[a.name]*info.share/100)} 积分</small>
          </article>)}
          <h3>访客免费额度</h3>
          <div className="sdk-grid">
            <label>每个浏览器每天（次）<input type="number" min={0} max={100} required value={Number.isFinite(settings.guestDaily)?settings.guestDaily:''} onChange={e=>edit({guestDaily:e.target.valueAsNumber})}/></label>
            <label>同一公网 IP 每天合计（次）<input type="number" min={0} max={10000} required value={Number.isFinite(settings.networkDaily)?settings.networkDaily:''} onChange={e=>edit({networkDaily:e.target.valueAsNumber})}/></label>
          </div>
          <p>浏览器额度填 0 仅允许登录后使用。IP 额度填 0 关闭网络限制。共用同一公网 IP 的访客共享 IP 额度，任一额度用完后均需登录。</p>
          <p>所有函数共享额度，按北京时间零点重置。免费调用也会消耗开发者模型预算。</p>
          {owner&&<button className="primary" disabled={!model}>保存应用配置</button>}
        </fieldset>
      </form>
      {!owner&&<p>仅登录后的工作区所有者可修改设置。</p>}
      {status&&<div role="status">{status}</div>}
      <p>其他用户在公开应用成功支付后，开发者分成 {info.share}%，平台保留 {100-info.share}%。自用和预览无分成。<a href="/settings#credits">查看开发者收益 ↗</a></p>
      {model&&<details><summary>估算单次成本　{value(cost)} 积分</summary>
        <p>输入各类 Token 数量。缓存读写与普通输入分开填。</p>
        <div className="sdk-grid">{fields.map(k=><label key={k}>{labels[k]}
          <input type="number" min={0} max={1000000} value={tokens[k]} onChange={e=>estimate({...tokens,[k]:Math.max(0,Number(e.target.value))})}/>
          <small>{value(model.rates[k])} 分 / 百万</small></label>)}</div>
      </details>}
      </>}
      <header><h3>近 30 天模型用量</h3><button className="quiet" onClick={()=>api<SDK>(route).then(load).catch(e=>setStatus(e.message))}>刷新</button></header>
      {info.rows.length?info.rows.map(r=><article key={r.operation+r.model+r.environment+r.provider}>
        <strong>{r.operation} · {r.environment==='live'?'线上':'预览'}</strong>　{r.model}
        <small>{r.calls} 次 · 输入 {value(r.prompt)}（含缓存读 {value(r.cacheRead)} / 写 {value(r.cacheWrite)}） · 输出 {value(r.completion)} · 合计 {value(r.tokens)} Token</small>
        <small>估算 {value(r.estimate)} 分 · 实扣 {value(r.cost)} 分 · 用户支付 {value(r.charged)} 分 · 分成 {value(r.earnings)} 分{r.measured!==r.calls?' · '+(r.calls-r.measured)+' 次未计量':''}</small>
      </article>):<p>模型返回用量后会出现在这里。</p>}
    </>}
    {!info&&status&&<div role="alert">{status}</div>}
  </section>
}
