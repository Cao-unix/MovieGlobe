import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {catalog} from '../web/library.mjs'
import {matchPage,bundle} from '../server/bundle.mjs'

test('线上和本地索引按编号、片名和年份的匹配结果一致',async()=>{
  const load=name=>JSON.parse(readFileSync(new URL('../web/data/'+name+'.json',import.meta.url)))
  const direct=load('locations'),fallback=load('fallback'),match=catalog(direct,fallback)
  const rows=direct.concat(fallback).map(([id,title,year,,,,,originalTitle],i)=>({id:id||String(9000000000+i),title,year,originalTitle}))
  const data=matchPage({rows})
  assert.equal(data.located,true)
  assert.deepEqual(data.rows,rows.map(match))
  const worker=await import('data:text/javascript;base64,'+Buffer.from(bundle()).toString('base64'))
  assert.equal(typeof worker.default.fetch,'function')
})
