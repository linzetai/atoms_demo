import {useEffect, useState} from 'react'
import {api,type Credits} from './api'
import {EarningsPanel} from './earnings'
import {CreditReport} from './credit-report'

const state = {reserved:'预留',charged:'已扣除',released:'已释放'}
const names = {guest:'访客试用',free:'Free',pro:'Pro'}
const actions:Record<string,string> = {build:'构建',plan:'规划',revise:'修订',app_ai:'应用 AI 调用',sdk_model:'开发者模型成本',race:'赛马'}

type Usage = {id:string;run:string|null;workspace:string|null;actor:string;project:string;
  workspace_name:string|null;project_name:string;actor_name:string;kind:string;state:keyof typeof state;amount:number;created:number}

export function CreditSettings({credits,account,redeem=false}: {credits:Credits;account:boolean;redeem?:boolean}) {
  const [usage,setUsage] = useState<Usage[]>([])
  const [workspace,setWorkspace] = useState('')
  const [project,setProject] = useState('')
  const [actor,setActor] = useState('')
  const [error,setError] = useState('')
  const [pending,setPending] = useState(false)
  useEffect(() => {
    if (account) void api<Usage[]>('/credits/usage').then(setUsage).catch(e => setError(e.message))
  }, [account])
  const filtered = usage.filter(item => (!workspace || item.workspace === workspace)
    && (!project || item.project === project) && (!actor || item.actor === actor))
  const selectors = [
    {label:'工作区',value:workspace,set:setWorkspace,options:new Map(usage.map(u => [u.workspace,u.workspace_name]))},
    {label:'项目',value:project,set:setProject,options:new Map(usage.map(u => [u.project,u.project_name]))},
    {label:'成员',value:actor,set:setActor,options:new Map(usage.map(u => [u.actor,u.actor_name]))}
  ]
  return <>
    {account && !redeem && <><CreditReport/><EarningsPanel/></>}
    {(!account || redeem) && <section className="settings-panel">
      <h2>{redeem ? '兑换' : '套餐与积分'}</h2>
      <p><strong>{names[credits.plan]}</strong> · 可用 {credits.available} 分{credits.reserved > 0 && ` · 预留 ${credits.reserved} 分`}</p>
      {credits.expires && <p>Pro 剩余 {credits.pro} 分 · {new Date(credits.expires).toLocaleString('zh-CN')} 到期</p>}
      {!redeem && <><div className="plan-grid">
        <div><strong>Free</strong><p>注册获 {credits.allowances.free} 分</p><small>规划、生成、预览和发布</small></div>
        <div><strong>Pro</strong><p>兑换获 {credits.allowances.pro} 分 · 30 天</p><small>包含 Free 权益和赛马额度</small></div>
      </div>
      <p>规划 {credits.costs.plan} 分 · 修订 {credits.costs.revise} 分 · 构建 {credits.costs.build} 分 · 赛马 {credits.costs.race} 分</p></>}
      {account ? <form className="settings-actions" onSubmit={event => {
        event.preventDefault()
        const code = new FormData(event.currentTarget).get('code')
        setPending(true)
        setError('')
        void api('/credits/redeem',{code}).then(() => location.reload()).catch(e => {setError(e.message);setPending(false)})
      }}><label>兑换码<input autoFocus={redeem} name="code" required maxLength={80} autoComplete="off"/></label>
        <button className="primary" disabled={pending}>兑换 Pro</button></form>
        : <a className="primary" href="/settings">登录或注册</a>}
      {error && <p className="error" role="alert">{error}</p>}
    </section>}
    {account && !redeem && <><details className="settings-panel credit-ledger"><summary>积分流水</summary>
      <div className="settings-actions">{selectors.map(filter => <label key={filter.label}>{filter.label}
        <select aria-label={filter.label} value={filter.value} onChange={e => filter.set(e.target.value)}>
          <option value="">全部</option>{[...filter.options].filter(([id]) => id).map(([id,label]) =>
            <option key={id} value={id!}>{label}</option>)}
        </select></label>)}</div>
      {filtered.length ? <div className="usage-scroll"><table><thead><tr><th>日期</th><th>项目</th><th>成员</th><th>动作</th><th>积分</th><th>状态</th></tr></thead>
        <tbody>{filtered.map(item => <tr key={item.id}><td>{new Date(item.created).toLocaleString('zh-CN',{hour12:false})}</td><td>{item.project_name}</td><td>{item.actor_name}</td>
          <td>{actions[item.kind]}</td><td>{Number(item.amount.toFixed(6))}</td><td>{state[item.state]}</td></tr>)}</tbody></table></div>
        : <p>这里会显示你支付的积分用量。</p>}
    </details><a className="quiet" href="#billing">查看套餐与账单</a></>}
  </>
}
