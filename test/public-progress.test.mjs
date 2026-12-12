import test from 'node:test'
import assert from 'node:assert/strict'
import {publicProgress} from '../server/public-progress.mjs'

test('生成进度合并公开文字并仅记录文件名和字符数',() => {
  const events = []
  const stream = publicProgress((...pair)=>events.push(pair))
  const update = (type,fields={})=>stream.receive({type:'message_update',assistantMessageEvent:{type,...fields}})
  update('thinking_delta',{delta:'private'})
  update('text_delta',{delta:'准备'})
  update('text_delta',{delta:'开始'})
  const write = {name:'write_file',arguments:{path:'src/App.jsx',text:'private source'}}
  update('toolcall_delta',{contentIndex:0,partial:{content:[write]}})
  stream.receive({type:'message_end'})
  update('text_delta',{delta:'完成'})
  stream.flush()
  assert.deepEqual(events,[['reply_start',''],['reply_delta','准备开始'],['writing',JSON.stringify({path:'src/App.jsx',characters:14})],['reply_start',''],['reply_delta','完成']])
})
