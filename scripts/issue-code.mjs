import {existsSync} from 'node:fs'
import {join, resolve} from 'node:path'
import {openStore} from '../server/store.mjs'
import {issueCode} from '../server/credits.mjs'

const root = resolve(process.argv[2] ?? process.env.ATOMS_DATA ?? '.data')
if (!existsSync(join(root,'atoms.sqlite'))) throw new Error('请指定已有的 Forma 数据目录')
const db = openStore(root)
try {
  console.log(issueCode(db))
} finally {
  db.close()
}
