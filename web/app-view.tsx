import {useEffect,useRef,useState} from 'react'
import {api} from './api'
import {promptAccount} from './account-bridge'

type View = {artifactOrigin:string;sessionScope:string}

export function useDataBridge(frame:React.RefObject<HTMLIFrameElement|null>, scope:string, key:string, ticket?:string, initialScope?:string) {
  useEffect(() => {
    let session = initialScope ? Promise.resolve(initialScope) : undefined
    let closed = false
    const handle = async (event:MessageEvent) => {
      if (closed || !frame.current || event.source !== frame.current.contentWindow || event.origin !== 'null' ||
        event.data?.type !== 'forma:data' || !event.ports[0]) return
      const port = event.ports[0]
      try {
        const {action,collection,fields,id,key:nonce,version} = event.data
        const url = '/app-account/'+scope+'/'+key
        session ??= api<View>('/app-view').then(view=>view.sessionScope).catch(error=>{
          session=undefined
          throw error
        })
        const sessionScope = await session
        const target = {ticket,version,sessionScope}
        if (action === 'login' || action === 'switchAccount' || action === 'logout') {
          const guest = sessionScope === 'guest'
          if (action === 'logout' && guest) return port.postMessage({result:false})
          const mode = guest ? 'login' : action === 'logout' ? 'logout' : 'switchAccount'
          const next = await promptAccount(mode,sessionScope)
          if (next && guest) session = Promise.resolve(next)
          port.postMessage({result:!!next})
          if (next && !guest) {
            // Discard all application state, including hidden views and pending saves.
            closed = true
            frame.current?.remove()
            location.reload()
          }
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
    return () => {closed=true;removeEventListener('message',handle)}
  },[frame,scope,key,ticket,initialScope])
}

export function AppView() {
  const [view,setView] = useState<View>()
  const [error,setError] = useState('')
  useEffect(() => {
    void api<View>('/app-view').then(setView)
      .catch(e => setError(e.message))
  }, [])
  const frame = useRef<HTMLIFrameElement>(null)
  useEffect(()=>{
    const viewport = window.visualViewport
    const element = frame.current
    if (!element || !viewport) return
    // Only the top-level page sees the visual viewport change with the keyboard.
    // Let the browser handle pinch zoom without rescaling the embedded layout.
    const fit = () => {
      if (Math.abs(viewport.scale-1) > .01 || viewport.height < 1) return
      element.style.setProperty('--visible-height',Math.floor(viewport.height)+'px')
      element.style.setProperty('--visible-top',Math.max(0,Math.floor(viewport.offsetTop))+'px')
    }
    fit()
    viewport.addEventListener('resize',fit)
    viewport.addEventListener('scroll',fit)
    return ()=>{
      viewport.removeEventListener('resize',fit)
      viewport.removeEventListener('scroll',fit)
    }
  },[view])
  const query = new URLSearchParams(location.search)
  const scope = query.get('scope') ?? ''
  const key = query.get('key') ?? ''
  const ticket = query.get('ticket') ?? ''
  useDataBridge(frame,scope,key,ticket,view?.sessionScope)
  if (!['preview','apps'].includes(scope) || !/^[a-f0-9-]+$/.test(key) ||
    (scope === 'preview' && !/^[a-f0-9]{64}\.[\w-]{32}$/.test(ticket))) return <p>应用地址无效</p>
  if (error) return <p role="alert">{error}</p>
  if (!view) return <p>正在打开应用…</p>
  const base = view.artifactOrigin + '/' + scope + '/' + key + '/' + (scope === 'preview' ? ticket + '/' : '')
  return <iframe className="public-app" title="应用" ref={frame} sandbox="allow-scripts allow-forms" src={base + '?frame=1' + location.hash}/>
}
