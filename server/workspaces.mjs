import {digest, secret, validateAvatar} from './accounts.mjs'
import {failure, input} from './http.mjs'
import {uuid} from './runs.mjs'

export function workspaceAccess(db, id, account) {
  return db.get(`SELECT w.id,w.name,w.owner,w.personal,w.description,w.avatar,CASE WHEN w.owner=? THEN 'owner' ELSE m.role END AS role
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
    const name = input(request.body?.name,100)
    const workspace = uuid()
    db.run('INSERT INTO workspaces(id,owner,name,personal) VALUES(?,?,?,0)',workspace,id,name)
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
    const {description=workspace.description,avatar=workspace.avatar} = request.body ?? {}
    if (typeof description !== 'string' || description.length>500) throw failure(400,'工作区描述最多 500 字符')
    validateAvatar(avatar)
    db.run('UPDATE workspaces SET name=?,description=?,avatar=? WHERE id=?',input(request.body?.name,100),description,avatar,workspace.id)
    return {ok:true}
  })
  app.get('/api/workspaces/:id/members', async request => {
    const workspace = owner(request)
    const members=db.all(`SELECT a.id,a.display,a.email,m.role,m.joined,COALESCE((SELECT SUM(u.free+u.pro) FROM credit_uses u WHERE u.actor=a.id AND u.workspace=m.workspace AND u.state='charged'),0) AS usage FROM members m JOIN accounts a ON a.id=m.account WHERE m.workspace=? ORDER BY a.display`,workspace.id)
    if(request.query.owner==='1') {
      const account=request.account
      const {usage}=db.get("SELECT COALESCE(SUM(free+pro),0) AS usage FROM credit_uses WHERE actor=? AND workspace=? AND state='charged'",account.id,workspace.id)
      members.unshift({id:account.id,display:account.display,email:account.email,role:'owner',joined:null,usage})
    }
    return members
  })
  app.post('/api/workspaces/:id/invite', async request => {
    const workspace = owner(request)
    const role = request.body?.role
    if (!['editor','viewer'].includes(role) || workspace.personal) throw failure(400,'请在协作工作区选择邀请角色')
    const rawEmail=request.body?.email ?? ''
    if (typeof rawEmail!=='string') throw failure(400,'请输入有效邮箱')
    const email=rawEmail.trim().toLowerCase() || null
    if (email && (email.length>254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))) throw failure(400,'请输入有效邮箱')
    const token = secret()
    db.run('DELETE FROM invites WHERE expires<=?',Date.now())
    db.run('INSERT INTO invites(id,workspace,role,expires,email) VALUES(?,?,?,?,?)',digest(token),workspace.id,role,Date.now() + 86400_000,email)
    return {url:config.platformOrigin + '/settings#invite=' + token}
  })
  app.post('/api/workspaces/join', async (request, reply) => {
    const {id} = requireAccount(request)
    const key = digest(input(request.body?.token,80))
    const workspace = db.tx(() => {
      const invite = db.get('DELETE FROM invites WHERE id=? AND expires>? RETURNING workspace,role,email',key,Date.now())
      if (!invite) throw failure(404,'邀请已使用或过期')
      if (invite.email && invite.email!==request.account.email) throw failure(403,'请使用受邀邮箱登录')
      if (!workspaceAccess(db,invite.workspace,id)) {
        db.run('INSERT INTO members(workspace,account,role,joined) VALUES(?,?,?,?)',invite.workspace,id,invite.role,Date.now())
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
