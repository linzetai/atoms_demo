import {createCipheriv, createDecipheriv, randomBytes} from 'node:crypto'
import {readFileSync, writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {failure} from './http.mjs'

function repositoryName(value) {
  const name = typeof value === 'string' ? value.trim().replace(/^https:\/\/github\.com\//i, '').replace(/\/$/, '').replace(/\.git$/, '') : ''
  if (!/^[a-z0-9][a-z0-9-]{0,38}\/[a-z0-9_.-]{1,100}$/i.test(name) || /\/(\.|\.\.)$/.test(name)) {
    throw failure(400, '请输入 GitHub 仓库地址或 owner/repository')
  }
  return name
}

function encryptionKey(root) {
  const path = join(root, 'github-connector.key')
  try { return readFileSync(path) } catch (error) { if (error.code !== 'ENOENT') throw error }
  try { writeFileSync(path, randomBytes(32), {flag:'wx', mode:0o600}) }
  catch (error) { if (error.code !== 'EEXIST') throw error }
  return readFileSync(path)
}

function seal(key, scope, token) {
  if (!token) return null
  const iv = randomBytes(12)
  const cipher = createCipheriv('aes-256-gcm', key, iv)
  cipher.setAAD(Buffer.from(scope))
  const body = Buffer.concat([cipher.update(token, 'utf8'), cipher.final()])
  return Buffer.concat([iv, cipher.getAuthTag(), body]).toString('base64')
}

function unseal(key, scope, value) {
  if (!value) return ''
  const buffer = Buffer.from(value, 'base64')
  const cipher = createDecipheriv('aes-256-gcm', key, buffer.subarray(0,12))
  cipher.setAAD(Buffer.from(scope))
  cipher.setAuthTag(buffer.subarray(12,28))
  return Buffer.concat([cipher.update(buffer.subarray(28)), cipher.final()]).toString('utf8')
}

export function registerGitHub(app, db, config, requireAccount, send = fetch) {
  const key = encryptionKey(config.root)
  const scope = request => [requireAccount(request).id, request.workspace.id]
  const row = ids => db.get('SELECT * FROM github_connections WHERE account=? AND workspace=?', ...ids)
  const present = record => record ? {...JSON.parse(record.metadata), updated:record.updated} : null
  async function github(path, token, optional = false) {
    const headers = {'Accept':'application/vnd.github+json', 'User-Agent':'atoms-demo-connector'}
    if (token) headers.Authorization = 'Bearer ' + token
    let response
    try {
      response = await send('https://api.github.com/repos/' + path, {headers, redirect:'manual', signal:AbortSignal.timeout(12000)})
      if (response.ok) return await response.json()
    } catch { throw failure(424, '无法连接 GitHub，请稍后重试') }
    if (response.status === 404 && optional) return null
    if (response.status === 401) throw failure(422,'GitHub 令牌无效或已过期')
    if (response.status === 403 || response.status === 429) throw failure(424,'GitHub 拒绝访问，请检查令牌权限或稍后重试')
    if ([301, 302, 307, 308].includes(response.status)) throw failure(422,'仓库已迁移，请重新连接新地址')
    if (response.status === 404) throw failure(422,'找不到 GitHub 仓库，请核对地址和访问权限')
    throw failure(424, 'GitHub 服务暂时不可用')
  }
  function metadata(repo) {
    return {id:repo.id, name:repositoryName(repo.full_name), branch:repo.default_branch, description:repo.description || '',
      language:repo.language || '', private:!!repo.private}
  }
  const base = '/api/connectors/github'
  app.get(base, async request => ({repository:present(row(scope(request)))}))
  app.post(base + '/connect', async request => {
    const ids = scope(request)
    const name = repositoryName(request.body?.repository)
    const token = request.body?.token ?? ''
    if (typeof token !== 'string' || (token && !/^github_pat_[a-zA-Z0-9_]{15,250}$/.test(token))) throw failure(400,'请使用细粒度个人访问令牌')
    const previous = row(ids)
    const data = metadata(await github(name, token))
    if (row(ids)?.updated !== previous?.updated) throw failure(409,'连接已改变，请重试')
    const updated = Math.max(Date.now(), (previous?.updated ?? 0) + 1)
    db.run('INSERT INTO github_connections(account,workspace,metadata,credential,updated) VALUES(?,?,?,?,?) ON CONFLICT(account,workspace) DO UPDATE SET metadata=excluded.metadata,credential=excluded.credential,updated=excluded.updated',
      ...ids, JSON.stringify(data), seal(key, ids.join('/'), token), updated)
    return {repository:{...data,updated}}
  })
  for (const action of ['refresh','reference']) {
    app.post(base + '/' + action, async request => {
      const ids = scope(request)
      const current = row(ids)
      if (!current) throw failure(409,'请先在设置中连接 GitHub 仓库')
      const previous = present(current)
      const token = unseal(key, ids.join('/'), current.credential)
      const data = metadata(await github(previous.name, token))
      if (data.id !== previous.id) throw failure(409,'仓库身份已改变，请重新连接')
      const readme = action === 'reference' ? await github(data.name + '/readme', token, true) : null
      const updated = Math.max(Date.now(), current.updated + 1)
      if (!db.run('UPDATE github_connections SET metadata=?, updated=? WHERE account=? AND workspace=? AND updated=? AND metadata=?',
        JSON.stringify(data), updated, ...ids, current.updated,current.metadata).changes) throw failure(409,'连接已改变，请重试')
      const repository = {...data,updated}
      if (action === 'refresh') return {repository}
      const excerpt = readme?.encoding === 'base64' ? Buffer.from(readme.content,'base64').toString('utf8').slice(0,3200) : ''
      return {name:'GitHub · '+data.name, text:['仓库：https://github.com/'+data.name,'默认分支：'+data.branch,data.language,data.description,excerpt].filter(Boolean).join('\n')}
    })
  }
  app.post(base + '/disconnect', async request => {
    db.run('DELETE FROM github_connections WHERE account=? AND workspace=?', ...scope(request))
    return {repository:null}
  })
}
