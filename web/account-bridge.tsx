import {useState} from 'react'
import {createRoot} from 'react-dom/client'
import {api} from './api'
import './account-bridge.css'

type Mode = 'login'|'logout'|'switchAccount'
type Props = {mode:Mode;sessionScope?:string;finish:(scope?:string)=>void}

function AccountPrompt({mode,sessionScope,finish}:Props) {
  const [error,setError] = useState('')
  const [busy,setBusy] = useState(false)
  const logout = mode === 'logout'
  const switching = mode === 'switchAccount'
  return <form onSubmit={async e=>{
    e.preventDefault()
    if (busy) return
    const data = new FormData(e.currentTarget)
    setBusy(true)
    try {
      if (logout) {
        await api('/session/logout',{sessionScope})
        finish('guest')
      } else {
        const result = await api<{sessionScope:string}>('/session/login',{
          email:data.get('email'),password:data.get('password'),sessionScope
        })
        finish(result.sessionScope)
      }
    } catch(error) {
      setError((error as Error).message)
      setBusy(false)
    }
  }}>
    <h2 id="forma-auth-heading">{logout?'退出 Forma 登录？':switching?'切换 Forma 账号':'登录 Forma'}</h2>
    <p>{logout?'当前浏览器里的 Forma 和已打开的应用会一起退出。已保存的记录会留在原账号中。':
      switching?'验证成功后，当前浏览器里的 Forma 和已打开的应用会一起切换账号。原账号的记录不会转移。':
      '登录后可同步应用记录。每次付费解读都会单独确认。'}</p>
    {!logout&&<>
      <label>邮箱<input type="email" name="email" required autoComplete="username"/></label>
      <label>密码<input type="password" name="password" required autoComplete="current-password"/></label>
    </>}
    {error && <p role="alert">{error}</p>}
    {mode==='login' && <a href="/settings#account" target="_blank" rel="noreferrer">注册或找回密码</a>}
    <footer><button type="button" disabled={busy} onClick={()=>finish()}>取消</button>
      <button className="primary" disabled={busy}>{logout?'确认退出':switching?'登录并切换':'登录'}</button></footer>
  </form>
}

export function promptAccount(mode:Mode,sessionScope?:string) {
  if (document.querySelector('.forma-auth')) throw new Error('请先完成当前账号操作')
  return new Promise<string|undefined>(resolve=>{
    const modal = document.createElement('dialog')
    modal.className='forma-auth'
    modal.setAttribute('aria-labelledby','forma-auth-heading')
    document.body.append(modal)
    const root = createRoot(modal)
    modal.oncancel=e=>{if(modal.querySelector('button:disabled'))e.preventDefault()}
    modal.onclose=()=>{root.unmount();modal.remove();resolve(modal.returnValue||undefined)}
    root.render(<AccountPrompt mode={mode} sessionScope={sessionScope} finish={scope=>modal.close(scope??'')}/>)
    modal.showModal()
  })
}
