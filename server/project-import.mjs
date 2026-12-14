import {copyFile, mkdir, rm, writeFile} from 'node:fs/promises'
import {dirname, join} from 'node:path'
import {isUtf8} from 'node:buffer'
import {planPackages, httpEntry} from './packages.mjs'
import {scaffold} from './build.mjs'
import {maxAssetBytes, maxProjectBytes, maxProjectFiles, maxSourceBytes, projectFileKind} from './project-files.mjs'
import {readBackendSpec} from './backend-spec.mjs'
import {workspaceAccess} from './workspaces.mjs'
import {failure, input} from './http.mjs'
import {uuid} from './runs.mjs'

function decodeFiles(files) {
  if (!Array.isArray(files) || !files.length || files.length > maxProjectFiles) {
    throw failure(400, '请选择 1 到 200 个项目文件')
  }
  const names = new Set()
  let total = 0
  const entries = new Map()
  for (const item of files) {
    const {path, content} = item ?? {}
    const kind = projectFileKind(path)
    if (!kind || typeof content !== 'string') throw failure(400, '文件路径、类型或内容无效')
    const key = path.normalize().toLowerCase()
    if (names.has(key)) throw failure(400, '文件名重复，请检查大小写或目录')
    names.add(key)
    const bytes = Buffer.from(content, 'base64')
    if (bytes.toString('base64') !== content) throw failure(400, '文件编码无效')
    if (bytes.length > (kind === 'asset' ? maxAssetBytes : path.endsWith('package-lock.json') ? 1024*1024 : maxSourceBytes)) {
      throw failure(413, '文件过大，请精简后再导入 ' + path)
    }
    if (kind === 'source' && (!isUtf8(bytes) || bytes.includes(0))) {
      throw failure(400, '请将源文件保存为 UTF-8 格式 ' + path)
    }
    total += bytes.length
    if (total > maxProjectBytes) throw failure(413, '项目文件合计不能超过 8 MB')
    entries.set(path, bytes)
  }
  for (const key of names) {
    const parts = key.split('/')
    while (parts.length > 1) {
      parts.pop()
      if (names.has(parts.join('/'))) throw failure(400, '文件与文件夹重名')
    }
  }
  if (!['index.html','frontend/index.html','client/index.html'].some(name=>entries.get(name)?.toString().trim())) {
    throw failure(400, '请上传包含 index.html 的项目根目录')
  }
  return entries
}

async function prepareImport(dir, entries) {
  await mkdir(dir, {recursive: true})
  for (const file of ['package.json', 'package-lock.json', 'vite.config.mjs']) {
    if (entries.has(file) || (file === 'package-lock.json' && entries.has('package.json'))) continue
    await copyFile(join(scaffold, file), join(dir, file))
  }
  for (const [path, bytes] of entries) {
    const target = join(dir, path)
    await mkdir(dirname(target), {recursive: true})
    await writeFile(target, bytes, {flag: 'wx'})
  }
  let spec
  try {
    spec = await readBackendSpec(dir)
  } catch (error) {
    throw failure(400, error.message)
  }
  await planPackages(dir)
  if (spec && !entries.has('backend/index.mjs')) {
    throw failure(400, '请同时提供 backend/index.mjs 和 app.json 中的 backend.actions 声明')
  }
  if (!spec && [...entries.keys()].some(name => /^(backend|server)\//.test(name)) &&
      (!await httpEntry(dir) || entries.get('backend/index.mjs')?.length === 0)) {
    throw failure(400, '请提供 Node.js 后端入口 index.js、server.js 或声明 scripts.start 为 node 入口文件')
  }
}

function checkAccess(db, request, folder) {
  const workspace = request.workspace
  if (workspace && !['owner','editor'].includes(workspaceAccess(db, workspace.id, request.account.id)?.role)) {
    throw failure(403, '当前工作区没有导入权限')
  }
  if (folder !== null && (typeof folder !== 'string' ||
      !db.get('SELECT id FROM folders WHERE id=? AND scope=?', folder, workspace?.id ?? request.guest))) {
    throw failure(404, '目标文件夹不存在')
  }
}

export function registerProjectImport(app, {db, runs, makeProject, credits, project: lookup, getVersion, busy}) {
  let pending = 0
  const options = {bodyLimit: 12 * 1024 * 1024}
  app.post('/api/projects/import', options, upload)
  app.post('/api/projects/:id/import', options, upload)
  async function upload(request) {
    const existing = !!request.params.id
    const title = existing ? null : input(request.body?.title, 80)
    const folder = request.body?.folder ?? null
    function target() {
      if (!existing) {
        checkAccess(db, request, folder)
        return null
      }
      const p = lookup(request)
      getVersion(p, input(request.body?.base, 80))
      busy(p)
      if (p.draft !== request.body.draft) throw failure(409,'草稿已经更新，请刷新后重新选择回传版本')
      return p
    }
    if (existing) lookup(request)
    const replay = credits.replay(request)
    if (replay) return replay
    target()
    if (pending >= 3) throw failure(429, '正在导入其他项目，请稍后重试')
    const entries = decodeFiles(request.body?.files)
    const version = uuid()
    const dir = runs.sourceDir(version)
    const out = runs.distDir(version)
    const signal = AbortSignal.timeout(180_000)
    let saved = false
    pending++
    try {
      await prepareImport(dir, entries)
      let note = '已导入 ' + entries.size + ' 个文件。可以直接提出修改需求，原始版本可在历史中恢复。'
      try {
        await runs.build(dir, out, signal, () => {})
      } catch (error) {
        if (signal.aborted) throw failure(504, '导入超时，请稍后重试')
        if (error.statusCode) throw error
        if (!error.buildFailure) throw failure(503, '构建服务暂不可用，请稍后重试')
        // Incomplete builds must never be served or published. Keep the editable source.
        await rm(out, {recursive:true, force:true})
        await mkdir(out)
        const missing = /(?:resolve import|resolve module|resolve)\s+["']([^"'\r\n]{1,100})["']/i.exec(error.message)
        const reason = /^(?:npm |Node\.js )/.test(error.message) ? error.message : missing ? '找不到依赖或文件「' + missing[1] + '」。' : '请检查入口文件、语法和依赖。'
        note = '源码已导入，首次构建未通过。' + reason + '可以让智能体修复构建并保留原有功能。'
      }
      const result = credits.once(request, () => {
        const project = target() ?? makeProject(request, title)
        db.run('INSERT INTO versions VALUES(?,?,?,?,?,?,?)',
          version, project.id, existing ? request.body.base : null, version, existing ? '回传修改版' : '导入原始版本', Date.now(), null)
        db.run('UPDATE projects SET draft=?,folder=? WHERE id=?', version, existing ? project.folder : folder, project.id)
        runs.message(project.id, 'system', note)
        return {id: project.id, version}
      })
      saved = result.version === version
      return result
    } finally {
      pending--
      if (!saved) await rm(dirname(dir), {recursive:true, force:true})
    }
  }
}
