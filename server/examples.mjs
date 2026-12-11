import {cp} from 'node:fs/promises'
import {join} from 'node:path'
import {prepareSource, repo} from './build.mjs'

export const readingClub = {id:'reading-club', source:'example-reading-v2', label:'城市读书会'}

export async function prepareExample(dir) {
  await prepareSource(null, dir)
  const source = join(repo,'examples/reading-club')
  for (const file of ['main.jsx','style.css']) {
    await cp(join(source,file),join(dir,'src',file))
  }
  await cp(join(source,'app.json'),join(dir,'app.json'))
}
