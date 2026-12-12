import { useEffect, useState } from 'react'
import { useCompact } from './mobile'
import { AccountRow, avatarData } from './account-details'
import { api, type Home, type Workspace } from './api'
const titles = { owner: '所有者', editor: '编辑者', viewer: '查看者' }
type Member = {
  id: string
  display: string
  email: string
  role: 'owner' | 'editor' | 'viewer'
  joined?: number
  usage?: number
}

export function WorkspacePicker({ home, settings = false }: { home?: Home; settings?: boolean }) {
  const [items, setItems] = useState<Workspace[]>([])
  const [error, setError] = useState('')
  useEffect(() => {
    if (home?.account)
      void api<Workspace[]>('/workspaces')
        .then(setItems)
        .catch((e) => setError(e.message))
  }, [home?.account])
  if (!home?.workspace)
    return (
      <div className="workspace">
        <span className="avatar">访</span>
        <strong>访客工作区</strong>
      </div>
    )
  return (
    <div className="workspace">
      <span className="avatar">
        {home.workspace.avatar ? <img src={home.workspace.avatar} alt="" /> : home.workspace.name[0]}
      </span>
      <div>
        <select
          aria-label="切换工作区"
          value={home.workspace.id}
          onChange={(e) =>
            void api('/workspaces/select', { id: e.target.value })
              .then(() => location.reload())
              .catch((error) => setError(error.message))
          }
        >
          {items.length ? (
            items.map((item) => (
              <option key={item.id} value={item.id}>
                {item.name}
              </option>
            ))
          ) : (
            <option value={home.workspace.id}>{home.workspace.name}</option>
          )}
        </select>
        {settings ? (
          <small>{titles[home.workspace.role]}</small>
        ) : (
          <a href="/settings#workspace">
            <small>{titles[home.workspace.role]} · 管理工作区</small>
          </a>
        )}
        {error && (
          <small className="error" role="alert">
            {error}
          </small>
        )}
      </div>
    </div>
  )
}

export function WorkspaceSettings({
  workspace,
  account,
  invite,
  membersOnly = false
}: {
  workspace: Workspace
  account: NonNullable<Home['account']>
  invite?: string
  membersOnly?: boolean
}) {
  const [members, setMembers] = useState<Member[]>([])
  const [url, setUrl] = useState('')
  const [error, setError] = useState('')
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [name, setName] = useState(workspace.name)
  const [description, setDescription] = useState(workspace.description ?? '')
  const [avatar, setAvatar] = useState(workspace.avatar ?? null)
  const compact = useCompact()
  const owner = workspace.role === 'owner'
  const changed =
    name !== workspace.name ||
    description !== (workspace.description ?? '') ||
    avatar !== (workspace.avatar ?? null)
  const base = '/workspaces/' + workspace.id
  useEffect(() => {
    if (!membersOnly || !owner) return
    let active = true
    void api<Member[]>(base + '/members?owner=1')
      .then((items) => {
        if (active) setMembers(items)
      })
      .catch((e) => {
        if (active) setError(e.message)
      })
    return () => {
      active = false
    }
  }, [base, membersOnly, owner])
  async function run(task: () => Promise<void>) {
    setBusy(true)
    setError('')
    setNote('')
    try {
      await task()
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  const roster: Member[] = members.length
    ? members
    : [{ id: account.id, display: account.display, email: account.email, role: workspace.role }]
  function memberAction(row: Member) {
    if (!owner || row.id === account.id) return '—'
    return (
      <button
        className="quiet"
        disabled={busy}
        onClick={() =>
          void run(async () => {
            await api(base + '/remove', { account: row.id })
            setMembers((prev) => prev.filter((m) => m.id !== row.id))
          })
        }
      >
        移除 {row.display}
      </button>
    )
  }
  const feedback = (
    <>
      {error && (
        <p role="alert" className="error">
          {error}
        </p>
      )}
      {note && <p role="status">{note}</p>}
    </>
  )
  if (invite)
    return (
      <section className="settings-panel">
        <h2>工作区邀请</h2>
        <button
          className="primary"
          disabled={busy}
          onClick={() =>
            void run(async () => {
              await api('/workspaces/join', { token: invite })
              location.assign('/')
            })
          }
        >
          接受邀请
        </button>
        {feedback}
      </section>
    )
  if (membersOnly)
    return (
      <>
        <section className="settings-panel">
          <h3>邀请工作区成员</h3>
          {owner && !workspace.personal ? (
            <form
              className="settings-actions"
              onSubmit={(e) => {
                e.preventDefault()
                const values = Object.fromEntries(new FormData(e.currentTarget))
                void run(async () => {
                  setUrl((await api<{ url: string }>(base + '/invite', values)).url)
                })
              }}
            >
              <label>
                受邀邮箱
                <input name="email" type="email" placeholder="添加电子邮件（可选）" maxLength={254} />
              </label>
              <label>
                邀请角色
                <select name="role">
                  <option value="editor">编辑者</option>
                  <option value="viewer">查看者</option>
                </select>
              </label>
              <button className="primary" disabled={busy}>
                生成邀请链接
              </button>
            </form>
          ) : (
            <p>{workspace.personal ? '创建协作工作区后即可邀请成员。' : '由工作区所有者管理邀请。'}</p>
          )}
          {url && (
            <label>
              邀请链接 · 24 小时有效
              <input readOnly value={url} />
              <button
                onClick={() =>
                  void run(async () => {
                    await navigator.clipboard.writeText(url)
                    setNote('已复制')
                  })
                }
              >
                复制链接
              </button>
            </label>
          )}
        </section>
        <h3>{owner ? '管理成员' : '我的成员信息'}</h3>
        {['协作者', '查看者'].map((group) => {
          const rows = roster.filter((row) => (row.role === 'viewer') === (group === '查看者'))
          return (
            <section className="settings-panel" key={group}>
              <h3>
                {group} <small>{rows.length}</small>
              </h3>
              {compact ? (
                <div className="member-cards">
                  {rows.map((row) => (
                    <article key={row.id}>
                      <strong>
                        {row.display}
                        {row.id === account.id ? '（你）' : ''}
                      </strong>
                      <small>{row.email}</small>
                      <p>{titles[row.role]} · 活跃</p>
                      {typeof row.usage === 'number' && <small>总使用量：{row.usage} 积分</small>}
                      {owner && row.id !== account.id && memberAction(row)}
                    </article>
                  ))}
                  {!rows.length && <p>暂无成员</p>}
                </div>
              ) : (
                <div className="settings-table-scroll">
                  <table>
                    <thead>
                      <tr>
                        {['用户', '工作区角色', '状态', '总使用量', '加入日期', '操作'].map((col) => (
                          <th key={col}>{col}</th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {rows.map((row) => (
                        <tr key={row.id}>
                          <td>
                            {row.display}
                            {row.id === account.id ? '（你）' : ''}
                            <small>{row.email}</small>
                          </td>
                          <td>{titles[row.role]}</td>
                          <td>活跃</td>
                          <td>{row.usage === undefined ? '—' : row.usage + ' 积分'}</td>
                          <td>{row.joined ? new Date(row.joined).toLocaleDateString('zh-CN') : '—'}</td>
                          <td>{memberAction(row)}</td>
                        </tr>
                      ))}
                      {!rows.length && (
                        <tr>
                          <td colSpan={6}>暂无成员</td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          )
        })}
        {feedback}
      </>
    )
  return (
    <>
      <form
        onSubmit={(e) => {
          e.preventDefault()
          void run(async () => {
            await api(base + '/rename', { name, description, avatar })
            location.reload()
          })
        }}
      >
        <section className="settings-panel account-details workspace-details">
          <AccountRow title="头像" hint="为你的工作区设置头像。">
            <label className="avatar-upload">
              <span className="account-avatar">
                {avatar ? <img src={avatar} alt="" /> : workspace.name[0]}
              </span>
              <input
                aria-label="工作区头像"
                type="file"
                accept="image/png,image/jpeg,image/webp"
                disabled={!owner || busy}
                onChange={(e) => {
                  const file = e.target.files?.[0]
                  e.target.value = ''
                  if (file) void run(async () => setAvatar(await avatarData(file)))
                }}
              />
            </label>
          </AccountRow>
          <AccountRow title="名称" hint="你的完整工作区名称。">
            <input
              aria-label="工作区名称"
              value={name}
              onChange={(e) => setName(e.target.value)}
              required
              maxLength={100}
              disabled={!owner}
            />
            <small>{name.length} / 100 字符</small>
          </AccountRow>
          <AccountRow title="描述" hint="关于你的工作区或团队的描述。">
            <textarea
              aria-label="描述"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              maxLength={500}
              disabled={!owner}
            />
            <small>{description.length} / 500 字符</small>
          </AccountRow>
        </section>
        <div className="workspace-save">
          <button
            className="quiet"
            type="button"
            disabled={!changed || busy}
            onClick={() => {
              setName(workspace.name)
              setDescription(workspace.description ?? '')
              setAvatar(workspace.avatar ?? null)
            }}
          >
            取消
          </button>
          <button className="primary" disabled={!owner || !name.trim() || !changed || busy}>
            更新
          </button>
        </div>
      </form>
      <details className="workspace-create">
        <summary>创建工作区</summary>
        <form
          className="settings-actions"
          onSubmit={(e) => {
            e.preventDefault()
            const data = Object.fromEntries(new FormData(e.currentTarget))
            void run(async () => {
              await api('/workspaces', data)
              location.reload()
            })
          }}
        >
          <label>
            新工作区名称
            <input name="name" required maxLength={100} />
          </label>
          <button className="primary" disabled={busy}>
            创建工作区
          </button>
        </form>
      </details>
      {feedback}
    </>
  )
}
