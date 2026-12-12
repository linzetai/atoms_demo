import {cp} from 'node:fs/promises'
import {join} from 'node:path'
import {prepareSource, repo} from './build.mjs'

export const readingClub = {id:'reading-club', source:'example-reading-v2', label:'城市读书会',category:'网站',description:'活动展示与报名'}
export const catalog = [readingClub,{id:'snake',source:'example-snake-v1',label:'方格贪吃蛇',category:'游戏',description:'方向控制、得分与暂停'}]

export async function prepareExample(dir,example = readingClub) {
  await prepareSource(null, dir)
  const source = join(repo,'examples',example.id)
  for (const file of ['main.jsx','style.css']) {
    await cp(join(source,file),join(dir,'src',file))
  }
  await cp(join(source,'app.json'),join(dir,'app.json'))
}
