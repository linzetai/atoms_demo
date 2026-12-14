import {maxAssetBytes, maxProjectBytes, maxProjectFiles, maxSourceBytes, projectFileKind} from '../server/project-files.mjs'

type Entry = {path: string; size: number; read: () => Promise<Uint8Array>}
type Upload = {path: string; content: string}
export type ProjectUpload = {title: string; files: Upload[]; skipped: number; size: number; backend: boolean; origin?:{project:string; version:string}}

const maxArchiveBytes = 12 * 1024 * 1024
const exclude = /(^|\/)(?:node_modules|__MACOSX|\.[^/]+)(?:\/|$)/i

class ImportError extends Error {}

function normalizedPath(path: string) {
  const name = path.replaceAll('\\', '/').replace(/^(\.\/)+/, '')
  if (name.startsWith('/') || /^[a-z]:/i.test(name) || name.split('/').includes('..')) {
    throw new ImportError('项目中包含无效路径，请检查后重新打包。')
  }
  return name
}

function checkTotal(count: number, size: number) {
  if (count > maxProjectFiles || size > maxProjectBytes) {
    throw new ImportError('项目上限为 200 个文件、合计 8 MB。请选择精简后的项目目录。')
  }
}

async function archiveEntries(archive: File): Promise<Entry[]> {
  if (archive.size > maxArchiveBytes) throw new ImportError('ZIP 文件不能超过 12 MB。')
  const {unzipSync} = await import('fflate')
  const bytes = new Uint8Array(await archive.arrayBuffer())
  const sizes = new Map<string,number>()
  let size = 0
  try {
    const files = unzipSync(bytes, {filter: entry => {
      const path = normalizedPath(entry.name)
      if (path.endsWith('/') || exclude.test(path)) return false
      if ((entry.attrs >>> 16 & 0xf000) === 0xa000) throw new ImportError('请移除 ZIP 中的符号链接。')
      if (sizes.has(path)) throw new ImportError('ZIP 中存在重复的文件路径。')
      sizes.set(path, entry.originalSize)
      size += Math.max(entry.originalSize, entry.compression === 0 ? entry.size : 0)
      if (sizes.size > 1000 || size > 24 * 1024 * 1024) throw new ImportError('压缩包解压后过大，请仅保留项目源码和资源。')
      return true
    }})
    return Object.entries(files).map(([name, content]) => {
      const path = normalizedPath(name)
      if (sizes.get(path) !== content.length) throw new ImportError('ZIP 文件不完整，请重新打包。')
      return {path, size:content.length, read:async () => content}
    })
  } catch (error) {
    if (error instanceof ImportError) throw error
    throw new ImportError('无法读取 ZIP，请使用完整、未加密的压缩包。')
  }
}

function encode(bytes: Uint8Array) {
  let text = ''
  for (let i=0; i<bytes.length; i+=16384) {
    text += String.fromCharCode(...bytes.subarray(i, i+16384))
  }
  return btoa(text)
}

export async function readProject(selected: File[]): Promise<ProjectUpload> {
  const first = selected[0]
  const folder = first.webkitRelativePath?.split('/')[0]
  const archive = !folder && selected.length === 1 && /\.zip$/i.test(first.name)
  const single = !folder && selected.length === 1 && /\.html?$/i.test(first.name)
  if (!folder && !archive && !single) throw new ImportError('请选择 ZIP、HTML 文件或项目文件夹。')
  const entries = archive ? await archiveEntries(first) : selected.map(file => ({
    path: single ? 'index.html' : normalizedPath(file.webkitRelativePath.slice(folder.length+1)),
    size:file.size, read:async () => new Uint8Array(await file.arrayBuffer())
  })).filter(entry => !exclude.test(entry.path))
  const roots = entries.filter(entry => /(^|\/)index\.html$/i.test(entry.path))
    .map(entry => entry.path.slice(0, -'index.html'.length))
  const candidate = roots.find(prefix => roots.every(path => path.startsWith(prefix)))
  const root = candidate?.replace(/(?:^|\/)(?:frontend|client)\/$/, match => match.startsWith('/') ? '/' : '')
  if (root === undefined) {
    throw new ImportError(roots.length ? '找到多个项目，请单独选择要导入的根目录。' : '没有找到 index.html，请选择包含入口文件的项目目录。')
  }
  const metadata = entries.find(e => e.path === root+'forma-export.json')
  let origin: ProjectUpload['origin']
  if (metadata && metadata.size < 2048) {
    try {
      const data = JSON.parse(new TextDecoder().decode(await metadata.read()))
      if (typeof data?.project === 'string' && typeof data.version === 'string') origin = data
    } catch { throw new ImportError('请检查导出包中的 forma-export.json。') }
  }
  const files: Upload[] = []
  let size = 0
  for (const entry of entries) {
    if (!entry.path.startsWith(root)) continue
    const path = entry.path.slice(root.length).replace(/^index\.html$/i, 'index.html')
    const kind = projectFileKind(path)
    if (!kind) continue
    const limit = kind === 'asset' ? maxAssetBytes : path.endsWith('package-lock.json') ? 1024*1024 : maxSourceBytes
    if (entry.size > limit) {
      if (path.endsWith('package-lock.json')) throw new ImportError(path+' 超过 1 MB，请精简后重新导入。')
      throw new ImportError(path + ' 超过单个' + (kind === 'asset' ? '资源 4 MB' : '源文件 192 KB') + ' 的限制。')
    }
    size += entry.size
    checkTotal(files.length+1, size)
    files.push({path, content:encode(await entry.read())})
  }
  const title = (folder || first.name.replace(/\.(?:zip|html?)$/i, '')).trim().slice(0,80)
  return {title, files, size, origin, skipped:entries.length-files.length, backend:files.some(item => /^(backend\/|server\/|server\.[cm]?js$)/.test(item.path))}
}
