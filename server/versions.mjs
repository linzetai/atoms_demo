import {cp, readFile, rm} from 'node:fs/promises'
import {join} from 'node:path'
import {createTwoFilesPatch} from 'diff'
import {zipSync} from 'fflate'
import {listFiles, readSource} from './build.mjs'
import {uuid} from './runs.mjs'
import {failure, input} from './http.mjs'

export function registerVersionRoutes(app, {db, runs, project, getVersion, busy, makeProject, message}) {
  app.get('/api/projects/:id/versions/:version/files', async request => {
    const v = getVersion(project(request), request.params.version)
    return listFiles(runs.sourceDir(v.source))
  })
  app.get('/api/projects/:id/versions/:version/file', async request => {
    const p = project(request)
    const v = getVersion(p, request.params.version)
    const name = input(request.query.path, 180)
    const read = async version => {
      const dir = runs.sourceDir(version.source)
      if (['package.json','package-lock.json','vite.config.mjs'].includes(name)) return readFile(join(dir, name), 'utf8')
      return readSource(dir, name)
    }
    try {
      const text = await read(v)
      const parent = v.parent ? runs.version(v.parent) : null
      const before = parent ? await read(parent).catch(() => '') : ''
      return {text, diff: text === before ? '' : createTwoFilesPatch(name,name,before,text)}
    } catch {
      throw failure(404, '文件不存在')
    }
  })
  app.post('/api/projects/:id/versions/:version/restore', async request => {
    const p = project(request)
    busy(p)
    const v = getVersion(p, request.params.version)
    const id = uuid()
    db.tx(() => {
      db.run('INSERT INTO versions VALUES(?,?,?,?,?,?,?)', id, p.id, p.draft, v.source, '恢复 ' + v.label, Date.now(), null)
      db.run('UPDATE projects SET draft=? WHERE id=?', id, p.id)
      message(p.id, 'system', '已恢复为新草稿')
    })
    return {id}
  })
  app.post('/api/projects/:id/versions/:version/clone', async request => {
    const p = project(request)
    const v = getVersion(p, request.params.version)
    const target = makeProject(request.owner, (p.title + ' · 副本').slice(0, 80))
    const id = uuid()
    try {
      await cp(runs.sourceDir(v.source), runs.sourceDir(id), {recursive: true})
      await cp(runs.distDir(v.source), runs.distDir(id), {recursive: true})
      db.tx(() => {
        db.run('INSERT INTO versions VALUES(?,?,?,?,?,?,?)', id, target.id, null, id, '从历史版本克隆', Date.now(), null)
        db.run('UPDATE projects SET draft=? WHERE id=?', id, target.id)
      })
      return {id: target.id}
    } catch (error) {
      await rm(join(runs.sourceDir(id), '..'), {recursive: true, force: true})
      db.run('DELETE FROM projects WHERE id=?', target.id)
      throw error
    }
  })
  app.get('/api/projects/:id/versions/:version/export', async (request, reply) => {
    const v = getVersion(project(request), request.params.version)
    const dir = runs.sourceDir(v.source)
    const files = await listFiles(dir)
    const entries = await Promise.all(files.filter(file => file !== 'Dockerfile').map(async file =>
      [file, await readFile(join(dir, file))]))
    entries.push(['README.md', Buffer.from('# Exported app\n\nUse Node.js 22.22+ and run npm ci, npm run dev or npm run build.\n\nData collections in app.json use the hosted window.atomsData API. Connect your own data endpoint when deploying outside the platform.\n')])
    return reply.type('application/zip').header('Content-Disposition', 'attachment; filename="atoms-project.zip"')
      .send(Buffer.from(zipSync(Object.fromEntries(entries))))
  })
}
