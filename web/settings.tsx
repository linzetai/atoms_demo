import {applyTheme} from './theme'
import {useEffect,useState, type FormEvent} from 'react'
import {ChartNoAxesColumn,ChevronLeft,CircleUserRound,Cloud,CreditCard,Database,Gem,Heart,Plug,SlidersHorizontal,Users} from 'lucide-react'
import {AccountDetails,AccountRow,StorageDetails} from './account-details'
import {useCompact} from './mobile'
import {CreditSettings} from './credits'
import {WorkspacePicker,WorkspaceSettings} from './workspaces'
import {api, type Home} from './api'

export function Settings({home}: {home?: Home}) {
  const [account,setAccount] = useState(home?.account)
  const [hash,setHash] = useState(location.hash.slice(1))
  const section=hash && hash!=='menu' ? hash : 'account'
  useEffect(() => {
    const navigate = () => {
      setHash(location.hash.slice(1))
      setNote('')
      setError('')
    }
    window.addEventListener('hashchange',navigate)
    return () => window.removeEventListener('hashchange',navigate)
  }, [])
  const [mode, setMode] = useState<'login' | 'register' | 'reset'>('login')
  const [recovery, setRecovery] = useState('')
  const [error, setError] = useState('')
  const [note, setNote] = useState('')
  const [pending, setPending] = useState(false)
  const [claimable, setClaimable] = useState(home?.claimable ?? 0)
  const returnTo = section.startsWith('invite=') ? '/settings#' + section : '/settings'
  async function perform(task: () => Promise<void>) {
    setPending(true)
    setError('')
    setNote('')
    try { await task() } catch (error) { setError((error as Error).message) }
    finally { setPending(false) }
  }
  function auth(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
        const data = {...Object.fromEntries(form),show_balance:Number(form.has('show_balance'))}
    void perform(async () => {
      const result = await api<{recovery?: string}>('/session/' + mode, data)
      if (result.recovery) setRecovery(result.recovery)
      else { location.hash = section; location.reload() }
    })
  }
  const compact=useCompact()
  const index=compact && !!account && !recovery && (!hash || hash==='menu')
  const titles:Record<string,[string,string]>={
    account:['你的账户','管理你的个人资料并个性化你的账户体验'],
    preferences:['偏好设置','管理你的默认账户偏好和行为设置'],
    workspace:['工作区设置','管理当前工作区的名称和协作设置'],
    members:['成员','查看工作区成员和邀请'],
    credits:['构建积分','查看你的套餐、积分余额和用量'],
    redeem:['兑换','使用兑换码领取套餐权益'],
    billing:['账单','查看当前套餐及有效期'],
    storage:['磁盘空间','当前工作区的源文件和构建产物占用的空间']
  }
  const title=titles[section] ?? (section.startsWith('invite=') ? ['工作区邀请',''] : titles.account)
  const link=(hash:string,label:string,Icon:typeof Gem)=><a href={'#'+hash} aria-current={section===hash?'page':undefined}><Icon/>{label}</a>
  const picker=<WorkspacePicker home={home} settings/>
  return <main className={'settings'+(index?' settings-index':!account?' settings-guest':'')}>
    <aside className="settings-rail"><div className="settings-mobile-head"><a className="quiet settings-back" href={compact && account && !index && !recovery?'#menu':'/'}><ChevronLeft size={16}/>返回</a>
    <h1>{compact && !index && account ? title[0] : '设置'}</h1></div>{account && picker}
    {!recovery && home && <nav className="settings-tabs" aria-label="设置导航">
      {account && <><small>工作区</small>{link('workspace','工作区设置',SlidersHorizontal)}{link('members','成员',Users)}
        <button disabled title="尚未接入第三方服务"><Plug/>连接器</button></>}
      <small>账户</small>{link('account',account?'你的账户':'账户',CircleUserRound)}
      {account && link('preferences','偏好设置',Heart)}
      <div className="usage-label"><ChartNoAxesColumn/>用量</div>
      {link('credits','构建积分',Gem)}{account && <><button disabled title="尚未提供独立云服务"><Cloud/>云与AI</button>{link('billing','账单',CreditCard)}{link('storage','磁盘空间',Database)}</>}
    </nav>}</aside><div className="settings-content"><div className="settings-inner">
    {account && !recovery && <header className="settings-heading"><h2>{title[0]}</h2><p>{title[1]}</p></header>}
    {recovery ? <section className="settings-panel">
      <h2>保存恢复码</h2>
      <p>邮箱和恢复码可用于重置密码。请将恢复码保存在安全的地方。</p>
      <output className="recovery-code">{recovery}</output>
      <a className="primary" href={returnTo}>继续</a>
    </section> : home && (section === 'credits' || section === 'redeem') ? <CreditSettings credits={home.credits} account={!!account} redeem={section==='redeem'}/>
      : account && (section === 'workspace' || section === 'members' || section.startsWith('invite=')) ?
        <WorkspaceSettings membersOnly={section==='members'} workspace={home?.workspace} invite={section.startsWith('invite=') ? section.slice(7) : undefined}/>
      : account && section==='storage' ? <StorageDetails/>
      : account && section==='billing' && home ? <section className="settings-panel"><h2>当前套餐</h2><p>{home.credits.plan==='pro'?'Pro':'Free'}</p><p>{home.credits.expires?'有效期至 '+new Date(home.credits.expires).toLocaleDateString('zh-CN'):'免费套餐'}</p><a href="#credits">查看构建积分</a></section>
      : account ? <>
      {section !== 'preferences' ? <AccountDetails account={account} onSave={async data=>{
        const saved=await api<NonNullable<Home['account']>>('/account',data);setAccount(saved)
      }}/> :
      <form className="settings-panel account-details preferences" onSubmit={event => {
        event.preventDefault()
        const form = new FormData(event.currentTarget)
        const data = {...Object.fromEntries(form),show_balance:Number(form.has('show_balance'))}
        void perform(async () => {
          const saved = await api<NonNullable<Home['account']>>('/account', data)
          setAccount(saved)
          applyTheme(saved.theme)
          setNote('设置已保存')
        })
      }}>
        <AccountRow title="外观" hint="选择界面的配色"><select aria-label="主题" name="theme" defaultValue={account.theme}><option value="system">跟随系统</option><option value="light">浅色</option><option value="dark">深色</option></select></AccountRow>
        <AccountRow title="默认构建模式" hint="选择新项目开始时使用的模式"><select aria-label="默认构建模式" name="mode" defaultValue={account.mode}><option value="build">构建</option><option value="plan">计划</option></select></AccountRow>
        <AccountRow title="积分余额提醒" hint="显示剩余积分"><input className="preference-switch" role="switch" aria-label="显示剩余积分" type="checkbox" name="show_balance" defaultChecked={!!account.show_balance}/></AccountRow>
        <button className="primary" disabled={pending}>保存设置</button>
      </form>}
      {section !== 'preferences' && claimable > 0 && <section className="settings-panel"><h2>认领本浏览器的项目</h2>
        <p>把 {claimable} 个访客项目加入个人工作区。</p>
        <button className="primary" disabled={pending} onClick={() => void perform(async () => {
          const {claimed} = await api<{claimed:number}>('/session/claim', {})
          setClaimable(0)
          setNote('已认领 ' + claimed + ' 个项目')
        })}>认领项目</button>
      </section>}
    </> : home && section !== 'credits' && <form className="settings-panel" onSubmit={auth} key={mode}>
      <h2>{mode === 'register' ? '创建账号' : mode === 'reset' ? '重置密码' : '登录 Forma'}</h2>
      {mode === 'register' && <label>显示名<input name="display" required maxLength={64} autoComplete="nickname"/></label>}
      <label>邮箱<input name="email" type="email" required autoComplete="username" maxLength={254}/></label>
      {mode === 'reset' && <label>恢复码<input name="recovery" required maxLength={43} autoComplete="off"/></label>}
      <label>{mode === 'reset' ? '新密码' : '密码'}<input name="password" type="password" minLength={10} maxLength={128} required autoComplete={mode === 'login' ? 'current-password' : 'new-password'}/></label>
      <button className="primary" disabled={pending}>{mode === 'register' ? '注册' : mode === 'reset' ? '重置密码' : '登录'}</button>
      <div className="settings-actions">
        {mode !== 'login' && <button type="button" onClick={() => setMode('login')}>返回登录</button>}
        {mode === 'login' && <><button type="button" onClick={() => setMode('register')}>创建账号</button>
          <button type="button" onClick={() => setMode('reset')}>使用恢复码</button></>}
      </div>
    </form>}
    {error && <p className="error" role="alert">{error}</p>}
    {note && <p role="status">{note}</p>}
  </div></div></main>
}
