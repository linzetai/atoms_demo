import {mkdtemp, rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {createBuilder, repo} from '../server/build.mjs'
import {prepareExample} from '../server/examples.mjs'

const dir = await mkdtemp(join(tmpdir(), 'atoms-example-'))
try {
  await prepareExample(dir)
  await createBuilder({trusted: true})(dir, join(repo, 'dist', 'example'), AbortSignal.timeout(45_000), console.log)
} finally {
  await rm(dir, {recursive: true, force: true})
}
