import {execFile} from 'node:child_process'
import {cp, mkdir, readFile, readdir, realpath, rm, stat, symlink} from 'node:fs/promises'
import {basename, join, sep} from 'node:path'
import {fileURLToPath} from 'node:url'
import {promisify} from 'node:util'
import {backendEntry, readBackendSpec} from './backend-spec.mjs'
import {createBackendRuntime} from './backend-runtime.mjs'

const exec = promisify(execFile)
export const repo = fileURLToPath(new URL('..', import.meta.url))
export const scaffold = join(repo, 'scaffold')
const maxBytes = 192 * 1024
const editable = /^(?:index\.html|app\.json|src\/(?:[\w-]+\/)*[\w.-]+\.(?:jsx?|tsx?|css|json))$/

export function sourceFile(dir, name) {
  if (typeof name !== 'string' || name.length > 180 || (name !== backendEntry && !editable.test(name)) || name.includes('..')) {
    throw new Error('只支持 index.html、app.json、backend/index.mjs 和 src/ 下的应用文件')
  }
  return join(dir, name)
}

const systemMetadata = name => name.startsWith('._') || name === '.DS_Store'

export async function listFiles(dir, prefix = '') {
  const files = []
  for (const entry of await readdir(join(dir, prefix), {withFileTypes: true})) {
    if (systemMetadata(entry.name)) continue
    const path = prefix + entry.name
    if (entry.isDirectory()) files.push(...await listFiles(dir, path + '/'))
    else if (entry.isFile()) files.push(path)
  }
  return files.sort()
}

export async function readSource(dir, name) {
  const path = await realpath(sourceFile(dir, name))
  if (!path.startsWith(await realpath(dir) + sep) || (await stat(path)).size > maxBytes) {
    throw new Error('文件超过读取范围')
  }
  return readFile(path, 'utf8')
}

export async function prepareSource(base, dir) {
  await cp(base ?? scaffold, dir, {recursive: true, filter: path => basename(path) !== 'node_modules' && !systemMetadata(basename(path))})
}

export function createBuilder({trusted = false, image = 'atoms-builder:1'} = {}) {
  const backend = createBackendRuntime({image, maxConcurrent: 1})
  let tail = Promise.resolve()
  return (dir, out, signal, emit) => {
    const job = tail.then(async () => {
      signal.throwIfAborted()
      const spec = await readBackendSpec(dir)
      if (spec) {
        emit('build', '正在验证应用后端函数')
        await backend.validate({dir, actions: spec.actions, signal})
        emit('build', '应用后端验证通过')
      }
      await rm(out, {recursive: true, force: true})
      await mkdir(out, {recursive: true})
      emit('build', '开始构建应用')
      try {
        if (trusted) {
          const link = join(dir, 'node_modules')
          await symlink(join(repo, 'node_modules'), link, process.platform === 'win32' ? 'junction' : 'dir')
          try {
            await exec(process.execPath, [
              join(repo, 'node_modules/vite/bin/vite.js'), 'build', '--base=./', '--config',
              join(scaffold, 'vite.config.mjs'), '--outDir', out, '--emptyOutDir'
            ], {cwd: dir, signal, timeout: 45_000})
          } finally {
            await rm(link, {force: true})
          }
        } else {
          const name = 'atoms-build-' + dir.split(sep).at(-2)
          try {
            await exec('docker', [
              'run', '--pull=never', '--rm', '--name', name, '--network=none', '--read-only',
              '--memory=384m', '--memory-swap=384m', '--cpus=1', '--pids-limit=96',
              '--cap-drop=ALL', '--security-opt=no-new-privileges', '--user',
              `${process.getuid?.() ?? 1000}:${process.getgid?.() ?? 1000}`,
              '--tmpfs', '/work:rw,size=64m,mode=1777', '--tmpfs', '/tmp:rw,size=16m,mode=1777',
              '--mount', `type=bind,src=${dir},dst=/source,readonly`,
              '--mount', `type=bind,src=${out},dst=/out`, image
            ], {signal, timeout: 45_000, maxBuffer: 256 * 1024})
          } finally {
            await exec('docker', ['rm', '-f', name], {timeout: 5_000}).catch(() => {})
          }
        }
        await stat(join(out, 'index.html'))
        emit('build', '构建完成')
      } catch (error) {
        signal.throwIfAborted()
        throw new Error(String(error.stderr || error.message).slice(-4000))
      }
    })
    tail = job.catch(() => {})
    return job
  }
}
