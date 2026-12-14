import {sdkFiles} from './sdk.mjs'
import {existsSync} from 'node:fs'
import {modulesDir} from './packages.mjs'
import {cp, readFile, rm} from 'node:fs/promises'
import {join} from 'node:path'
import {createTwoFilesPatch} from 'diff'
import {zipSync} from 'fflate'
import {manifest} from './artifacts.mjs'
import {listFiles, readSource} from './build.mjs'
import {projectFileKind} from './project-files.mjs'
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
      if (projectFileKind(name) === 'asset') {
        const bytes = await readFile(join(dir, name))
        return '二进制资源 · ' + bytes.length + ' 字节'
      }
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
      db.run('UPDATE projects SET draft=?,deck_style=? WHERE id=?', id,runs.versionStyle(v,p.deck_style),p.id)
      message(p.id, 'system', '已恢复为新草稿')
    })
    return {id}
  })
  app.post('/api/projects/:id/versions/:version/clone', async request => {
    const p = project(request)
    const v = getVersion(p, request.params.version)
    const target = makeProject(request, (p.title + ' · 副本').slice(0, 80),runs.versionStyle(v,p.deck_style))
    const id = uuid()
    try {
      await cp(runs.sourceDir(v.source), runs.sourceDir(id), {recursive: true})
      const packages = modulesDir(runs.sourceDir(v.source))
      if (existsSync(packages)) await cp(packages,modulesDir(runs.sourceDir(id)),{recursive:true,verbatimSymlinks:true})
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
  app.get('/api/projects/:id/versions/:version/presentation', async (request, reply) => {
    const p=project(request)
    const version=getVersion(p,request.params.version)
    if (!runs.hasPresentation(version)) throw failure(404,'此版本没有演示文稿')
    const bytes=await readFile(join(runs.distDir(version.source),'presentation.pptx')).catch(error=>{
      if(error.code==='ENOENT') throw failure(404,'此历史版本没有 PowerPoint 文件')
      throw error
    })
    const title=(await manifest(runs,version)).presentationTitle || /^已完成《(.+?)》，共/.exec(version.label)?.[1] || p.title
    return reply.type('application/vnd.openxmlformats-officedocument.presentationml.presentation')
      .header('Content-Disposition',"attachment; filename=presentation.pptx; filename*=UTF-8''"+encodeURIComponent(title+'.pptx'))
      .send(bytes)
  })
  app.get('/api/projects/:id/versions/:version/export', async (request, reply) => {
    const p = project(request)
    const v = getVersion(p, request.params.version)
    const dir = runs.sourceDir(v.source)
    const files = await listFiles(dir)
    const entries = await Promise.all(files.filter(file => file !== 'Dockerfile').map(async file =>
      [file, await readFile(join(dir, file))]))
    if (!files.some(name=>name==='forma-sdk' || name.startsWith('forma-sdk/'))) entries.push(...sdkFiles)
    entries.push(['forma-export.json',Buffer.from(JSON.stringify({project:p.id, version:v.id, title:p.title}, null, 2))])
    if (!files.includes('README.md')) entries.push(['README.md', Buffer.from('# Exported app\n\nOpen package.json at the root or in frontend/client and backend/server. Use Node.js 22 and npm install in each package. Check the scripts for local commands. Keep forma-export.json to upload your edited ZIP from the original project history.\n\nForma hosts the frontend and the backend functions declared in app.json. The backend entry is backend/index.mjs and the frontend calls window.Forma.functions.call. Forma also provides the window.Forma.data API for data collections. Deploying outside Forma requires a runtime that implements these interfaces.\n')])
    return reply.type('application/zip').header('Content-Disposition', 'attachment; filename="forma-'+v.id+'.zip"')
      .send(Buffer.from(zipSync(Object.fromEntries(entries))))
  })
}
