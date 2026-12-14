import {createHash, randomBytes, scrypt as derive, timingSafeEqual} from 'node:crypto'
import {promisify} from 'node:util'
import {failure, input} from './http.mjs'
import {clientAddress} from './guest-policy.mjs'
import {uuid} from './runs.mjs'

const scrypt = promisify(derive)
const day = 86_400_000
export const digest = token => createHash('sha256').update(token).digest('hex')
export const secret = () => randomBytes(32).toString('base64url')
const tokenPattern = /^[\w-]{43}$/
const guestPattern = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/

// The parent can bind requests to a specific session without passing identifiers to an app.
const sessionTag = session => digest('app-view/'+session)
export const viewSession = request => request.account ? sessionTag(request.session) : 'guest'

export function checkViewSession(request) {
  const expected = request.body?.sessionScope
  if (expected !== undefined && expected !== viewSession(request)) throw failure(412,'登录状态已变化，请刷新页面')
}

export function validateAvatar(avatar) {
  if (avatar !== null && (typeof avatar !== 'string' || avatar.length > 32000 || !/^data:image\/jpeg;base64,\/9j\/[A-Za-z0-9+/]+=*$/.test(avatar))) throw failure(400, '头像格式无效')
}

function address(raw) {
  const email = input(raw, 254).toLowerCase()
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw failure(400, '请输入有效邮箱')
  return email
}

function password(raw) {
  if (typeof raw !== 'string' || raw.length < 10 || raw.length > 128) throw failure(400, '密码长度应在 10 至 128 字符之间')
  return raw
}

export function registerAccounts(app, db, config) {
  const cookie = {path:'/api/', httpOnly:true, secure:config.platformOrigin.startsWith('https:'), sameSite:'strict'}
  let checking = 0
  async function hash(value, salt = randomBytes(16).toString('hex')) {
    if (checking >= 2) throw failure(429, '登录请求较多，请稍后重试')
    checking++
    try {
      const hash = await scrypt(value, salt, 32, {N:32768, r:8, p:3, maxmem:48 * 1024 * 1024})
      return salt + ':' + hash.toString('hex')
    } finally {
      checking--
    }
  }

  const attempts = new Map()
  const throttle = request => {
    const now = Date.now()
    for (const [key, item] of attempts) if (item.until <= now) attempts.delete(key)
    const key = clientAddress(request,config)
    const item = attempts.get(key) ?? {count:0, until: now + 60_000}
    if (item.count >= 12 || (attempts.size >= 4096 && !attempts.has(key))) throw failure(429, '尝试次数过多，请稍后重试')
    item.count++
    attempts.set(key, item)
  }
  const profile = id => db.get('SELECT id,email,display,theme,mode,avatar,public_profile,show_balance,completion_sound FROM accounts WHERE id=?', id)
  const personal = id => db.get('SELECT id,name FROM workspaces WHERE owner=? AND personal=1', id)
  const guestCount = guest => db.get('SELECT count(*) AS total FROM projects WHERE workspace IS NULL AND owner=?', guest).total

  app.addHook('onRequest', async (request, reply) => {
    if (!request.url.startsWith('/api/') || request.url === '/api/health') return
    reply.header('Cache-Control', 'no-store')
    if (!['GET','HEAD','OPTIONS'].includes(request.method) && request.headers.origin !== config.platformOrigin) {
      throw failure(403, '请求来源无效')
    }
    const saved = request.cookies.atoms
    request.guest = saved && guestPattern.test(saved) ? saved : uuid()
    if (saved !== request.guest) reply.setCookie('atoms', request.guest, {...cookie, maxAge:365 * 86400})
    const token = request.cookies.forma_session
    request.session = token && tokenPattern.test(token) ? digest(token) : null
    const row = request.session && db.get('SELECT account FROM sessions WHERE id=? AND expires>?', request.session, Date.now())
    request.account = row ? profile(row.account) : null
    request.workspace = row ? personal(row.account) : null
    request.owner = row ? row.account : request.guest
  })

  const requireAccount = request => {
    if (!request.account) throw failure(401, '请先登录')
    return request.account
  }
  const start = (request, reply, id) => {
    const token = secret()
    db.run('DELETE FROM sessions WHERE id=? OR expires<=?', request.session, Date.now())
    db.run('INSERT INTO sessions VALUES(?,?,?)', digest(token), id, Date.now() + 30 * day)
    reply.setCookie('forma_session', token, {...cookie,maxAge:30 * 86400})
    return {account:profile(id),sessionScope:sessionTag(digest(token))}
  }
  app.get('/api/session', async request => ({
    account:request.account, workspace:request.workspace, claimable: guestCount(request.guest)
  }))
  app.post('/api/session/register', async (request, reply) => {
    throttle(request)
    const email = address(request.body?.email)
    const display = input(request.body?.display, 64)
    const credential = await hash(password(request.body?.password))
    const recovery = secret()
    const id = uuid()
    db.tx(() => {
      if (db.get('SELECT id FROM accounts WHERE email=?', email)) throw failure(409, '邮箱已注册')
      db.run('INSERT INTO accounts(id,email,password,recovery,display) VALUES(?,?,?,?,?)', id,email,credential,digest(recovery),display)
      db.run('INSERT INTO workspaces(id,owner,name,personal) VALUES(?,?,?,1)', uuid(), id, '个人工作区')
    })
    return {...start(request, reply, id), recovery}
  })
  app.post('/api/session/login', async (request, reply) => {
    throttle(request)
    const email = address(request.body?.email)
    const row = db.get('SELECT id,password FROM accounts WHERE email=?', email)
    const check = await hash(password(request.body?.password), row?.password.split(':')[0])
    if (!row || !timingSafeEqual(Buffer.from(check), Buffer.from(row.password))) throw failure(401, '邮箱或密码有误')
    checkViewSession(request)
    return start(request, reply, row.id)
  })
  app.post('/api/session/reset', async (request, reply) => {
    throttle(request)
    const email = address(request.body?.email)
    const code = request.body?.recovery
    if (typeof code !== 'string' || !tokenPattern.test(code)) throw failure(400, '恢复码无效')
    const credential = await hash(password(request.body?.password))
    const next = secret()
    db.tx(() => {
      const account = db.get('SELECT id FROM accounts WHERE email=? AND recovery=?', email, digest(code))
      if (!account) throw failure(401, '邮箱或恢复码有误')
      db.run('UPDATE accounts SET password=?, recovery=? WHERE id=?', credential, digest(next), account.id)
      db.run('DELETE FROM sessions WHERE account=?', account.id)
    })
    reply.clearCookie('forma_session', cookie)
    return {recovery:next}
  })
  app.post('/api/session/logout', async (request, reply) => {
    checkViewSession(request)
    db.run('DELETE FROM sessions WHERE id=?', request.session)
    reply.clearCookie('forma_session', cookie)
    return {ok:true}
  })
  app.post('/api/account', async request => {
    const account = profile(requireAccount(request).id)
    const {theme=account.theme, mode=account.mode, display=account.display, avatar=account.avatar, public_profile=account.public_profile, show_balance=account.show_balance, completion_sound=account.completion_sound} = request.body ?? {}
    if (!['off','first','all'].includes(completion_sound) || !['system','light','dark'].includes(theme) || !['build','plan'].includes(mode) || ![0,1].includes(public_profile) || ![0,1].includes(show_balance)) throw failure(400, '偏好无效')
    validateAvatar(avatar)
    db.run('UPDATE accounts SET display=?,theme=?,mode=?,avatar=?,public_profile=?,show_balance=?,completion_sound=? WHERE id=?', input(display,64),theme,mode,avatar,public_profile,show_balance,completion_sound,account.id)
    return profile(account.id)
  })
  app.get('/api/profiles/:id', async request => {
    const person = db.get('SELECT display,avatar FROM accounts WHERE id=? AND (public_profile=1 OR id=?)',request.params.id,request.account?.id ?? null)
    if (!person) throw failure(404,'个人主页未公开')
    return person
  })
  app.post('/api/session/claim', async request => {
    const account = requireAccount(request)
    return db.tx(() => {
      const workspace = personal(account.id).id
      db.run('UPDATE folders SET scope=? WHERE scope=?',workspace,request.guest)
      const result = db.run('UPDATE projects SET owner=?,workspace=? WHERE owner=? AND workspace IS NULL',account.id,workspace,request.guest)
      db.run('INSERT OR IGNORE INTO favorites SELECT ?,project FROM favorites WHERE actor=?',account.id,request.guest)
      db.run('DELETE FROM favorites WHERE actor=?',request.guest)
      db.run('INSERT OR IGNORE INTO saved_examples SELECT ?,example FROM saved_examples WHERE actor=?',account.id,request.guest)
      db.run('DELETE FROM saved_examples WHERE actor=?',request.guest)
      return {claimed:result.changes}
    })
  })
  return {guestCount, requireAccount}
}
