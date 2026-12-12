import test from 'node:test'
import assert from 'node:assert/strict'
import {previewTarget} from '../server/design.mjs'

test('生成窗口接受有效尺寸，过滤不支持的设备描述',() => {
  assert.equal(previewTarget({width:0,height:844}),null)
  assert.equal(previewTarget({width:'390',height:844}),null)
  assert.deepEqual(previewTarget({width:258,height:970,input:'touch',from:'wide',userAgent:'other'}),
    {width:258,height:970,input:'touch',from:'wide'})
})
