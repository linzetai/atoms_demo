import {readFileSync} from 'node:fs'
import {zipSync} from 'fflate'
import {failure} from './http.mjs'
import {manifest} from './artifacts.mjs'
import {createCatalog,dayStart} from './model-catalog.mjs'

export const sdkFiles = ['client.mjs','server.mjs','index.d.ts','SKILL.md'].map(file=>[
  'forma-sdk/'+file,readFileSync(new URL('./forma-sdk/'+file,import.meta.url))
])
export const sdkGuide = sdkFiles.at(-1)[1].toString('utf8')

const networkLimit=(db,project)=>db.get('SELECT networkDaily FROM app_guest_limits WHERE project=?',project)?.networkDaily??0

export function setupSDK(db,runs,config) {
  db.run(`CREATE TABLE IF NOT EXISTS app_settings(project TEXT PRIMARY KEY,model TEXT NOT NULL,
    enabled INTEGER NOT NULL, guestDaily INTEGER NOT NULL, dailyLimit REAL NOT NULL, accepted INTEGER NOT NULL,
    updated INTEGER NOT NULL,actor TEXT NOT NULL)`)
  db.run('CREATE TABLE IF NOT EXISTS app_guest_limits(project TEXT PRIMARY KEY,networkDaily INTEGER NOT NULL)')
  db.run(`CREATE TABLE IF NOT EXISTS app_prices(project TEXT NOT NULL,operation TEXT NOT NULL,
    price INTEGER NOT NULL CHECK(price BETWEEN 0 AND 100),PRIMARY KEY(project,operation))`)
  db.run(`CREATE TABLE IF NOT EXISTS app_model_usage(
    id TEXT PRIMARY KEY,project TEXT NOT NULL,version TEXT NOT NULL,environment TEXT NOT NULL,
    operation TEXT NOT NULL,model TEXT NOT NULL,prompt INTEGER,completion INTEGER,total INTEGER,
    micros INTEGER,created INTEGER NOT NULL,revision INTEGER NOT NULL,provider TEXT NOT NULL,
    cacheRead INTEGER,cacheWrite INTEGER,rates TEXT NOT NULL)`)
  db.run('CREATE INDEX IF NOT EXISTS app_usage_scope ON app_model_usage(project,created)')
  db.run(`CREATE TABLE IF NOT EXISTS app_restrictions(project TEXT NOT NULL,capability TEXT NOT NULL,
    actor TEXT NOT NULL,created INTEGER NOT NULL,PRIMARY KEY(project,capability))`)
  runs.paused=(project,capability)=>!!db.get('SELECT 1 FROM app_restrictions WHERE project=? AND capability=?',project,capability)
  const catalog=createCatalog(db,config)
  runs.appPricing=(project,spec)=>{
    if (!project || !spec?.model) return spec
    const prefs=db.get('SELECT * FROM app_settings WHERE project=?',project)
    const defaults=catalog.current()
    const metered=spec.metered?.length?spec.metered:(prefs||defaults.enabled?spec.actions:[])
    const prices=Object.fromEntries(metered.map(name=>[name,spec.metered?.includes(name)?defaults.legacyPrice??0:0]))
    for (const row of db.all('SELECT operation,price FROM app_prices WHERE project=?',project)) {
      if(metered.includes(row.operation))prices[row.operation]=row.price
    }
    return {...spec,metered,prices,networkDaily:networkLimit(db,project),guestDaily:prefs?.guestDaily??defaults.guestDaily??0,updated:prefs?.updated??0}
  }
  return catalog
}

export function registerSDK(app,{db,runs,project,config,credits}) {
  const {catalog}=config
  catalog.register(app)
  app.get('/api/forma-sdk.zip',async (_request,reply)=>reply.type('application/zip')
    .header('Content-Disposition','attachment; filename="forma-sdk.zip"')
    .send(Buffer.from(zipSync(Object.fromEntries(sdkFiles)))))
  async function definitions(p){
    const actions=new Map(),collections=new Set(),functions=new Set()
    for(const key of new Set([p.draft,p.published])){
      if(!key)continue
      const spec=await manifest(runs,runs.version(key))
      for(const name of Object.keys(spec.collections))collections.add(name+' · 表单')
      for(const name of Object.keys(spec.privateCollections))collections.add(name+(spec.accountNames.includes(name)?' · 登录用户私有':' · 访客私有'))
      const {backend}=spec
      if(!backend)continue
      for(const name of backend.actions)functions.add(name)
      if(!backend.model)continue
      for(const name of backend.metered?.length?backend.metered:backend.actions){
        const row=actions.get(name)??{name,draft:null,live:null}
        if(key===p.draft)row.draft=backend.prices?.[name]??0
        if(key===p.published)row.live=backend.prices?.[name]??0
        actions.set(name,row)
      }
    }
    return {actions:Array.from(actions.values()),collections:[...collections],functions:[...functions]}
  }
  app.get('/api/projects/:id/sdk',async request=>{
    const p=project(request,'viewer')
    const spec=await definitions(p)
    const c=catalog.current()
    const settings=db.get('SELECT model,enabled,guestDaily,dailyLimit,updated,accepted FROM app_settings WHERE project=?',p.id)??
      {model:c.defaultId,enabled:1,guestDaily:c.guestDaily??0,dailyLimit:c.dailyLimit??0,updated:0,accepted:0}
    settings.networkDaily=networkLimit(db,p.id)
    const spent=db.get("SELECT round(coalesce(sum(free+pro),0),6) AS n FROM credit_uses WHERE project=? AND kind='sdk_model' AND state IN ('reserved','charged') AND created>=?",p.id,dayStart()).n
    const rows=db.all(`SELECT m.environment,m.operation,m.model,m.provider,count(*) AS calls,count(m.total) AS measured,
        sum(m.prompt) AS prompt,sum(m.completion) AS completion,sum(m.total) AS tokens,
        sum(m.cacheRead) AS cacheRead,sum(m.cacheWrite) AS cacheWrite,
        sum(m.micros)/1000000.0 AS estimate,coalesce(sum(e.developer),0)/100.0 AS earnings,
        sum(CASE WHEN d.state='charged' THEN d.pro+d.free ELSE 0 END) AS cost,
        sum(CASE WHEN u.state='charged' THEN u.pro+u.free ELSE 0 END) AS charged
      FROM app_model_usage m LEFT JOIN credit_uses u ON u.id=m.id
      LEFT JOIN credit_uses d ON d.id='model-'||m.id LEFT JOIN app_earnings e ON e.charge=m.id
      WHERE m.project=? AND m.created>=? GROUP BY m.environment,m.operation,m.model,m.provider ORDER BY max(m.created) DESC`,p.id,Date.now()-30*86400000)
    const paused=db.all('SELECT capability FROM app_restrictions WHERE project=?',p.id).map(x=>x.capability)
    return {...spec,paused,rows,models:catalog.list(c),settings,share:c.share,billing:c.enabled,revision:c.revision,spent,
      available:credits.summary(request,p).available,registered:!!p.workspace}
  })
  app.post('/api/projects/:id/sdk/access',async request=>{
    const p=project(request,'owner')
    if(!p.workspace||!request.account)throw failure(403,'请先登录并将项目保存到工作区')
    const {capability,enabled}=request.body??{}
    const {functions,collections}=await definitions(p)
    const known=[...functions.map(name=>'function/'+name),...collections.map(row=>'write/'+row.split(' ')[0])]
    if(!known.includes(capability)||typeof enabled!=='boolean')throw failure(400,'功能名称无效')
    return db.tx(()=>{
      project(request,'owner')
      if(enabled)db.run('DELETE FROM app_restrictions WHERE project=? AND capability=?',p.id,capability)
      else db.run('INSERT OR IGNORE INTO app_restrictions VALUES(?,?,?,?)',p.id,capability,request.owner,Date.now())
      return {capability,enabled}
    })
  })
  app.post('/api/projects/:id/sdk',async request=>{
    const p=project(request,'owner')
    if(!p.workspace||!request.account)throw failure(403,'请先登录并将项目保存到工作区')
    const {prices,model,enabled,guestDaily,networkDaily,dailyLimit,updated,revision,accepted}=request.body??{}
    const {actions}=await definitions(p)
    const valid=(n,min,max)=>Number.isSafeInteger(n)&&n>=min&&n<=max
    if(!actions.length||!prices||Object.keys(prices).length!==actions.length||actions.some(({name})=>!valid(prices[name],0,100))||
      typeof enabled!=='boolean'||!valid(guestDaily,0,100)||
      (networkDaily!==undefined&&!valid(networkDaily,0,10000))||!Number.isFinite(dailyLimit)||dailyLimit<.01||dailyLimit>10000||
      Math.round(dailyLimit*100)/100!==dailyLimit)throw failure(400,'请检查各函数价格、访客额度和每日预算')
    return db.tx(()=>{
      const current=project(request,'owner')
      const c=catalog.current()
      const prior=db.get('SELECT updated FROM app_settings WHERE project=?',p.id)?.updated??0
      if(current.draft!==p.draft||current.published!==p.published||updated!==prior||revision!==c.revision)
        throw failure(409,'配置已更新，请刷新后设置')
      if(!catalog.list(c).some(m=>m.id===model))throw failure(400,'请选择可用模型')
      if(c.enabled&&enabled&&accepted!==true)throw failure(400,'请确认开发者计费')
      const now=Math.max(Date.now(),prior+1)
      db.run('INSERT OR REPLACE INTO app_settings VALUES(?,?,?,?,?,?,?,?)',p.id,model,+enabled,guestDaily,dailyLimit,
        Number(c.enabled&&enabled&&accepted===true),now,request.owner)
      if(networkDaily!==undefined)db.run('INSERT OR REPLACE INTO app_guest_limits(project,networkDaily) VALUES(?,?)',p.id,networkDaily)
      for(const {name} of actions)db.run('INSERT OR REPLACE INTO app_prices VALUES(?,?,?)',p.id,name,prices[name])
      return {updated:now}
    })
  })
}
