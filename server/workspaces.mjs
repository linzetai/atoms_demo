import {digest, secret} from './accounts.mjs'
import {failure, input} from './http.mjs'
import {uuid} from './runs.mjs'

export function workspaceAccess(db, id, account) {
  return db.get(`SELECT w.id,w.name,w.owner,w.personal,CASE WHEN w.owner=? THEN 'owner' ELSE m.role END AS role
    FROM workspaces w LEFT JOIN members m ON m.workspace=w.id AND m.account=?
    WHERE w.id=? AND (w.owner=? OR m.account IS NOT NULL)`, account,account,id,account)
}

export function projectRole(db, project, actor) {
  if (!project.workspace) return !actor.account && project.owner === actor.guest ? 'owner' : null
  return actor.account ? workspaceAccess(db,project.workspace,actor.account)?.role : null
}

export function registerWorkspaces(app, db, config, requireAccount) {
  const cookie = {path:'/api/', httpOnly:true, secure:config.platformOrigin.startsWith('https:'), sameSite:'strict', maxAge:30 * 86400}
  const select = (reply, id) => reply.setCookie('forma_workspace', id, cookie)
  const owner = request => {
    const account = requireAccount(request)
    const workspace = workspaceAccess(db,request.params.id,account.id)
    if (workspace?.role !== 'owner') throw failure(404,'工作区不存在')
    return workspace
  }
  app.addHook('onRequest', async request => {
    if (!request.account) return
    const selected = request.cookies.forma_workspace
    request.workspace = workspaceAccess(db, selected ?? request.workspace.id, request.account.id)
      ?? workspaceAccess(db, request.workspace.id, request.account.id)
  })
  app.get('/api/workspaces', async request => {
    const {id} = requireAccount(request)
    return db.all(`SELECT w.id,w.name,w.personal,CASE WHEN w.owner=? THEN 'owner' ELSE m.role END AS role
      FROM workspaces w LEFT JOIN members m ON m.workspace=w.id AND m.account=?
      WHERE w.owner=? OR m.account IS NOT NULL ORDER BY w.personal DESC,w.name`,id,id,id)
  })
  app.post('/api/workspaces', async (request, reply) => {
    const {id} = requireAccount(request)
    const name = input(request.body?.name,80)
    const workspace = uuid()
    db.run('INSERT INTO workspaces VALUES(?,?,?,0)',workspace,id,name)
    select(reply, workspace)
    return {id:workspace}
  })
  app.post('/api/workspaces/select', async (request, reply) => {
    const {id} = requireAccount(request)
    const workspace = workspaceAccess(db,input(request.body?.id,36),id)
    if (!workspace) throw failure(404,'工作区不存在')
    select(reply, workspace.id)
    return {ok:true}
  })
  app.post('/api/workspaces/:id/rename', async request => {
    const workspace = owner(request)
    db.run('UPDATE workspaces SET name=? WHERE id=?',input(request.body?.name,80),workspace.id)
    return {ok:true}
  })
  app.get('/api/workspaces/:id/members', async request => {
    const workspace = owner(request)
    return db.all('SELECT a.id,a.display,a.email,m.role FROM members m JOIN accounts a ON a.id=m.account WHERE m.workspace=? ORDER BY a.display',workspace.id)
  })
  app.post('/api/workspaces/:id/invite', async request => {
    const workspace = owner(request)
    const role = request.body?.role
    if (!['editor','viewer'].includes(role) || workspace.personal) throw failure(400,'请在协作工作区选择邀请角色')
    const token = secret()
    db.run('DELETE FROM invites WHERE expires<=?',Date.now())
    db.run('INSERT INTO invites VALUES(?,?,?,?)',digest(token),workspace.id,role,Date.now() + 86400_000)
    return {url:config.platformOrigin + '/settings#invite=' + token}
  })
  app.post('/api/workspaces/join', async (request, reply) => {
    const {id} = requireAccount(request)
    const key = digest(input(request.body?.token,80))
    const workspace = db.tx(() => {
      const invite = db.get('DELETE FROM invites WHERE id=? AND expires>? RETURNING workspace,role',key,Date.now())
      if (!invite) throw failure(404,'邀请已使用或过期')
      if (!workspaceAccess(db,invite.workspace,id)) {
        db.run('INSERT INTO members VALUES(?,?,?)',invite.workspace,id,invite.role)
      }
      return invite.workspace
    })
    select(reply, workspace)
    return {ok:true}
  })
  app.post('/api/workspaces/:id/remove', async request => {
    const workspace = owner(request)
    db.run('DELETE FROM members WHERE workspace=? AND account=?',workspace.id,input(request.body?.account,36))
    return {ok:true}
  })
}
