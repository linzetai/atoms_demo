import {execFile} from 'node:child_process'
import {createHash, randomUUID} from 'node:crypto'
import {existsSync} from 'node:fs'
import {mkdir, readFile, rm, writeFile} from 'node:fs/promises'
import {join} from 'node:path'
import {promisify} from 'node:util'
import {failure} from './http.mjs'

const exec = promisify(execFile)
const folders = ['', 'client', 'frontend', 'backend', 'server']
const pkgName = /^(?:@[a-z0-9_~-][a-z0-9._~-]*\/)?[a-z0-9_~-][a-z0-9._~-]*$/i
const version = /^[a-z0-9*~^|<>=+. -]{1,100}$/i
const builtIn = {react:'19.2.0','react-dom':'19.2.0',vite:'8.0.0'}
export const modulesDir = dir => join(dir,'..','packages')
export const frontRoot = dir => ['', 'frontend','client'].find(name => existsSync(join(dir,name,'index.html'))) ?? ''

async function json(path) {
  try {
    const result = JSON.parse(await readFile(path,'utf8'))
    if (result && typeof result === 'object' && !Array.isArray(result)) return result
  } catch (error) {
    if (error.code === 'ENOENT') return null
  }
  throw failure(400,'请检查 package.json 或 package-lock.json 格式')
}

export async function httpEntry(dir) {
  for (const folder of ['backend','server','']) {
    const pkg = await json(join(dir,folder,'package.json'))
    const start = /^node\s+(?:\.\/)?([\w./-]+\.[cm]?js)$/.exec(pkg?.scripts?.start)?.[1]
    const candidates = folder ? [start,pkg?.main,'index.js','index.mjs','index.cjs','server.js','server.mjs','server.cjs','app.js','app.mjs','app.cjs'] : [start,'server.js','server.mjs','server.cjs']
    for (const name of candidates) {
      if (typeof name !== 'string' || !/^(?:[\w-]+\/)*[\w-]+\.[cm]?js$/.test(name)) continue
      if (existsSync(join(dir,folder,name))) return folder ? folder + '/' + name : name
    }
  }
  return null
}

function checkDeps(deps) {
  if (deps === undefined) return
  if (!deps || typeof deps !== 'object' || Array.isArray(deps) ||
      Object.entries(deps).some(([name,range]) => !pkgName.test(name) || typeof range !== 'string' ||
        !version.test(range) || name === '__proto__')) {
    throw failure(400,'仅支持 npm 公共仓库中的包名和版本号，请移除本地路径、Git 和外部 URL')
  }
}

// Only a registry lock with matching root dependencies can influence npm resolution.
function registryLock(lock, manifest) {
  if (!lock?.packages || ![2,3].includes(lock.lockfileVersion)) return null
  const main = lock.packages['']
  for (const field of ['dependencies','devDependencies','optionalDependencies']) {
    const canonical = deps => JSON.stringify(Object.entries(deps ?? {}).sort())
    if (canonical(main?.[field]) !== canonical(manifest[field])) return null
  }
  const packages = {'':manifest}
  for (const [path,info] of Object.entries(lock.packages)) {
    if (!path) continue
    if (!path.startsWith('node_modules/') || !path.slice(13).split('/node_modules/').every(part=>pkgName.test(part)) || !info ||
      !/^https:\/\/registry\.npmjs\.org\/[@\w./%+-]+\.tgz$/.test(info.resolved) || info.link ||
      !/^sha(?:1|256|384|512)-[\w+/]+=*$/.test(info.integrity)) return null
    try {
      for (const field of ['dependencies','optionalDependencies','peerDependencies']) checkDeps(info[field])
    } catch {
      return null
    }
    // Never propagate arbitrary lock metadata or custom installation options.
    const {version,resolved,integrity,dependencies,optionalDependencies,peerDependencies,
      peerDependenciesMeta,os,cpu,libc,optional,dev,bin} = info
    if (typeof version !== 'string' || !/^[0-9][\w.+-]*$/.test(version)) return null
    packages[path] = {version,resolved,integrity,dependencies,optionalDependencies,peerDependencies,
      peerDependenciesMeta,os,cpu,libc,optional,dev,bin}
  }
  return {lockfileVersion:3,requires:true,packages}
}

export async function planPackages(dir) {
  const plans = []
  for (const folder of folders) {
    const pkg = await json(join(dir,folder,'package.json'))
    if (!pkg) continue
    const {dependencies,devDependencies,optionalDependencies} = pkg
    const manifest = {dependencies,devDependencies,optionalDependencies}
    Object.values(manifest).forEach(checkDeps)
    const deps = {...dependencies,...devDependencies,...optionalDependencies}
    if (Object.keys(deps).length > 160) throw failure(400,'单个项目包最多支持 160 个直接依赖')
    if (Object.entries(deps).every(([name,value]) => builtIn[name] === value)) continue
    const lock = registryLock(await json(join(dir,folder,'package-lock.json')),manifest)
    plans.push({folder,manifest,lock})
  }
  return plans
}

// The only network-enabled container receives sanitized package metadata. It never
// sees the source tree, developer credentials, user npm configuration or scripts.
export async function installPackages(dir,image,signal,emit) {
  const plans = await planPackages(dir)
  const base = modulesDir(dir)
  const key = createHash('sha256').update(JSON.stringify(plans)).digest('hex')
  if (existsSync(join(base,key))) return
  await rm(base,{recursive:true,force:true})
  if (!plans.length) return
  for (const {folder,manifest,lock} of plans) {
    const dst = join(base,folder || 'root')
    await mkdir(dst,{recursive:true})
    await writeFile(join(dst,'package.json'),JSON.stringify(manifest))
    if (lock) await writeFile(join(dst,'package-lock.json'),JSON.stringify(lock))
    const name = 'forma-deps-'+randomUUID()
    emit('build','正在安装 '+(folder || '根目录')+' 的 npm 依赖')
    try {
      await exec('docker',[
        'run','--rm','--pull=never','--log-driver=none','--name',name,'--read-only','--cap-drop=ALL','--security-opt=no-new-privileges',
        '--user',process.getuid()+':'+process.getgid(),'--cpus=1','--memory=512m','--memory-swap=512m','--pids-limit=64',
        '--tmpfs','/tmp:rw,size=300m,mode=1777','--mount','type=bind,src='+dst+',dst=/result',
        '--workdir=/tmp','--entrypoint=/bin/sh',image,'-ec',
        'mkdir pkg && cd pkg && cp /result/package*.json . && npm '+(lock?'ci':'install')+
        ' --registry=https://registry.npmjs.org --ignore-scripts --no-fund --no-audit --fetch-retries=1 --fetch-timeout=20000 --cache=/tmp/cache && mkdir -p node_modules && cp -R node_modules package-lock.json /result/'
      ],{signal,timeout:80_000,maxBuffer:262144})
      const resolved = await readFile(join(dst,'package-lock.json'))
      if (resolved.length <= 1024*1024) await writeFile(join(dir,folder,'package-lock.json'),resolved)
    } catch (error) {
      signal.throwIfAborted()
      const detail = /(?:404 Not Found|No matching version found|ERESOLVE|ENOSPC|ETIMEDOUT|EAI_AGAIN)[^\n]{0,140}/i.exec(error.stderr)?.[0]
      throw Object.assign(new Error('npm 依赖安装失败 '+(detail ?? '请检查版本或依赖体积')), {buildFailure:true})
    } finally {
      await exec('docker',['rm','-f',name],{timeout:5000}).catch(()=>{})
    }
  }
  const finalKey = createHash('sha256').update(JSON.stringify(await planPackages(dir))).digest('hex')
  await writeFile(join(base,finalKey),'')
}

export function packageMounts(dir) {
  const base = modulesDir(dir)
  return existsSync(base) ? ['--mount','type=bind,src='+base+',dst=/packages,readonly'] : []
}
export const setupSource = 'cp -R /source/. /work/ && cd /work && ' +
  'if [ -d /packages/root/node_modules ]; then ln -s /packages/root/node_modules node_modules; fi; ' +
  'for d in frontend client server backend; do if [ -d /packages/$d/node_modules ]; then ln -s /packages/$d/node_modules $d/node_modules; fi; done; '
