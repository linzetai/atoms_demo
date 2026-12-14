import {createEarnings} from './earnings.mjs'
import {digest, secret} from './accounts.mjs'
import {failure, input} from './http.mjs'

const round=n=>Math.round(n*1e6)/1e6
const allowances = {guest:8,free:20,pro:100}
const costs = {plan:1,revise:1,build:3,race:6}
const term = 30 * 86400_000

export function issueCode(db) {
  const code = secret()
  db.run('INSERT INTO redemption_codes(id,created) VALUES(?,?)',digest(code),Date.now())
  return code
}

export function createCredits(db) {
  const earnings=createEarnings(db)
  function balance(wallet, registered) {
    const now = Date.now()
    const grant = registered && db.get('SELECT id,expires FROM redemption_codes WHERE account=? AND expires>?',wallet,now)
    const used = db.get(`SELECT COALESCE(sum(free),0) AS free, COALESCE(sum(CASE WHEN grant_id=? THEN pro ELSE 0 END),0) AS pro,
      COALESCE(sum(CASE WHEN state='reserved' THEN free+pro ELSE 0 END),0) AS reserved FROM credit_uses
      WHERE wallet=? AND state IN ('reserved','charged')`,grant?.id ?? null,wallet)
    const development=registered?earnings.development(wallet):{spent:0,remaining:0}
    const free = Math.max(0,(registered ? allowances.free : allowances.guest) - used.free + development.spent)
    const pro = grant ? Math.max(0,allowances.pro - used.pro) : 0
    return {plan:grant ? 'pro' : registered ? 'free' : 'guest', available:round(free + pro + development.remaining), development:development.remaining, free:round(free), pro:round(pro), reserved:round(used.reserved),
      expires:grant?.expires ?? null, grant:grant?.id ?? null}
  }
  const payer = (request, project) => {
    const workspace = project ? project.workspace && db.get('SELECT id,owner FROM workspaces WHERE id=?',project.workspace) : request.workspace
    return {wallet:workspace?.owner ?? request.owner, registered:!!workspace, workspace:workspace?.id ?? null}
  }
  function personal(request) {
    const wallet = request.account.id
    return {wallet,registered:true,workspace:db.get('SELECT id FROM workspaces WHERE owner=? AND personal=1',wallet).id}
  }
  function accountBalance(request) {
    const {free,pro}=balance(request.account.id,true)
    return round(free+pro)
  }
  function summary(request, project) {
    const {wallet,registered} = payer(request,project)
    const {grant: _grant, ...visible} = balance(wallet,registered)
    return {...visible, costs, allowances}
  }
  function reserve(request, project, action, id, run = id, appPrice) {
    const {wallet,registered,workspace} = action === 'app_ai' ? personal(request) : payer(request,project)
    const current = balance(wallet,registered)
    const price = ['app_ai','sdk_model'].includes(action) ? appPrice : costs[action]
    if(action==='sdk_model' ? !Number.isFinite(price)||price<=0 : !Number.isSafeInteger(price)||price<1||price>100)throw failure(400,'操作单价无效')
    if(action==='app_ai')current.available=round(current.available-current.development)
    if (current.available < price) throw failure(402,`本次需要 ${price} 积分，当前可用 ${current.available} 分。请在设置中查看套餐或兑换。`)
    const development = action==='app_ai'?0:Math.min(price,current.development)
    const pro = Math.min(price-development,current.pro)
    db.run(`INSERT INTO credit_uses(id,run,wallet,workspace,project,actor,kind,free,pro,grant_id,state,created)
      VALUES(?,?,?,?,?,?,?,?,?,?,'reserved',?)`,id,run,wallet,workspace,project.id,request.owner,action,round(price-pro),round(pro),current.grant,Date.now())
    if(development)db.run('INSERT INTO development_debits VALUES(?,?)',id,development)
  }
  function settleApplication(id,success,live,operation,share){
    db.tx(()=>{
      settleModel(id,success)
      const changed=settle(id,success)
      if(changed&&success&&live)earnings.allocate(id,operation,share)
    })
  }
  function reserveModel(project,id,limit,maximum,since) {
    return db.tx(()=>{
      const p=db.get('SELECT p.id,p.workspace,w.owner FROM projects p JOIN workspaces w ON w.id=p.workspace WHERE p.id=?',project)
      if(!p)throw failure(402,'请先为应用绑定开发者账户')
      const spent=db.get("SELECT coalesce(sum(free+pro),0) AS n FROM credit_uses WHERE project=? AND kind='sdk_model' AND state IN ('reserved','charged') AND created>=?",project,since).n
      if(round(spent+maximum)>limit)throw failure(429,'应用今日剩余模型预算不足')
      if(balance(p.owner,true).available<maximum)throw failure(402,'应用开发者可用积分不足')
      reserve({owner:p.owner},p,'sdk_model','model-'+id,null,maximum)
    })
  }
  function settleModel(token,success){
    const id='model-'+token
    const reserved=db.get("SELECT free,pro FROM credit_uses WHERE id=? AND state='reserved'",id)
    if(!reserved)return
    const usage=db.get('SELECT micros FROM app_model_usage WHERE id=?',token)
    if(!success||!usage?.micros)return settle(id,false)
    const amount=Math.min(round(reserved.free+reserved.pro),usage.micros/1e6)
    const development=Math.min(amount,db.get('SELECT amount FROM development_debits WHERE charge=?',id)?.amount??0)
    const pro=round(Math.min(amount-development,reserved.pro))
    if(development)db.run('UPDATE development_debits SET amount=? WHERE charge=?',development,id)
    db.run('UPDATE credit_uses SET free=?,pro=? WHERE id=?',round(amount-pro),pro,id)
    settle(id,true)
  }
  function settle(id, success) {
    return db.run("UPDATE credit_uses SET state=?,settled=? WHERE id=? AND state='reserved'",success ? 'charged' : 'released',Date.now(),id).changes
  }
  function mutation(request) {
    const key = request.headers['idempotency-key']
    if (key === undefined) return {}
    if (typeof key !== 'string' || !/^[\w-]{8,100}$/.test(key)) throw failure(400,'请求编号无效')
    const scope = request.routeOptions.url + ':' + (request.params.id ?? '') + ':' + (request.params.run ?? '') + ':' + (request.workspace?.id ?? '')
    const payload = digest(JSON.stringify(request.body ?? null))
    const previous = db.get('SELECT value,payload FROM mutation_keys WHERE actor=? AND scope=? AND id=?',request.owner,scope,key)
    if (previous && previous.payload !== payload) throw failure(409,'请求编号已用于其他内容')
    return {key,scope,payload,previous}
  }
  function replay(request) {
    const {previous} = mutation(request)
    return previous && JSON.parse(previous.value)
  }
  function once(request, work) {
    return db.tx(() => {
      const {key,scope,payload,previous} = mutation(request)
      if (previous) return JSON.parse(previous.value)
      const result = work()
      if (!key) return result
      db.run('INSERT INTO mutation_keys VALUES(?,?,?,?,?,?)',request.owner,scope,key,payload,JSON.stringify(result),Date.now())
      return result
    })
  }
  function register(app, requireAccount) {
    earnings.register(app,requireAccount,once)
    app.get('/api/credits',async request => summary(request))
    app.post('/api/credits/redeem',async request => {
      const account = requireAccount(request)
      const code = digest(input(request.body?.code,80))
      return db.tx(() => {
        const existing = db.get('SELECT account,expires FROM redemption_codes WHERE id=?',code)
        if (!existing || existing.account && existing.account !== account.id) throw failure(404,'兑换码无效或已使用')
        if (existing.account === account.id) return {expires:existing.expires}
        if (balance(account.id,true).plan === 'pro') throw failure(409,'请在现有 Pro 到期后再使用新兑换码')
        const expires = Date.now() + term
        db.run('UPDATE redemption_codes SET account=?,expires=? WHERE id=?',account.id,expires,code)
        return {expires}
      })
    })
    app.get('/api/credits/report',async request => {
      const account=requireAccount(request)
      const now=new Date()
      const today=Date.UTC(now.getUTCFullYear(),now.getUTCMonth(),now.getUTCDate())
      const period=request.query.period ?? 'month'
      const days={week:7,month:now.getUTCDate(),last30:30}[period]
      if (!Number.isInteger(days)) throw failure(400,'周期无效')
      const since=today-(days-1)*86400_000
      const rows=db.all(`SELECT strftime('%Y-%m-%d',u.created/1000,'unixepoch') AS day,
        u.workspace,w.name AS workspace_name,u.actor,a.display AS actor_name,u.project,p.title AS project_name,SUM(u.free+u.pro) AS amount
        FROM credit_uses u LEFT JOIN projects p ON p.id=u.project LEFT JOIN workspaces w ON w.id=u.workspace
        LEFT JOIN accounts a ON a.id=u.actor WHERE u.wallet=? AND u.state='charged' AND u.created>=?
        GROUP BY day,u.workspace,u.actor,u.project ORDER BY day`,account.id,since)
      return {since,days,rows}
    })
    app.get('/api/credits/payments',async request=>{
      const account=requireAccount(request)
      return db.all('SELECT expires FROM redemption_codes WHERE account=? ORDER BY expires DESC',account.id)
    })
    app.get('/api/credits/usage',async request => {
      const account = requireAccount(request)
      const {workspace,project,actor} = request.query
      return db.all(`SELECT u.id,u.run,u.workspace,u.project,u.actor,u.kind,u.state,u.free+u.pro AS amount,u.created,u.settled,
        w.name AS workspace_name,p.title AS project_name,a.display AS actor_name FROM credit_uses u
        LEFT JOIN projects p ON p.id=u.project LEFT JOIN accounts a ON a.id=u.actor LEFT JOIN workspaces w ON w.id=u.workspace
        WHERE u.wallet=? AND (? IS NULL OR u.workspace=?) AND (? IS NULL OR u.project=?) AND (? IS NULL OR u.actor=?)
        ORDER BY u.created DESC LIMIT 200`,account.id,workspace ?? null,workspace ?? null,project ?? null,project ?? null,actor ?? null,actor ?? null)
    })
  }
  return {summary,reserve,settle,reserveModel,settleApplication,once,replay,register,accountBalance}
}
