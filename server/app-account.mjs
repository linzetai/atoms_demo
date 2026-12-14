import {setupGuestUsage,clientAddress,networkKey,guestStatus} from './guest-policy.mjs'
import {dayStart} from './model-catalog.mjs'
import {randomUUID} from 'node:crypto'
import {digest} from './accounts.mjs'
import {failure} from './http.mjs'
import {appVersion} from './private-data.mjs'
import {manifest} from './artifacts.mjs'
import {createModelGateway} from './app-backend.mjs'
import {createBackendRuntime} from './backend-runtime.mjs'

const dayFor = now => Math.floor((now+8*3600000)/86400000)

export function registerAppAccount(app,{db,runs,preview,config,credits,override}) {
  const runtime = override?.appRuntime ?? createBackendRuntime({image:config.image})
  const model = override?.appModel ?? createModelGateway(db,config)
  const quotes = new Map()
  setupGuestUsage(db)
  // A restart interrupts workers. Never bill abandoned reservations.
  db.run("UPDATE credit_uses SET state='released',settled=? WHERE kind IN ('app_ai','sdk_model') AND state='reserved'",Date.now())
  app.post('/api/app-account/:scope/:key',async (request,reply) => {
    const version = appVersion(request,db,runs,preview)
    const {backend,accountNames} = await manifest(runs,version)
    if (!accountNames?.length && !backend?.metered?.length) throw failure(404,'应用未接入 Forma 账户')
    const {action,operation,input,token} = request.body ?? {}
    const loggedIn = !!request.account
    const visitor = digest(request.guest)
    const now = Date.now()
    const day = dayFor(now)
    const guestAllowance=backend?.guestDaily??0
    const networkDaily = backend?.networkDaily ?? 0
    const network = !loggedIn && guestAllowance && networkDaily
      ? networkKey(db,day,version.project,clientAddress(request,config)) : null
    const allowance = () => guestStatus(db,version.project,day,visitor,network,guestAllowance,networkDaily)
    const prices=backend?.prices??{}
    const selected=operation??backend?.metered?.[0]
    const cost=Object.hasOwn(prices,selected)?prices[selected]:0
    const status = {loggedIn,display:request.account?.display ?? '',cost,prices,guestDaily:guestAllowance,
      networkDaily,...(loggedIn ? {freeRemaining:0} : allowance()),available:loggedIn ? credits.accountBalance(request) : 0}
    if (action === 'status') return status
    if (!backend?.metered?.includes(operation)) throw failure(400,'应用未声明此计费操作')
    if(runs.paused(version.project,'function/'+operation))throw failure(409,'开发者已暂停此云函数')
    const plan=config.catalog.resolve(version.project)
    const binding = digest(JSON.stringify([request.owner,request.session,version.id,operation,input,day,network,status.cost,backend.updated,plan.revision]))
    if (action === 'quote') {
      if (!loggedIn && !status.freeRemaining) throw failure(401,status.guestReason)
      if (loggedIn && status.available < status.cost) throw failure(402,'Forma 个人积分不足')
      for (const [key,item] of quotes) if (item.until < now) quotes.delete(key)
      if (quotes.size >= 2000) throw failure(429,'请求过多，请稍后重试')
      const id = randomUUID()
      quotes.set(id,{binding,until:now+120000})
      return {token:id,cost:loggedIn ? status.cost : 0}
    }
    const quote = quotes.get(token)
    if (action !== 'invoke' || !quote || quote.until < now || quote.binding !== binding)
      throw failure(409,'确认已过期或已使用，请重新发起')
    quotes.delete(token)
    db.tx(()=>{
      if (loggedIn) return cost&&credits.reserve(request,{id:version.project},'app_ai',token,null,cost)
      const check = allowance()
      if (!check.freeRemaining) throw failure(429,check.guestReason)
      db.run('DELETE FROM app_free_uses WHERE day<?',day-1)
      db.run("INSERT INTO app_free_uses(id,day,project,visitor,state,created,network) VALUES(?,?,?,?,'reserved',?,?)",token,day,version.project,visitor,now,network)
    })
    const controller = new AbortController()
    const abort = () => controller.abort()
    reply.raw.once('close',abort)
    let modelError
    let answered = false
    let success = false
    try {
      const result = await runtime.run({dir:runs.sourceDir(version.source),action:operation,input,signal:controller.signal,
        async model(messages,signal) {
          if(plan.enabled){
            const maximum=Math.ceil((Buffer.byteLength(JSON.stringify(messages))+256)*Math.max(plan.rates.input,plan.rates.read,plan.rates.write)+700*plan.rates.output)/1e6
            try{credits.reserveModel(version.project,token,plan.limit,maximum,dayStart())}
            catch(error){modelError=error;throw error}
          }
          const text = await model(version.project,messages,signal,{plan,
            id:token,version:version.id,operation,environment:request.params.scope==='apps'?'live':'preview'
          })
          answered = !!text?.trim()
          return text
        }})
      if (!answered || controller.signal.aborted || result == null || result === '' || result.error)
        throw failure(502,'解读未完成')
      success = true
      return {result}
    } catch (error) {
      if(modelError)throw modelError
      if ([400,404,429].includes(error.statusCode)) throw error
      throw failure(424,'AI 解读暂时不可用，未扣积分或免费次数，请重试')
    } finally {
      reply.raw.off('close',abort)
      credits.settleApplication(token,success,request.params.scope==='apps',operation,plan.share)
      if (!loggedIn && success) db.run("UPDATE app_free_uses SET state='charged' WHERE id=?",token)
      else if(!loggedIn)db.run('DELETE FROM app_free_uses WHERE id=?',token)
    }
  })
}
