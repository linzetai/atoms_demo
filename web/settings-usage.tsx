import { useEffect, useState } from 'react'
import {GitHubConnector} from './github-connector'
import { useCompact } from './mobile'
import { api, type Home, type Workspace } from './api'
import { Cloud, Database, Folder, HardDrive } from 'lucide-react'

const providers = [
  ['GitHub', '管理代码仓库并协作开发项目。', 'github'],
  ['Supabase', '管理数据库和后端服务。', 'supabase'],
  ['Stripe', '在应用中处理支付和账单。', 'stripe'],
  ['Google Analytics 4', '分析网站流量和用户行为。', 'googleanalytics'],
  ['Google Search Console', '监控搜索表现和索引情况。', 'googlesearchconsole'],
  ['Google Ads', '管理广告投放与转化。', 'googleads'],
  ['Asana', '访问团队项目、任务和工作流程。', 'asana'],
  ['Box', '访问企业文件和文件夹。', 'box'],
  ['Dropbox', '访问文件、文件夹及共享内容。', 'dropbox'],
  ['Todoist', '管理项目和团队待办。', 'todoist'],
  ['Linear', '关联团队的问题、项目和工作流程。', 'linear']
] as const
export function Connectors() {
  return (
    <section className="settings-panel provider-list" aria-label="连接器提供方">
      {providers.map(([name, hint, slug]) => (
        <article key={name}>
          <span className="provider-icon">
            <img width={20} height={20} src={'/providers/'+slug+'.png'} alt=""/>
          </span>
          <div>
            <h3>{name}</h3>
            <p>{hint}</p>
          </div>
          <div className="provider-action">{slug === 'github' ? <GitHubConnector/> : <button className="quiet" disabled>待接入</button>}</div>
        </article>
      ))}
    </section>
  )
}
export function CloudSettings() {
  const [view, setView] = useState('')
  return (
    <>
      <div className="cloud-actions">
        {['交易', '发票'].map((label) => (
          <button
            key={label}
            className="text-action"
            aria-pressed={view === label}
            onClick={() => setView(view === label ? '' : label)}
          >
            {label}
          </button>
        ))}
      </div>
      {view && (
        <section className="settings-panel">
          <h3>{view}</h3>
          <p>暂无{view}记录</p>
        </section>
      )}
      <section className="settings-panel cloud-balance">
        <h3>
          <Cloud size={20} /> 充值余额
        </h3>
        <strong>未开通</strong>
        <p>当前工作区尚未开通独立云钱包。</p>
        <button className="quiet" disabled>
          充值
        </button>
      </section>
      <section className="settings-panel">
        <h3>用量</h3>
        {(
          [
            [Cloud, '云', '算力与存储'],
            [Database, 'AI', '模型与智能体']
          ] as const
        ).map(([Icon, title, hint]) => (
          <div className="cloud-usage" key={title}>
            <h4>
              <Icon size={16} /> {title}
              <small>{hint}</small>
            </h4>
            <div>
              <span>
                总使用量<strong>—</strong>
              </span>
              <span>
                免费额度<strong>—</strong>
              </span>
            </div>
          </div>
        ))}
      </section>
      <section className="settings-panel">
        <h3>项目明细</h3>
        <p>暂无云服务账单</p>
      </section>
    </>
  )
}
export function Billing({ credits }: { credits: Home['credits'] }) {
  const [tab, setTab] = useState('计划')
  const [payments, setPayments] = useState<{ expires: number }[]>()
  const [error, setError] = useState('')
  useEffect(() => {
    if (tab === '支付')
      void api<{ expires: number }[]>('/credits/payments')
        .then(setPayments)
        .catch((e) => setError(e.message))
  }, [tab])
  const pro = credits.plan === 'pro'
  const total = Number((credits.allowances.free + (pro ? credits.allowances.pro : 0)+(credits.development??0)).toFixed(6))
  return (
    <>
      <section className="settings-panel balance-card">
        <h3>
          剩余积分 <small>{pro ? 'Pro' : 'Free'}</small>
        </h3>
        <strong>
          {credits.available} / {total}
        </strong>
        <progress aria-label="剩余积分" value={credits.available} max={total} />
        <p>
          免费积分 {credits.free} / {credits.allowances.free}
          {credits.development ? ' · 可用开发积分 '+credits.development : ''}
          {pro ? ' · Pro 至 ' + new Date(credits.expires!).toLocaleDateString('zh-CN') : ''}
        </p>
      </section>
      <div className="pill-tabs" role="tablist" aria-label="账单">
        {['计划', '支付'].map((name) => (
          <button
            key={name}
            role="tab"
            aria-selected={tab === name}
            aria-pressed={tab === name}
            onClick={() => setTab(name)}
          >
            {name}
          </button>
        ))}
      </div>
      {tab === '计划' ? (
        <div className="usage-cards">
          {(['Free', 'Pro'] as const).map((plan) => (
            <section className="settings-panel plan-option" key={plan}>
              <h2>{plan}</h2>
              <strong>{plan === 'Free' ? credits.allowances.free : credits.allowances.pro} 积分</strong>
              <p>
                {plan === 'Free' ? '注册后领取，可用于构建和修改项目。' : '兑换后 30 天有效，包含赛马模式。'}
              </p>
              {(plan === 'Pro') === pro ? (
                <span>当前套餐</span>
              ) : plan === 'Pro' ? (
                <a className="primary" href="#redeem">
                  兑换 Pro
                </a>
              ) : (
                <span>基础权益已包含</span>
              )}
            </section>
          ))}
        </div>
      ) : (
        <section className="settings-panel">
          <h3>支付记录</h3>
          {error ? (
            <p role="alert">{error}</p>
          ) : !payments ? (
            <p role="status">正在读取…</p>
          ) : payments.length ? (
            payments.map((p) => (
              <p key={p.expires}>Pro 兑换 · 有效期至 {new Date(p.expires).toLocaleDateString('zh-CN')}</p>
            ))
          ) : (
            <p>暂无支付或兑换记录</p>
          )}
        </section>
      )}
    </>
  )
}
type StorageProject = {
  id: string
  title: string
  bytes: number
  files: number
  updated: number
  workspace_name: string
}
type Storage = {
  bytes: number
  snapshots: number
  projects: StorageProject[]
  entries: { version: string; path: string; kind: string; bytes: number }[]
}
export function StorageDetails() {
  const compact = useCompact()
  const [spaces, setSpaces] = useState<Workspace[]>([])
  const [workspace, setWorkspace] = useState('all')
  const [project, setProject] = useState('')
  const [search, setSearch] = useState('')
  const [page, setPage] = useState(0)
  const [perPage, setPerPage] = useState(5)
  const [usage, setUsage] = useState<Storage>()
  const [error, setError] = useState('')
  useEffect(() => {
    void api<Workspace[]>('/workspaces')
      .then(setSpaces)
      .catch((e) => setError(e.message))
  }, [])
  useEffect(() => {
    let active = true
    setUsage(undefined)
    setError('')
    setPage(0)
    const params = new URLSearchParams({ workspace })
    if (project) params.set('project', project)
    void api<Storage>('/workspace-storage?' + params)
      .then((value) => {
        if (active) setUsage(value)
      })
      .catch((e) => {
        if (active) setError(e.message)
      })
    return () => {
      active = false
    }
  }, [workspace, project])
  const projects = usage?.projects.filter((p) => p.title.toLowerCase().includes(search.toLowerCase()))
  const count = (project ? usage?.entries.length : projects?.length) ?? 0
  const start = page * perPage
  const visibleProjects = projects?.slice(start, start + perPage)
  return (
    <>
      <section className="settings-panel">
        <h3>
          <HardDrive size={18} /> 存储
        </h3>
        {usage ? (
          <>
            <p>
              {(usage.bytes / 1048576).toFixed(2)} MB · {usage.snapshots} 个版本
            </p>
            <div className="disk-breakdown" aria-label="项目存储占比">
              {usage.projects
                .filter((p) => p.bytes > 0)
                .map((p, i) => (
                  <span
                    key={p.id}
                    title={p.title}
                    style={{ width: (100 * p.bytes) / usage.bytes + '%', opacity: 1 - (i % 4) * 0.17 }}
                  />
                ))}
            </div>
          </>
        ) : (
          <p role={error ? 'alert' : 'status'}>{error || '正在读取存储用量…'}</p>
        )}
      </section>
      <div className="usage-toolbar">
        <select
          aria-label="工作区"
          value={workspace}
          onChange={(e) => {
            setWorkspace(e.target.value)
            setProject('')
          }}
        >
          <option value="all">所有工作区</option>
          {spaces.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}
            </option>
          ))}
        </select>
        <input
          aria-label="搜索项目"
          placeholder="搜索项目"
          value={search}
          onChange={(e) => {
            setSearch(e.target.value)
            setPage(0)
          }}
          hidden={!!project}
        />
      </div>
      <section className="settings-panel">
        <h3>
          <Folder size={17} /> {project ? usage?.projects[0]?.title || '文件' : '所有项目'}
        </h3>
        {project ? (
          <>
            <button className="quiet" onClick={() => setProject('')}>
              返回所有项目
            </button>
            <div className="settings-table-scroll">
              <table>
                <thead>
                  <tr>
                    <th>文件</th>
                    <th>类型</th>
                    <th>大小</th>
                  </tr>
                </thead>
                <tbody>
                  {usage?.entries.slice(start, start + perPage).map((f) => (
                    <tr key={f.version + f.kind + f.path}>
                      <td>
                        {f.path}
                        <small>{f.version.slice(0, 8)}</small>
                      </td>
                      <td>{f.kind}</td>
                      <td>{f.bytes} B</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {usage && !usage.entries.length && <p>暂无文件</p>}
            </div>
          </>
        ) : compact ? (
          <div className="storage-projects">
            {visibleProjects?.map((p) => (
              <article key={p.id}>
                <Folder aria-hidden="true" />
                <div>
                  <a aria-label="前往项目" href={'/projects/' + p.id}>
                    <strong>{p.title}</strong> ↗
                  </a>
                  <small>工作区：{p.workspace_name}</small>
                  <small>大小：{(p.bytes / 1048576).toFixed(2)} MB</small>
                  <small>文件：{p.files}</small>
                  <small>占比：{usage?.bytes ? ((p.bytes * 100) / usage.bytes).toFixed(1) : 0}%</small>
                  <small>
                    最后修改时间：{p.updated ? new Date(p.updated).toLocaleDateString('zh-CN') : '—'}
                  </small>
                  <button className="quiet" onClick={() => setProject(p.id)}>
                    查看文件
                  </button>
                </div>
              </article>
            ))}
            {usage && !projects?.length && <p>暂无匹配项目</p>}
          </div>
        ) : (
          <div className="settings-table-scroll">
            <table>
              <thead>
                <tr>
                  {['项目', '大小', '占比', '文件', '更新时间', '操作'].map((c) => (
                    <th key={c}>{c}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {visibleProjects?.map((p) => (
                  <tr key={p.id}>
                    <td>
                      {p.title}
                      <small>{p.workspace_name}</small>
                    </td>
                    <td>{(p.bytes / 1048576).toFixed(2)} MB</td>
                    <td>{usage?.bytes ? ((100 * p.bytes) / usage.bytes).toFixed(1) : 0}%</td>
                    <td>{p.files}</td>
                    <td>{p.updated ? new Date(p.updated).toLocaleDateString('zh-CN') : '—'}</td>
                    <td>
                      <button onClick={() => setProject(p.id)}>查看文件</button>
                      <a href={'/projects/' + p.id}>前往项目</a>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {usage && !projects?.length && <p>暂无匹配项目</p>}
          </div>
        )}
        {count > 0 && (
          <div className="settings-pages">
            <label>
              每页行数{' '}
              <select
                value={perPage}
                onChange={(e) => {
                  setPerPage(Number(e.target.value))
                  setPage(0)
                }}
              >
                {[5, 10, 20].map((n) => (
                  <option key={n}>{n}</option>
                ))}
              </select>
            </label>
            <span>
              {start + 1}–{Math.min(start + perPage, count)} / {count}
            </span>
            <button disabled={!page} onClick={() => setPage(page - 1)}>
              上一页
            </button>
            <button disabled={start + perPage >= count} onClick={() => setPage(page + 1)}>
              下一页
            </button>
          </div>
        )}
      </section>
    </>
  )
}
