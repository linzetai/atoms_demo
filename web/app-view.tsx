import {useEffect,useRef,useState} from 'react'
import {api} from './api'
import {createRoot} from 'react-dom/client'
import './account-bridge.css'

function AccountPrompt({finish}:{finish:(ok:boolean)=>void}) {
  const [error,setError] = useState('')
  const [busy,setBusy] = useState(false)
  return <form onSubmit={async e=>{
    e.preventDefault()
    if (busy) return
    const data = new FormData(e.currentTarget)
    setBusy(true)
    try {
      await api('/session/login',{email:data.get('email'),password:data.get('password')})
      finish(true)
    } catch(error) {
      setError((error as Error).message)
      setBusy(false)
    }
  }}>
    <h2>登录 Forma</h2>
    <p>登录后可同步应用记录。每次付费解读都会单独确认。</p>
    <label>邮箱<input type="email" name="email" required autoComplete="username"/></label>
    <label>密码<input type="password" name="password" required autoComplete="current-password"/></label>
    {error && <p role="alert">{error}</p>}
    <a href="/settings#account" target="_blank" rel="noreferrer">注册或找回密码</a>
    <footer><button type="button" disabled={busy} onClick={()=>finish(false)}>取消</button>
      <button className="primary" disabled={busy}>登录</button></footer>
  </form>
}

function login() {
  if (document.querySelector('.forma-auth')) throw new Error('请先完成当前登录')
  return new Promise<boolean>(resolve=>{
    const modal = document.createElement('dialog')
    modal.className='forma-auth'
    document.body.append(modal)
    const root = createRoot(modal)
    modal.onclose=()=>{root.unmount();modal.remove();resolve(modal.returnValue==='ok')}
    root.render(<AccountPrompt finish={ok=>modal.close(ok?'ok':'cancel')}/>)
    modal.showModal()
  })
}

export function useDataBridge(frame:React.RefObject<HTMLIFrameElement|null>, scope:string, key:string, ticket?:string) {
  useEffect(() => {
    const handle = async (event:MessageEvent) => {
      if (!frame.current || event.source !== frame.current.contentWindow || event.origin !== 'null' ||
        event.data?.type !== 'forma:data' || !event.ports[0]) return
      const port = event.ports[0]
      try {
        const {action,collection,fields,id,key:nonce,version} = event.data
        const url = '/app-account/'+scope+'/'+key
        const target = {ticket,version}
        if (action === 'login') {
          port.postMessage({result:await login()})
        } else if (action === 'status') {
          port.postMessage({result:await api(url,{action,operation:collection,...target})})
        } else if (action === 'invoke') {
          const params = {operation:collection,input:fields,...target}
          const {token,cost} = await api<{token:string;cost:number}>(url,{...params,action:'quote'})
          if (frame.current?.contentWindow !== event.source) throw new Error('应用已关闭')
          if (cost && !window.confirm('Forma · 本次 AI 调用将从你的个人账户扣除 '+cost+' 积分，确认继续吗？')) {
            throw new Error('已取消，未扣积分')
          }
          const {result} = await api<{result:unknown}>(url,{...params,action:'invoke',token})
          port.postMessage({result})
        } else {
          const result = await api('/app-data/' + scope + '/' + key,{action,collection,fields,id,key:nonce,...target})
          port.postMessage({result})
        }
      } catch (error) {port.postMessage({error:(error as Error).message})}
      finally {port.close()}
    }
    addEventListener('message',handle)
    return () => removeEventListener('message',handle)
  },[frame,scope,key,ticket])
}

export function AppView() {
  const [origin,setOrigin] = useState('')
  const [error,setError] = useState('')
  useEffect(() => {
    void api<{artifactOrigin:string}>('/app-view').then(result => setOrigin(result.artifactOrigin))
      .catch(e => setError(e.message))
  }, [])
  const frame = useRef<HTMLIFrameElement>(null)
  const query = new URLSearchParams(location.search)
  const scope = query.get('scope') ?? ''
  const key = query.get('key') ?? ''
  const ticket = query.get('ticket') ?? ''
  useDataBridge(frame,scope,key,ticket)
  if (!['preview','apps'].includes(scope) || !/^[a-f0-9-]+$/.test(key) ||
    (scope === 'preview' && !/^[a-f0-9]{64}\.[\w-]{32}$/.test(ticket))) return <p>应用地址无效</p>
  if (error) return <p role="alert">{error}</p>
  if (!origin) return <p>正在打开应用…</p>
  const base = origin + '/' + scope + '/' + key + '/' + (scope === 'preview' ? ticket + '/' : '')
  return <iframe className="public-app" title="应用" ref={frame} sandbox="allow-scripts allow-forms" src={base + '?frame=1' + location.hash}/>
}
