import {randomUUID} from 'node:crypto'
import {failure,input} from './http.mjs'

export function registerFolders(app,db,project) {
  const scope = request => request.workspace?.id ?? request.guest
  const editable = request => {
    if (request.workspace?.role === 'viewer') throw failure(403,'查看者不能管理文件夹')
  }
  app.post('/api/folders', async request => {
    editable(request)
    const name = input(request.body?.name,64)
    const id = randomUUID()
    db.run('INSERT INTO folders VALUES(?,?,?)',id,scope(request),name)
    return {id,name}
  })
  app.post('/api/projects/:id/folder', async request => {
    const p = project(request)
    const folder = request.body?.folder
    if (folder !== null && (typeof folder !== 'string' || !db.get('SELECT id FROM folders WHERE id=? AND scope=?',folder,p.workspace ?? p.owner))) {
      throw failure(404,'文件夹不存在')
    }
    db.run('UPDATE projects SET folder=? WHERE id=?',folder,p.id)
    return {ok:true}
  })
  return request => db.all('SELECT id,name FROM folders WHERE scope=? ORDER BY name,id',scope(request))
}
