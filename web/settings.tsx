import {ModelAdmin} from './model-admin'
import {applyTheme} from './theme'
import {useEffect,useState, type FormEvent} from 'react'
import {ChartNoAxesColumn,ChevronLeft,CircleUserRound,Cloud,CreditCard,Database,Gem,Heart,Plug,SlidersHorizontal,Users} from 'lucide-react'
import {promptAccount} from './account-bridge'
import {AccountDetails,AccountRow} from './account-details'
import {Billing,CloudSettings,Connectors,StorageDetails} from './settings-usage'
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
    const data=Object.fromEntries(new FormData(event.currentTarget))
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
    preferences:['账户偏好设置','管理你的默认账户偏好和行为设置'],
    workspace:['工作区设置','工作区让你可以实时协作处理项目'],
    members:['成员','邀请他人加入工作区，协作处理项目。'],
    connectors:['连接器','选择要连接的连接器提供方'],
    cloud:['云与AI','管理你的账户余额、充值和工作区使用量'],
    models:['模型与计费','管理平台供应商、模型目录、费率和开发者分成'],
    credits:['构建积分','管理用于构建和修改应用的积分。'],
    redeem:['兑换','使用兑换码领取套餐权益'],
    billing:['账单','管理订阅套餐和账单'],
    storage:['磁盘空间','查看存储使用情况并管理项目的磁盘空间']
  }
  const title=titles[section] ?? (section.startsWith('invite=') ? ['工作区邀请',''] : titles.account)
  const link=(hash:string,label:string,Icon:typeof Gem)=><a href={'#'+hash} aria-current={section===hash?'page':undefined}><Icon/>{label}</a>
  const picker=<WorkspacePicker home={home} settings/>
  return <main className={'settings'+(index?' settings-index':!account?' settings-guest':'')}>
    <aside className="settings-rail"><div className="settings-mobile-head"><a className="quiet settings-back" href={compact && account && !index && !recovery?'#menu':'/'}><ChevronLeft size={16}/>返回</a>
    <h1>{compact && !index && account ? title[0] : '设置'}</h1></div>{account && picker}
    {!recovery && home && <nav className="settings-tabs" aria-label="设置导航">
      {account && <><small>工作区</small>{link('workspace','工作区设置',SlidersHorizontal)}{link('members','成员',Users)}
        {link('connectors','连接器',Plug)}</>}
      {home.sdkAdmin&&<><small>平台管理</small>{link('models','模型与计费',SlidersHorizontal)}</>}
      <small>账户</small>{link('account',account?'你的账户':'账户',CircleUserRound)}
      {account && link('preferences','偏好设置',Heart)}
      <div className="usage-label"><ChartNoAxesColumn/>用量</div>
      {link('credits','构建积分',Gem)}{account && <>{link('cloud','云与AI',Cloud)}{link('billing','账单',CreditCard)}{link('storage','磁盘空间',Database)}</>}
    </nav>}</aside><div className="settings-content"><div className={'settings-inner'+(['models','members','connectors','cloud','credits','billing','storage'].includes(section)?' settings-wide':'')}>
    {account && !recovery && <header className="settings-heading"><h2>{title[0]}</h2><p>{title[1]}</p></header>}
    {recovery ? <section className="settings-panel">
      <h2>保存恢复码</h2>
      <p>邮箱和恢复码可用于重置密码。请将恢复码保存在安全的地方。</p>
      <output className="recovery-code">{recovery}</output>
      <a className="primary" href={returnTo}>继续</a>
    </section> : home && (section === 'credits' || section === 'redeem') ? <CreditSettings credits={home.accountCredits ?? home.credits} account={!!account} redeem={section==='redeem'}/>
      : account && (section === 'workspace' || section === 'members' || section.startsWith('invite=')) ?
        <WorkspaceSettings key={section} account={account} membersOnly={section==='members'} workspace={home!.workspace!} invite={section.startsWith('invite=') ? section.slice(7) : undefined}/>
      : account && section==='storage' ? <StorageDetails/>
      : home?.sdkAdmin&&section==='models'?<ModelAdmin/>
      : account && section==='billing' && home ? <Billing credits={home.accountCredits ?? home.credits}/>
      : account && section==='connectors' ? <Connectors/>
      : account && section==='cloud' ? <CloudSettings/>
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
        <AccountRow title="默认模型" hint="生成项目时使用的 AI 模型"><span>自动 · {home?.model}</span></AccountRow>
        <AccountRow title="权限" hint="新项目仅工作区成员可见，发布后可通过链接访问"><span>工作区</span></AccountRow>
        <AccountRow title="积分余额提醒" hint="显示剩余积分"><input className="preference-switch" role="switch" aria-label="显示剩余积分" type="checkbox" name="show_balance" defaultChecked={!!account.show_balance}/></AccountRow>
        <AccountRow title="生成完成提示音" hint="生成完成时播放提示音"><div className="sound-choices">{[['first','仅适用于首次构建'],['all','适用于每次构建'],['off','关闭']].map(([value,label])=><label key={value}><input type="radio" name="completion_sound" value={value} defaultChecked={account.completion_sound===value}/>{label}</label>)}</div></AccountRow>
        <AccountRow title="外部通知" hint="域名状态邮件提醒尚未接入"><input aria-label="外部通知" type="checkbox" role="switch" className="preference-switch" disabled/></AccountRow>
        <AccountRow title="应用标识" hint="生成的应用默认不附加平台徽章"><span>已隐藏</span></AccountRow>
        <AccountRow title="外观" hint="选择界面的配色"><select aria-label="主题" name="theme" defaultValue={account.theme}><option value="system">跟随系统</option><option value="light">浅色</option><option value="dark">深色</option></select></AccountRow>
        <AccountRow title="默认构建模式" hint="选择新项目开始时使用的模式"><select aria-label="默认构建模式" name="mode" defaultValue={account.mode}><option value="build">构建</option><option value="plan">计划</option></select></AccountRow>
        <button className="primary" disabled={pending}>保存设置</button>
      </form>}
      {section==='account' && <section className="settings-panel">
        <h2>登录管理</h2>
        <p>适用于当前浏览器中的 Forma 和已打开的应用。</p>
        <div className="settings-actions">
          <button disabled={pending} onClick={()=>void perform(async()=>{
            if(await promptAccount('switchAccount'))location.reload()
          })}>切换账号</button>
          <button disabled={pending} onClick={()=>void perform(async()=>{
            if(await promptAccount('logout')){applyTheme('system');location.assign('/')}
          })}>退出登录</button>
        </div>
      </section>}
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
