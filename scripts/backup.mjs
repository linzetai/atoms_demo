import {cp, mkdir, readdir} from 'node:fs/promises'
import {resolve, join} from 'node:path'
import {DatabaseSync} from 'node:sqlite'

const [sourcePath,destinationPath] = process.argv.slice(2)
if (!sourcePath || !destinationPath) throw new Error('用法：node scripts/backup.mjs <数据目录> <新建备份目录>')
const source = resolve(sourcePath)
const destination = resolve(destinationPath)
if (destination === source || destination.startsWith(source + '/')) throw new Error('备份目录须独立于运行目录')
await mkdir(destination, {mode: 0o700})
const db = new DatabaseSync(join(source,'atoms.sqlite'),{readOnly:true})
try {
  db.prepare('VACUUM INTO ?').run(join(destination,'atoms.sqlite'))
} finally {
  db.close()
}
try {
  await cp(join(source,'github-connector.key'),join(destination,'github-connector.key'),{errorOnExist:true,force:false})
} catch (error) { if (error.code !== 'ENOENT') throw error }
const copy = new DatabaseSync(join(destination,'atoms.sqlite'),{readOnly:true})
try {
  if (copy.prepare('PRAGMA integrity_check').get().integrity_check !== 'ok') throw new Error('SQLite 备份完整性检查失败')
  const snapshots = new Set(copy.prepare('SELECT DISTINCT source FROM versions').all().map(row => row.source))
  const previous = new Set(await readdir(join(source,'versions')))
  if (previous.has('reading-club')) snapshots.add('reading-club')
  await mkdir(join(destination,'versions'))
  for (const id of snapshots) {
    if (!/^[\w-]{1,40}$/.test(id) || !previous.has(id)) throw new Error('缺少引用的版本产物')
    await cp(join(source,'versions',id),join(destination,'versions',id),{recursive:true,errorOnExist:true,force:false})
  }
  console.log('备份数据库及', snapshots.size, '个不可变版本')
} finally {
  copy.close()
}
