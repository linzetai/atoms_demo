import {createHmac,randomBytes,timingSafeEqual} from 'node:crypto'
import {digest} from './accounts.mjs'
import {workspaceAccess} from './workspaces.mjs'

export function createPreviewAccess(db) {
  const key = randomBytes(32)
  const sign = value => createHmac('sha256',key).update(value).digest('base64url').slice(0,32)
  return {
    issue(request, version) {
      const credential = request.account ? request.session : digest(request.guest)
      return credential + '.' + sign(version.id + ':' + credential)
    },
    check(version, token) {
      if (!version || !/^[0-9a-f]{64}\.[\w-]{32}$/.test(token ?? '')) return false
      const [credential, proof] = token.split('.')
      if (!timingSafeEqual(Buffer.from(proof), Buffer.from(sign(version.id + ':' + credential)))) return false
      const project = db.get('SELECT owner,workspace FROM projects WHERE id=?',version.project)
      if (!project) return false
      if (!project.workspace) return digest(project.owner) === credential
      const session = db.get('SELECT account FROM sessions WHERE id=? AND expires>?',credential,Date.now())
      return !!session && !!workspaceAccess(db,project.workspace,session.account)
    }
  }
}
