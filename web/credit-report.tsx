import { useEffect, useState } from 'react'
import { api, type Workspace } from './api'

type ReportRow = {
  day: string
  workspace: string | null
  actor: string
  actor_name: string | null
  project: string
  project_name: string | null
  amount: number
}
type Report = { since: number; days: number; rows: ReportRow[] }
export function CreditReport() {
  const [report, setReport] = useState<Report>()
  const [period, setPeriod] = useState('month')
  const [workspace, setWorkspace] = useState('')
  const [spaces, setSpaces] = useState<Workspace[]>([])
  const [refresh, setRefresh] = useState(0)
  const [group, setGroup] = useState<'actor' | 'project'>('actor')
  const [query, setQuery] = useState('')
  const [error, setError] = useState('')
  useEffect(() => {
    void api<Workspace[]>('/workspaces')
      .then(setSpaces)
      .catch((e) => setError(e.message))
  }, [])
  useEffect(() => {
    let active = true
    setReport(undefined)
    setError('')
    void api<Report>('/credits/report?period=' + period)
      .then((r) => {
        if (active) setReport(r)
      })
      .catch((e) => {
        if (active) setError(e.message)
      })
    return () => {
      active = false
    }
  }, [period, refresh])
  const days = Array.from({ length: report?.days ?? 0 }, (_, i) => ({
    date: new Date(report!.since + i * 86400000).toISOString().slice(0, 10),
    value: 0
  }))
  const grouped = new Map<string, { name: string; amount: number }>()
  let total = 0
  for (const row of report?.rows ?? []) {
    if (workspace && row.workspace !== workspace) continue
    total += row.amount
    const day = days.find((item) => item.date === row.day)
    if (day) day.value += row.amount
    const id = row[group],
      name = (group === 'actor' ? row.actor_name : row.project_name) || id
    grouped.set(id, { name, amount: (grouped.get(id)?.amount ?? 0) + row.amount })
  }
  total=Number(total.toFixed(6))
  for(const d of days)d.value=Number(d.value.toFixed(6))
  const filtered = [...grouped]
    .filter(([id, row]) => (id + row.name).toLowerCase().includes(query.toLowerCase()))
    .sort((a, b) => b[1].amount - a[1].amount)
  const max = Math.max(1, ...days.map((d) => d.value))
  const label = group === 'actor' ? '用户' : '项目'
  return (
    <section className="credit-report">
      <div className="usage-toolbar">
        <h3>积分使用情况</h3>
        <select aria-label="周期" value={period} onChange={(e) => setPeriod(e.target.value)}>
          <option value="month">本月</option>
          <option value="week">最近 7 天</option>
          <option value="last30">最近 30 天</option>
        </select>
        <select aria-label="统计工作区" value={workspace} onChange={(e) => setWorkspace(e.target.value)}>
          <option value="">所有工作区</option>
          {spaces.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}
            </option>
          ))}
        </select>
        <button className="text-action" disabled={!report && !error} onClick={() => setRefresh(refresh + 1)}>
          刷新
        </button>
      </div>
      {!report ? (
        <p role={error ? 'alert' : 'status'}>{error || '正在读取积分用量…'}</p>
      ) : (
        <>
          <div className="credit-chart">
            <div>
              <span>
                本周期总计<strong>{total} 积分</strong>
              </span>
              <span>
                平均每日使用量<strong>{Number((total / report.days).toFixed(2))} 积分</strong>
              </span>
              <small>
                {days[0].date} – {days.at(-1)?.date} · UTC
              </small>
            </div>
            <div className="usage-bars" role="img" aria-label={'每日消耗积分，共 ' + total + ' 积分'}>
              {days.map((d) => (
                <i
                  key={d.date}
                  title={d.date + ' · ' + d.value + ' 积分'}
                  style={{ height: Math.max(0.5, (d.value / max) * 100) + '%' }}
                />
              ))}
            </div>
            <div className="chart-axis">
              <span>{days[0].date.slice(5)}</span>
              <span>{days.at(-1)?.date.slice(5)}</span>
            </div>
            <small className="chart-key">消耗积分</small>
            <details>
              <summary>每日值</summary>
              {days.map((d) => (
                <p key={d.date}>
                  {d.date}　{d.value} 积分
                </p>
              ))}
            </details>
            <small>按 UTC 日期汇总已扣除的积分。</small>
          </div>
          <div className="pill-tabs" role="group" aria-label="使用量视图">
            {(['actor', 'project'] as const).map((g) => (
              <button
                key={g}
                aria-pressed={group === g}
                onClick={() => {
                  setGroup(g)
                  setQuery('')
                }}
              >
                {g === 'actor' ? '按用户' : '按项目'}
              </button>
            ))}
          </div>
          <div className="settings-panel">
            <input
              aria-label="按名称或 ID 搜索"
              placeholder={'搜索' + label + '…'}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
            <div className="settings-table-scroll">
              <table>
                <thead>
                  <tr>
                    <th>{label}</th>
                    <th>消耗积分 ↓</th>
                  </tr>
                </thead>
                <tbody>
                  {filtered.map(([id, row]) => (
                    <tr key={id}>
                      <td>
                        {row.name}
                        <small>{id}</small>
                      </td>
                      <td>{Number(row.amount.toFixed(6))}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {!filtered.length && <p>暂无匹配记录</p>}
            </div>
          </div>
        </>
      )}
    </section>
  )
}
