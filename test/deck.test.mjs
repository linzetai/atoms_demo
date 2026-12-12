import {test} from 'node:test'
import assert from 'node:assert/strict'
import {mkdtemp,mkdir,readFile,rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {unzipSync,strFromU8} from 'fflate'
import {createDeck,deckIssue,exportDeck,ratios,slideTheme} from '../server/slides/deck.mjs'

test('五种演示画幅和四个页数区间贯穿逐页内容与 PowerPoint',async t=>{
  const dir=await mkdtemp(join(tmpdir(),'forma-deck-'))
  t.after(()=>rm(dir,{recursive:true,force:true}))
  await mkdir(join(dir,'src'))
  const ranges=['1 - 10','10 - 20','20 - 30','30+','1 - 10']
  for(const [i,ratio] of ratios.entries()){
    const theme=slideTheme({theme:'studio',ratio,range:ranges[i]})
    const deck=await createDeck({config:{fixture:true},run:{prompt:'读书会介绍'},dir,emit:()=>{},signal:new AbortController().signal,theme})
    assert.equal(deck.slides.length,[4,10,20,31,4][i])
    assert.equal(deck.ratio,ratio)
    await exportDeck(deck,dir)
    const files=unzipSync(await readFile(join(dir,'presentation.pptx')))
    const sizes=strFromU8(files['ppt/presentation.xml']).match(/<p:sldSz cx="(\d+)" cy="(\d+)"/)
    const [w,h]=ratio.split(':').map(Number)
    assert.ok(Math.abs(Number(sizes[1])/Number(sizes[2])-w/h)<0.0001)
    assert.equal(Object.keys(files).filter(p=>/^ppt\/slides\/slide\d+\.xml$/.test(p)).length,deck.slides.length)
  }
  assert.equal(slideTheme({theme:'studio',ratio:'2:7',range:'30+'}),undefined)
  assert.equal(slideTheme({theme:'studio',ratio:'1:1',range:'1000+'}),undefined)
})

test('检查演示标题中的步骤数与实际可见要点',()=>{
  const slide={title:'两小时，四步走',points:['暖场','共读','总结']}
  assert.match(deckIssue({slides:[slide]},[1,10],1),/步骤数/)
  slide.points.splice(2,0,'讨论')
  assert.equal(deckIssue({slides:[slide]},[1,10],1),'')
})
