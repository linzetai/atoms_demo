import {useEffect,useRef,useState} from 'react'
import {api} from './api'
import './sdk.css'

type Earnings={gross:number;earned:number;available:number;remaining:number;converted:number;percent:number;
  rows:{charge:string;operation:string;title:string;gross:number;developer:number;platform:number;created:number}[];
  transfers:{id:string;created:number;amount:number}[]}
const points=(units:number)=>(units/100).toFixed(2)
export function EarningsPanel(){
  const [info,setInfo]=useState<Earnings>()
  const [error,setError]=useState('')
  const [busy,setBusy]=useState(false)
  const request=useRef('')
  useEffect(()=>{void api<Earnings>('/credits/earnings').then(setInfo).catch(e=>setError(e.message))},[])
  if(!info)return error?<p role="alert">{error}</p>:null
  const max=Math.floor(info.available/100)
  return <section className="settings-panel developer-wallet">
    <h2>开发者收益</h2>
    <div className="revenue-grid">
      <span>待转换<strong>{points(info.available)}</strong></span>
      <span>累计收益<strong>{points(info.earned)}</strong></span>
      <span>可用开发积分<strong>{info.remaining}</strong></span>
    </div>
    <p>其他用户在公开应用实际支付后，工作区所有者获得 {info.percent}% 收益积分。按 1:1 转为整分后，可用于项目规划、修订、构建、赛马及模型调用。小数余额保留。转换不可撤销，暂不支持提现。</p>
    {max>0&&<form onSubmit={async e=>{
      e.preventDefault()
      const amount=Number(new FormData(e.currentTarget).get('amount'))
      if(busy||!window.confirm('确认将 '+amount+' 收益积分转换成同等数量的开发积分？转换后不可撤销。'))return
      setBusy(true)
      try{
        request.current ||= crypto.randomUUID()
        await api('/credits/earnings/convert',{amount},request.current)
        location.reload()
      }catch(e){setError((e as Error).message);setBusy(false)}
    }}>
      <input required name="amount" aria-label="转换积分数量" type="number" min="1" max={max} step="1" defaultValue={max} onChange={()=>{request.current=''}}/>
      <button className="primary" disabled={busy}>转为开发积分</button>
    </form>}
    {error&&<p role="alert">{error}</p>}
    <details><summary>分成与转换记录</summary>
      {!info.rows.length&&<p>还没有收益记录。</p>}
      {info.rows.map(r=><article key={r.charge}><b>{r.title} · {r.operation}</b>　+{points(r.developer)}
        <small>{new Date(r.created).toLocaleString('zh-CN')} · 用户支付 {points(r.gross)} · 平台 {points(r.platform)}</small></article>)}
      {info.transfers.map(r=><article key={r.id}>转入开发积分 {r.amount}<small>{new Date(r.created).toLocaleString('zh-CN')}</small></article>)}
    </details>
  </section>
}
