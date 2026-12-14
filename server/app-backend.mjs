import {measure} from './model-catalog.mjs'
import {httpEntry} from './packages.mjs'
import {randomUUID} from 'node:crypto'
import {createBackendRuntime} from './backend-runtime.mjs'
import {failure} from './http.mjs'

const maxProjectCallsPerMinute = 36
const chatRoles = new Set(['system', 'user', 'assistant'])
const knownErrors = new Set([400, 404, 429, 500, 502, 503, 504])

function readMessages(messages) {
  if (!Array.isArray(messages) || !messages.length || messages.length > 8 ||
      messages.some(item => !chatRoles.has(item?.role) || typeof item.content !== 'string' || !item.content.trim()) ||
      !messages.some(item => item.role === 'user') || Buffer.byteLength(JSON.stringify(messages)) > 16_000) {
    throw failure(400, '模型消息格式无效或内容过长')
  }
  return messages.map(({role, content}) => ({role, content}))
}

export function createModelGateway(db, config) {
  db.run('CREATE TABLE IF NOT EXISTS app_model_daily (day INTEGER NOT NULL, scope TEXT NOT NULL, used INTEGER NOT NULL, PRIMARY KEY(day, scope))')
  const dailyLimit = Number.isSafeInteger(config.appModelLimit) && config.appModelLimit >= 0 ? config.appModelLimit : 120
  const projectLimit = Number.isSafeInteger(config.appModelProjectLimit) && config.appModelProjectLimit >= 0 ? config.appModelProjectLimit : 48
  const charge = project => db.tx(() => {
    const day = Math.floor(Date.now() / 86_400_000)
    const projectScope = 'project/' + project
    const read = scope => db.get('SELECT used FROM app_model_daily WHERE day=? AND scope=?', day, scope)?.used ?? 0
    if (read('global') >= dailyLimit || read(projectScope) >= projectLimit) {
      throw failure(429, '应用今日的模型调用额度已用完')
    }
    db.run('DELETE FROM app_model_daily WHERE day<?', day - 1)
    for (const scope of ['global', projectScope]) {
      db.run('INSERT INTO app_model_daily (day, scope, used) VALUES (?, ?, 1) ON CONFLICT(day, scope) DO UPDATE SET used=used+1', day, scope)
    }
  })
  return async (project, input, signal, usage) => {
    const messages = readMessages(input)
    const plan=usage?.plan??config.catalog?.resolve(project)??{...config,model:config.modelId}
    if (!plan.apiKey) throw failure(503, '服务端模型暂未配置')
    let url
    try {
      url = new URL(plan.baseUrl ?? 'https://api.deepseek.com')
      if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash) throw new Error()
      url.pathname = url.pathname.replace(/\/+$/, '') + '/chat/completions'
    } catch {
      throw failure(503, '服务端模型地址无效')
    }
    signal?.throwIfAborted()
    charge(project)
    const body = {model: plan.model ?? 'deepseek-v4-pro', messages, max_tokens: 700, stream: false}
    if (url.hostname === 'api.deepseek.com') body.thinking = {type: 'disabled'}
    const deadline = AbortSignal.timeout(22_000)
    const requestSignal = signal ? AbortSignal.any([signal, deadline]) : deadline
    let response
    let result
    try {
      response = await fetch(url, {
        method: 'POST',
        headers: {'content-type': 'application/json', authorization: 'Bearer ' + plan.apiKey},
        body: JSON.stringify(body),
        redirect: 'error',
        signal: requestSignal
      })
      if (response.ok) result = await response.json()
      else await response.body?.cancel()
    } catch {
      throw deadline.aborted ? failure(504, '模型响应超时，请重试') : failure(502, '连接模型服务失败，请重试')
    }
    if (response.status === 429) throw failure(429, '模型服务繁忙，请稍后重试')
    const text = result?.choices?.[0]?.message?.content
    if (!response.ok || typeof text !== 'string' || !text.trim() || text.length > 10_000) {
      throw failure(502, '模型未返回有效解读，请重试')
    }
    if (usage && plan.rates) {
      const bill=measure(result.usage??{},plan.rates)
      db.run('INSERT INTO app_model_usage VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)',
        usage.id,project,usage.version,usage.environment,usage.operation,body.model,
        bill?.prompt??null,bill?.completion??null,bill?.total??null,bill?.micros??null,Date.now(),
        plan.revision,plan.provider,bill?.counts.read??null,bill?.counts.write??null,JSON.stringify(plan.rates))
    }
    return text.trim()
  }
}

export function registerAppBackend(app, {db, runs, config, rootFor, manifest, cors}) {
  const runtime = createBackendRuntime({image: config.image})
  const callModel = createModelGateway(db, config)
  let minute = -1
  const minuteCounts = new Map()
  function limit(version) {
    const now = Math.floor(Date.now() / 60_000)
    if (minute !== now) {
      minuteCounts.clear()
      minute = now
    }
    const count = minuteCounts.get(version.project) ?? 0
    if (count >= maxProjectCallsPerMinute) throw failure(429,'应用请求过于频繁，请稍后重试')
    minuteCounts.set(version.project,count + 1)
  }
  for (const [scope,base] of [['apps','/apps/:key'],['preview','/preview/:key/:ticket']]) {
    for (const suffix of ['/api','/api/*']) {
      const url = base+suffix
      app.options(url,cors)
      app.route({method:['GET','POST','PUT','DELETE','PATCH'],url,bodyLimit:128*1024,async handler(request,reply) {
        reply.header('Cache-Control','no-store')
        const {key,ticket} = request.params
        const version = rootFor(scope,key,ticket)
        if (!version || (await manifest(runs,version)).backend) throw failure(404,'接口不存在')
        const dir = runs.sourceDir(version.source)
        const entry = await httpEntry(dir)
        if (!entry) throw failure(404,'接口不存在')
        limit(version)
        const path = request.url.slice(request.url.indexOf('/api',scope === 'preview' ? 9 : 6))
        const json = request.headers['content-type']?.startsWith('application/json')
        const body = json ? JSON.stringify(request.body) : request.body
        const http = {method:request.method,path,body,contentType:json ? 'application/json' : 'text/plain'}
        const result = await runtime.http({dir,entry,http,signal:AbortSignal.timeout(30_000)})
        if (!Number.isInteger(result?.status) || result.status < 200 || result.status > 599 || typeof result.body !== 'string')
          throw failure(502,'接口响应无效')
        return reply.code(result.status).type(result.json === true ? 'application/json' : 'text/plain; charset=utf-8').send(result.body)
      }})
    }
  }
  const invoke = scope => async (request, reply) => {
    reply.header('Cache-Control', 'no-store')
    const {key, ticket, action} = request.params
    const version = rootFor(scope, key, ticket)
    const spec = (await manifest(runs, version)).backend
    if (!version || !spec?.actions.includes(action)) return reply.code(404).send({error: '后端函数不存在'})
    if (runs.paused?.(version.project,'function/'+action)) return reply.code(409).send({error:'开发者已暂停此云函数'})
    if (spec.metered?.includes(action)) return reply.code(403).send({error:'请在 Forma 中确认本次解读'})
    if (request.body == null || !Object.hasOwn(request.body, 'input')) {
      return reply.code(400).send({error: '请求缺少 input'})
    }
    limit(version)

    const controller = new AbortController()
    const abort = () => controller.abort()
    reply.raw.once('close', abort)
    try {
      const result = await runtime.run({
        dir: runs.sourceDir(version.source),
        action,
        input: request.body.input,
        model: spec.model && !spec.metered?.length ? (messages, signal) => {
          const plan=config.catalog?.resolve(version.project)
          if(plan?.enabled)throw failure(403,'请通过 Forma 调用')
          return callModel(version.project, messages, signal,{plan,
          id:randomUUID(),version:version.id,environment:scope==='apps'?'live':'preview',operation:action
        })} : undefined,
        signal: controller.signal
      })
      return {result}
    } catch (error) {
      const status = knownErrors.has(error?.statusCode) ? error.statusCode : 502
      return reply.code(status).send({error: error?.statusCode === status ? error.message : '应用后端运行失败，请重试'})
    } finally {
      reply.raw.off('close', abort)
    }
  }
  const preview = '/preview/:key/:ticket/_backend/:action'
  const live = '/apps/:key/_backend/:action'
  app.options(preview, cors)
  app.options(live, cors)
  app.post(preview, invoke('preview'))
  app.post(live, invoke('apps'))
}
