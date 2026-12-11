import {mkdtemp, rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {createBuilder, prepareSource, repo} from '../server/build.mjs'
import {fixtureGenerate} from '../server/fixture.mjs'

const dir = await mkdtemp(join(tmpdir(), 'atoms-example-'))
try {
  await prepareSource(null, dir)
  await fixtureGenerate({run: {prompt: '城市读书会'}, dir, emit() {}})
  await createBuilder({trusted: true})(dir, join(repo, 'dist', 'example'), AbortSignal.timeout(45_000), console.log)
} finally {
  await rm(dir, {recursive: true, force: true})
}
