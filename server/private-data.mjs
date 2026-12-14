import {failure} from './http.mjs'
import {digest,checkViewSession} from './accounts.mjs'
import {manifest} from './artifacts.mjs'

export function appVersion(request,db,runs,preview) {
  checkViewSession(request)
  const {scope,key} = request.params
  const live = scope === 'apps'
  const version = live
    ? runs.version(db.get('SELECT published FROM projects WHERE slug=?',key)?.published ?? '')
    : scope === 'preview' && runs.version(key)
  if (!version || !live && !preview.check(version,request.body?.ticket)) throw failure(404,'应用不存在')
  if (request.body?.version && request.body.version !== version.id) throw failure(409,'应用已更新，请刷新页面')
  return version
}

export function registerPrivateData(app,db,runs,preview) {
  app.post('/api/app-data/:scope/:key',async request => {
    const body = request.body ?? {}
    const live = request.params.scope === 'apps'
    const version = appVersion(request,db,runs,preview)
    const {privateCollections,accountNames} = await manifest(runs,version)
    const {collection,action,id,fields} = body
    if (typeof collection !== 'string' || !Object.hasOwn(privateCollections,collection)) throw failure(404,'集合不存在')
    if (['create','update'].includes(action)&&runs.paused?.(version.project,'write/'+collection)) throw failure(409,'开发者已暂停写入此集合')
    const schema = privateCollections[collection]
    const account = accountNames?.includes(collection)
    if (account && !request.account) throw failure(401,'请使用 Forma 账号登录后再同步记录')
    const visitor = account ? 'account/'+request.account.id : request.guest
    const scopeKeys = [version.project,live ? 'live' : 'preview',collection,digest(visitor)]
    const where = 'project=? AND environment=? AND collection=? AND visitor=?'
    if (action === 'list') {
      return db.all('SELECT id,value FROM visitor_records WHERE '+where+' ORDER BY id',...scopeKeys)
        .map(row => ({...JSON.parse(row.value),id:row.id}))
    }
    if (action !== 'create' && (!Number.isSafeInteger(id) || id < 1)) throw failure(400,'记录编号无效')
    return db.tx(() => {
      if (action === 'delete') {
        if (!db.run('DELETE FROM visitor_records WHERE '+where+' AND id=?',...scopeKeys,id).changes) throw failure(404,'记录不存在')
        return {id}
      }
      if (!['create','update'].includes(action) || !fields || Array.isArray(fields) || typeof fields !== 'object' ||
        !Object.keys(fields).length || Object.entries(fields).some(([name,value]) =>
          !Object.hasOwn(schema,name) || typeof value !== schema[name] || (typeof value === 'number' && !Number.isFinite(value)) || String(value).length > (account ? 6000 : 500))) throw failure(400,'字段无效')
      if (action === 'update') {
        const row = db.get('SELECT value FROM visitor_records WHERE '+where+' AND id=?',...scopeKeys,id)
        if (!row) throw failure(404,'记录不存在')
        const updated = {...JSON.parse(row.value),...fields}
        db.run('UPDATE visitor_records SET value=? WHERE id=?',JSON.stringify(updated),id)
        return {...updated,id}
      }
      if (Object.keys(schema).length !== Object.keys(fields).length || typeof body.key !== 'string' || !/^[\w-]{8,80}$/.test(body.key)) throw failure(400,'提交字段不完整')
      const previous = db.get('SELECT id,value FROM visitor_records WHERE '+where+' AND nonce=?',...scopeKeys,body.key)
      if (previous) return {...JSON.parse(previous.value),id:previous.id}
      if (db.get('SELECT COUNT(*) AS n FROM visitor_records WHERE project=? AND environment=?',...scopeKeys.slice(0,2)).n >= 1000) throw failure(429,'记录数量已达上限')
      const inserted = db.run('INSERT INTO visitor_records(project,environment,collection,visitor,nonce,value) VALUES(?,?,?,?,?,?)',...scopeKeys,body.key,JSON.stringify(fields))
      return {...fields,id:inserted.lastInsertRowid}
    })
  })
}
