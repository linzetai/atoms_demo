import {applyTheme} from './theme'
import {useEffect,useState, type FormEvent} from 'react'
import {ArrowLeft} from 'lucide-react'
import {CreditSettings} from './credits'
import {WorkspaceSettings} from './workspaces'
import {api, type Home} from './api'

export function Settings({home}: {home?: Home}) {
  const [account,setAccount] = useState(home?.account)
  const [section,setSection] = useState(location.hash.slice(1) || 'account')
  useEffect(() => {
    const navigate = () => {
      setSection(location.hash.slice(1) || 'account')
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
    const data = Object.fromEntries(new FormData(event.currentTarget))
    void perform(async () => {
      const result = await api<{recovery?: string}>('/session/' + mode, data)
      if (result.recovery) setRecovery(result.recovery)
      else { location.hash = section; location.reload() }
    })
  }
  return <main className="settings">
    <aside className="settings-rail"><a className="quiet settings-back" href="/"><ArrowLeft size={17}/>返回首页</a>
    <h1>设置</h1>
    {!recovery && home && <nav className="settings-tabs" aria-label="设置导航">
      {(account ? [['workspace','工作区设置'],['account','你的账户'],['preferences','偏好设置'],['credits','套餐与积分']]
        : [['account','账户'],['credits','套餐与积分']]).map(([hash,label]) =>
          <a key={hash} href={'#'+hash} aria-current={section === hash ? 'page' : undefined}>{label}</a>)}
    </nav>}</aside><div className="settings-content">
    {recovery ? <section className="settings-panel">
      <h2>保存恢复码</h2>
      <p>邮箱和恢复码可用于重置密码。请将恢复码保存在安全的地方。</p>
      <output className="recovery-code">{recovery}</output>
      <a className="primary" href={returnTo}>继续</a>
    </section> : home && section === 'credits' ? <CreditSettings credits={home.credits} account={!!account}/>
      : account && (section === 'workspace' || section.startsWith('invite=')) ?
        <WorkspaceSettings workspace={home?.workspace} invite={section.startsWith('invite=') ? section.slice(7) : undefined}/>
      : account ? <>
      <form className="settings-panel" onSubmit={event => {
        event.preventDefault()
        const data = {display:account.display,theme:account.theme,mode:account.mode,...Object.fromEntries(new FormData(event.currentTarget))}
        void perform(async () => {
          const saved = await api<NonNullable<Home['account']>>('/account', data)
          setAccount(saved)
          applyTheme(saved.theme)
          setNote('设置已保存')
        })
      }}>
        {section !== 'preferences' ? <><h2>你的账户</h2><p>{account.email}</p>
        <label>显示名<input name="display" required maxLength={64} defaultValue={account.display}/></label></> : <><h2>偏好设置</h2>
        <label>主题<select name="theme" defaultValue={account.theme}><option value="system">跟随系统</option><option value="light">浅色</option><option value="dark">深色</option></select></label>
        <label>默认构建模式<select name="mode" defaultValue={account.mode}><option value="build">构建</option><option value="plan">计划</option></select></label></>}
        <button className="primary" disabled={pending}>保存设置</button>
      </form>
      {section !== 'preferences' && claimable > 0 && <section className="settings-panel"><h2>认领本浏览器的项目</h2>
        <p>把 {claimable} 个访客项目加入个人工作区。</p>
        <button className="primary" disabled={pending} onClick={() => void perform(async () => {
          const {claimed} = await api<{claimed:number}>('/session/claim', {})
          setClaimable(0)
          setNote('已认领 ' + claimed + ' 个项目')
        })}>认领项目</button>
      </section>}
      <button className="quiet" disabled={pending} onClick={() => void perform(async () => {
        await api('/session/logout', {})
        location.assign('/')
      })}>退出登录</button>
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
  </div></main>
}
