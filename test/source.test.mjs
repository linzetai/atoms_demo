import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtemp,mkdir,writeFile,readdir,rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {listFiles,prepareSource} from '../server/build.mjs'

test('旧版本的系统元数据不会进入文件列表、导出或下一版源码',async t=>{
  const root=await mkdtemp(join(tmpdir(),'atoms-source-'))
  t.after(()=>rm(root,{recursive:true,force:true}))
  const source=join(root,'source')
  const next=join(root,'next')
  await mkdir(join(source,'src'),{recursive:true})
  for(const name of ['.DS_Store','._src','src/main.jsx','src/._main.jsx']) await writeFile(join(source,name),'test')
  assert.deepEqual(await listFiles(source),['src/main.jsx'])
  await prepareSource(source,next)
  assert.deepEqual(await readdir(next),['src'])
  assert.deepEqual(await readdir(join(next,'src')),['main.jsx'])
})
