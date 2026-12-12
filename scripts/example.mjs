import {mkdtemp, rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {createBuilder, repo} from '../server/build.mjs'
import {catalog,prepareExample} from '../server/examples.mjs'

const dir = await mkdtemp(join(tmpdir(), 'atoms-example-'))
try {
  for (const example of catalog) {
    const source = join(dir,example.id)
    await prepareExample(source,example)
    await createBuilder({trusted:true})(source,join(repo,'dist','examples',example.id),AbortSignal.timeout(45_000),console.log)
  }
} finally {
  await rm(dir, {recursive: true, force: true})
}
