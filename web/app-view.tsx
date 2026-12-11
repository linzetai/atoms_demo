import {useEffect,useRef,useState} from 'react'
import {api} from './api'

export function useDataBridge(frame:React.RefObject<HTMLIFrameElement|null>, scope:string, key:string, ticket?:string) {
  useEffect(() => {
    const handle = async (event:MessageEvent) => {
      if (!frame.current || event.source !== frame.current.contentWindow || event.origin !== 'null' ||
        event.data?.type !== 'forma:data' || !event.ports[0]) return
      const port = event.ports[0]
      try {
        const {action,collection,fields,id,key:nonce} = event.data
        const result = await api('/app-data/' + scope + '/' + key,{action,collection,fields,id,key:nonce,ticket})
        port.postMessage({result})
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
