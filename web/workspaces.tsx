import {useEffect, useState} from 'react'
import {api, type Home, type Workspace} from './api'
const titles = {owner:'所有者',editor:'编辑者',viewer:'查看者'}
type Member = {id:string;display:string;email:string;role:'editor'|'viewer'}

export function WorkspacePicker({home,settings=false}: {home?:Home;settings?:boolean}) {
  const [items, setItems] = useState<Workspace[]>([])
  const [error, setError] = useState('')
  useEffect(() => {
    if (home?.account) void api<Workspace[]>('/workspaces').then(setItems).catch(e => setError(e.message))
  }, [home?.account])
  if (!home?.workspace) return <div className="workspace"><span className="avatar">访</span><strong>访客工作区</strong></div>
  return <div className="workspace"><span className="avatar">{home.workspace.name[0]}</span><div>
    <select aria-label="切换工作区" value={home.workspace.id} onChange={e =>
      void api('/workspaces/select',{id:e.target.value}).then(() => location.reload()).catch(error => setError(error.message))}>
      {items.length ? items.map(item => <option key={item.id} value={item.id}>{item.name}</option>)
        : <option value={home.workspace.id}>{home.workspace.name}</option>}
    </select>
    {settings ? <small>{titles[home.workspace.role]}</small> : <a href="/settings#workspace"><small>{titles[home.workspace.role]} · 管理工作区</small></a>}
    {error && <small className="error" role="alert">{error}</small>}
  </div></div>
}

export function WorkspaceSettings({workspace, invite, membersOnly=false}: {workspace?:Workspace|null;invite?:string;membersOnly?:boolean}) {
  const [members, setMembers] = useState<Member[]>([])
  const [url, setUrl] = useState('')
  const [error, setError] = useState('')
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const base = '/workspaces/' + workspace?.id
  useEffect(() => {
    if (workspace?.role === 'owner' && !workspace.personal) {
      void api<Member[]>(base + '/members').then(setMembers).catch(e => setError(e.message))
    }
  }, [workspace,base])
  const run = async (task: () => Promise<void>) => {
    setError('')
    setNote('')
    setBusy(true)
    try { await task() } catch (e) { setError((e as Error).message) }
    finally { setBusy(false) }
  }
  return <section className="settings-panel">
    <h2>{invite ? '工作区邀请' : membersOnly ? '成员' : '工作区'}</h2>
    {invite ? <button className="primary" disabled={busy} onClick={() => void run(async () => {
      await api('/workspaces/join',{token:invite})
      location.assign('/')
    })}>接受邀请</button> : <>
      {!membersOnly && <><form className="settings-actions" onSubmit={e => {
        e.preventDefault()
        const name = new FormData(e.currentTarget).get('name')
        void run(async () => {await api('/workspaces',{name}); location.assign('/settings#workspace'); location.reload()})
      }}><label>新工作区名称<input name="name" required maxLength={80}/></label>
        <button className="primary" disabled={busy}>创建工作区</button></form>
      {workspace && <p>{workspace.name} · {titles[workspace.role]}</p>}
      {workspace?.role === 'owner' && <form className="settings-actions" onSubmit={e => {
        e.preventDefault()
        const name = new FormData(e.currentTarget).get('name')
        void run(async () => {await api(base + '/rename',{name}); location.reload()})
      }}><label>工作区名称<input name="name" defaultValue={workspace.name} required maxLength={80}/></label>
        <button className="quiet" disabled={busy}>保存名称</button></form>}
      </>}
      {membersOnly && (workspace?.personal || workspace?.role !== 'owner') && <p>{workspace?.personal ? '个人工作区仅有你一位成员。' : '由工作区所有者管理成员。'}</p>}
      {workspace?.role === 'owner' && !workspace.personal && <>
        <form className="settings-actions" onSubmit={e => {
          e.preventDefault()
          const role = new FormData(e.currentTarget).get('role')
          void run(async () => {setUrl((await api<{url:string}>(base + '/invite',{role})).url)})
        }}>
          <label>邀请角色<select name="role"><option value="editor">编辑者</option><option value="viewer">查看者</option></select></label>
          <button className="primary" disabled={busy}>生成邀请链接</button>
        </form>
        {url && <label>邀请链接 · 24 小时有效<input readOnly value={url} onFocus={e => e.target.select()}/>
          <button className="quiet" onClick={() => void run(async () => {await navigator.clipboard.writeText(url);setNote('已复制')})}>复制链接</button></label>}
        <h3>成员</h3>
        {members.length ? members.map(member => <div className="settings-actions" key={member.id}>
          <span>{member.display} · {titles[member.role]}<small>{member.email}</small></span>
          <button className="quiet" disabled={busy} onClick={() => void run(async () => {
            await api(base + '/remove',{account:member.id})
            setMembers(current => current.filter(item => item.id !== member.id))
          })}>移除 {member.display}</button>
        </div>) : <p>还没有其他成员。</p>}
      </>}
    </>}
    {note && <p role="status">{note}</p>}
    {error && <p className="error" role="alert">{error}</p>}
  </section>
}
