import {createHmac,randomBytes} from 'node:crypto'
import {isIP,SocketAddress} from 'node:net'

function normalize(address) {
  if (isIP(address) !== 6) return address
  const ip = new SocketAddress({address,family:'ipv6'}).address
  return ip.startsWith('::ffff:') && isIP(ip.slice(7)) === 4 ? ip.slice(7) : ip
}

export function clientAddress(request,config) {
  const peer = normalize(request.raw.socket.remoteAddress ?? request.ip)
  // Our HTTPS edge is a single local Caddy proxy. Ignore earlier hops and direct clients' headers.
  if (config.platformOrigin.startsWith('https:') && (peer === '127.0.0.1' || peer === '::1')) {
    const last = request.headers['x-forwarded-for']?.split(',').at(-1).trim()
    if (last && isIP(last) && !last.includes('%')) return normalize(last)
  }
  return peer
}

export function setupGuestUsage(db) {
  db.run('CREATE TABLE IF NOT EXISTS app_free_uses (id TEXT PRIMARY KEY,day INTEGER,project TEXT,visitor TEXT,state TEXT,created INTEGER)')
  if (!db.all('PRAGMA table_info(app_free_uses)').some(row=>row.name==='network'))
    db.run('ALTER TABLE app_free_uses ADD COLUMN network TEXT')
  db.run('CREATE INDEX IF NOT EXISTS app_free_scope ON app_free_uses(project,day,visitor)')
  db.run('CREATE INDEX IF NOT EXISTS app_free_network ON app_free_uses(project,day,network)')
  db.run('CREATE TABLE IF NOT EXISTS app_guest_keys(day INTEGER PRIMARY KEY,secret BLOB NOT NULL)')
  db.run("DELETE FROM app_free_uses WHERE state='reserved'")
}

export function networkKey(db,day,project,address) {
  let key = db.get('SELECT secret FROM app_guest_keys WHERE day=?',day)
  if (!key) {
    db.run('DELETE FROM app_guest_keys WHERE day<?',day)
    db.run('INSERT OR IGNORE INTO app_guest_keys VALUES(?,?)',day,randomBytes(32))
    key = db.get('SELECT secret FROM app_guest_keys WHERE day=?',day)
  }
  return createHmac('sha256',key.secret).update(JSON.stringify([project,day,address])).digest('hex')
}

export function guestStatus(db,project,day,visitor,network,guestDaily,networkDaily) {
  if (!guestDaily) return {freeRemaining:0,guestReason:'请先登录 Forma'}
  const browserLeft = guestDaily - db.get(
    'SELECT count(*) AS n FROM app_free_uses WHERE project=? AND day=? AND visitor=?',project,day,visitor).n
  if (networkDaily) {
    const sharedLeft = networkDaily - db.get(
      'SELECT count(*) AS n FROM app_free_uses WHERE project=? AND day=? AND network=?',project,day,network).n
    if (sharedLeft <= 0) return {freeRemaining:0,guestReason:'当前公网 IP 今日免费次数已用完，请登录 Forma 继续'}
    if (sharedLeft < browserLeft) return {freeRemaining:sharedLeft}
  }
  return browserLeft > 0 ? {freeRemaining:browserLeft} :
    {freeRemaining:0,guestReason:'当前浏览器今日免费次数已用完，请登录 Forma 继续'}
}
