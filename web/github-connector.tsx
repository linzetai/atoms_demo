import {useEffect, useRef, useState} from 'react'
import {X} from 'lucide-react'
import {api} from './api'

type Repository = {id:number; name:string; branch:string; description:string; language:string; private:boolean; updated:number}
type Connection = {repository:Repository|null}
const base = '/connectors/github'

export function GitHubConnector() {
  const dialog = useRef<HTMLDialogElement>(null)
  const [repo,setRepo] = useState<Repository|null>(null)
  const [loaded,setLoaded] = useState(false)
  const [editing,setEditing] = useState(false)
  const [name,setName] = useState('')
  const [token,setToken] = useState('')
  const [busy,setBusy] = useState(false)
  const [error,setError] = useState('')
  const [notice,setNotice] = useState('')
  useEffect(() => {
    let active = true
    api<Connection>(base).then(data => {if(active) {setRepo(data.repository);setLoaded(true)}})
      .catch(e => {if(active) setError(e.message)})
    return () => {active=false}
  },[])
  async function act(action:string, body?:object) {
    setBusy(true)
    setError('')
    setNotice('')
    try {
      const data = await api<Connection>(base+action, body)
      setRepo(data.repository)
      setEditing(false)
      setLoaded(true)
      setToken('')
      setNotice(action==='/disconnect' ? '已断开 GitHub 连接' : action==='/refresh' ? '已从 GitHub 更新仓库资料' : action==='/connect' ? '仓库已连接' : '')
    } catch(e) {setError((e as Error).message)}
    finally {setBusy(false)}
  }
  const form = loaded && (!repo || editing)
  return <>
    <button className="quiet" onClick={()=>{
      setName(repo?.name ?? '');setEditing(false);setNotice('');setToken('')
      dialog.current?.showModal()
      if(!loaded) void act('')
    }}>{repo ? '已连接' : '连接'}</button>
    <dialog ref={dialog} className="github-dialog settings-panel" aria-label="GitHub 连接器"
      onClose={()=>setToken('')}>
      <header><h2>GitHub 连接器</h2><button type="button" className="icon" aria-label="关闭" onClick={()=>dialog.current?.close()}><X size={18}/></button></header>
      {notice && <p role="status">{notice}</p>}
      {error && <p role="alert">{error}</p>}
      {!loaded && <button className="quiet" disabled={busy} onClick={()=>void act('')}>{busy ? '加载中…' : '重新加载'}</button>}
      {form && <form onSubmit={e=>{e.preventDefault();void act('/connect',{repository:name,token})}}>
        <p>连接后，可在输入框的「＋」中引用仓库资料。连接仅对你在当前工作区生效。</p>
        <label>仓库地址<input required value={name} maxLength={180} placeholder="owner/repository" onChange={e=>setName(e.target.value)}/></label>
        <label>细粒度访问令牌（可选）<input type="password" autoComplete="off" value={token} onChange={e=>setToken(e.target.value)}/></label>
        <p>公开仓库可直接连接。私有仓库需为选定仓库授予内容只读权限。</p>
        <footer>{editing && <button type="button" className="quiet" disabled={busy} onClick={()=>{setEditing(false);setToken('');setError('')}}>取消</button>}
          <button className="primary" disabled={busy || !name.trim()}>{busy ? '验证中…' : '连接仓库'}</button></footer>
      </form>}
      {loaded && repo && !editing && <>
        <a href={'https://github.com/'+repo.name} target="_blank" rel="noreferrer">{repo.name}</a>
        {repo.description && <p>{repo.description}</p>}
        <dl>{[['可见性',repo.private?'私有':'公开'],['默认分支',repo.branch],['主要语言',repo.language || '—']].map(([label,value])=><div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
        <footer><button className="quiet" disabled={busy} onClick={()=>void act('/disconnect',{})}>断开连接</button>
          <button className="quiet" disabled={busy} onClick={()=>{setEditing(true);setName(repo.name);setNotice('');setError('')}}>更换仓库</button>
          <button className="primary" disabled={busy} onClick={()=>void act('/refresh',{})}>刷新资料</button></footer>
      </>}
    </dialog>
  </>
}
