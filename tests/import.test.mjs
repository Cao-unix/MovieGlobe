import test from 'node:test'
import assert from 'node:assert/strict'
import {setImmediate as tick} from 'node:timers/promises'
import {account} from '../web/library.mjs'

globalThis.location=new URL('https://site.example/MovieGlobe/')
const {loadPages,requestPage,save,cache,clearCache,archives,archiveAlias,readArchive}=await import('../web/import.mjs')

function page(start,total=48){
  const rows=Array.from({length:Math.min(15,total-start)},(_,n)=>({
    id:String(start+n+1),title:'影片 '+(start+n+1),year:2000,originalTitle:'',cover_url:''
  }))
  return {start,total,rows,next:start+15<total?start+15:null}
}

function run(options){
  return loadPages({gap:0,signal:new AbortController().signal,onPage:()=>{},...options})
}

function storage(t){
  const old=Object.getOwnPropertyDescriptor(globalThis,'localStorage')
  const db=new Map()
  Object.defineProperty(globalThis,'localStorage',{value:{
    getItem:key=>db.get(key)??null,setItem:(key,value)=>db.set(key,value),removeItem:key=>db.delete(key)
  },configurable:true})
  t.after(()=>{
    if(old)Object.defineProperty(globalThis,'localStorage',old)
    else delete globalThis.localStorage
  })
  return db
}

test('缓存断点续读只请求空缺的页，完整缓存不发请求',async t=>{
  storage(t)
  const id='film-fan'
  assert.equal(save(id,[page(30),page(0)]),true)
  const fetched=[],seen=[]
  await run({
    cached:cache(id),
    getPage:async start=>{fetched.push(start);return page(start)},
    onPage:(data,done,total,cached)=>seen.push({data,done,total,cached})
  })
  assert.deepEqual(fetched,[15,45])
  assert.deepEqual(seen.map(row=>row.done),[1,2,3,4])
  assert.ok(seen.every(row=>row.total===4))
  assert.deepEqual(seen.filter(row=>row.cached).map(row=>row.data.start).sort((a,b)=>a-b),[0,30])
  assert.equal(save(id,seen.map(row=>row.data)),true)
  let loaded=0
  await run({cached:cache(id),getPage:()=>assert.fail('不应联网'),onPage:data=>{loaded+=data.rows.length}})
  assert.equal(loaded,48)
})

test('缓存不跨账号使用，过期、格式损坏和浏览器禁止写入时安全退回',t=>{
  const db=storage(t)
  const id='demo'
  save(id,[page(0)])
  assert.deepEqual(cache('someone-else'),[])
  const [key,value]=[...db][0]
  db.set(key,JSON.stringify({...JSON.parse(value),saved:Date.now()-86400001}))
  assert.deepEqual(cache(id),[])
  db.set(key,'bad json')
  assert.deepEqual(cache(id),[])
  clearCache()
  assert.equal(db.size,0)
  t.mock.method(localStorage,'setItem',()=>{throw new Error('quota')})
  assert.equal(save(id,[page(0)]),false)
})

test('首个请求立即启动，后续请求按间隔发出，同时在途至多两页',async()=>{
  const times=[]
  let pending=0,max=0
  await run({gap:18,getPage:async start=>{
    times.push(performance.now())
    max=Math.max(max,++pending)
    if(start>0)await new Promise(resolve=>setTimeout(resolve,30))
    pending--
    return page(start,63)
  }})
  assert.equal(times.length,5)
  assert.ok(max<=2)
  assert.ok(times.at(-1)-times[0]>=55,'后续请求没有按间隔发出')
})

test('空片单只读取首页并报告一次进度',async()=>{
  const progress=[]
  await run({getPage:async start=>page(start,0),onPage:(p,n,total)=>progress.push([p.rows.length,n,total])})
  assert.deepEqual(progress,[[0,1,1]])
})

test('拒绝错误分页、变化中的片单、缓存损坏与重复 ID',async()=>{
  for(const data of [
    {...page(0),next:30},{...page(0),start:15},{...page(0),total:-1},
    {...page(0),total:100001},{...page(0),rows:[page(0).rows[0],page(0).rows[0]]}
  ]) await assert.rejects(run({getPage:async start=>start===0?data:page(start)}))
  await assert.rejects(run({getPage:async start=>page(start,start===0?48:47)}))
  await assert.rejects(run({getPage:async start=>start===15?{...page(15),rows:page(0).rows}:page(start)}))
  await assert.rejects(run({cached:[{...page(0),next:999}],getPage:async start=>page(start)}))
})

test('限流错误阻止同批仍在运行的请求写入结果或继续翻页',async()=>{
  const calls=[],appended=[]
  const error=Object.assign(new Error('limited'),{status:429})
  const job=run({
    getPage:async start=>{
      calls.push(start)
      if(start===15)throw error
      if(start===30)await tick()
      return page(start,125)
    },
    onPage:p=>appended.push(p.start)
  })
  await assert.rejects(job,e=>e.status===429)
  await tick()
  await tick()
  assert.ok(calls.every(start=>start<=30))
  assert.deepEqual(appended,[0])
})

test('启动前和读取途中均可取消，已取消的结果不写入',async()=>{
  const controller=new AbortController()
  const seen=[]
  await assert.rejects(run({
    signal:controller.signal,
    getPage:async start=>{controller.abort();return page(start)},
    onPage:p=>seen.push(p)
  }),{name:'AbortError'})
  await assert.rejects(run({signal:controller.signal,getPage:()=>assert.fail('不应联网')}),{name:'AbortError'})
  assert.deepEqual(seen,[])
})

test('读取接口仅发送公开 ID 和偏移量，匿名请求，状态码与中文提示一致',async t=>{
  let status=200
  t.mock.method(globalThis,'fetch',async(url,options)=>{
    assert.equal(new URL(url).protocol,'https:')
    assert.equal(new URL(url).pathname,'/page')
    assert.equal(options.method,'POST')
    assert.equal(options.credentials,'omit')
    assert.equal(options.referrerPolicy,'no-referrer')
    assert.deepEqual(JSON.parse(options.body),{id:'viewer',start:15})
    return Response.json(status===200?page(15):{error:'untrusted'}, {status})
  })
  const read=()=>requestPage('viewer',15,new AbortController().signal)
  assert.deepEqual(await read(),page(15))
  for(const [code,hint] of [[403,/开放|登录/],[404,/用户|ID/],[429,/限流/],[502,/片单/],[504,/超时/]]){
    status=code
    await assert.rejects(read(),e=>e.status===code && hint.test(e.message) && !e.message.includes('untrusted'))
  }
})

test('仅 @别名 读取副本，普通豆瓣用户名和主页链接不会混用',()=>{
  assert.equal(archiveAlias('  @Ashuuu '),'ashuuu')
  assert.equal(account('@ashuuu'),'')
  for(const input of ['ashuuu','https://www.douban.com/people/ashuuu/']){
    assert.equal(account(input),'ashuuu')
    assert.equal(archiveAlias(input),'')
  }
  for(const input of ['@not-found','@@ashuuu','@ashuuu/','@ashuuu?query','123456789'])assert.equal(archiveAlias(input),'')
})

test('只有已关联的公开网站可作为副本，过滤非电影、评分和短评',async t=>{
  const owner=archiveAlias('@ashuuu')
  const {base}=archives.get(owner)
  let requests=0
  t.mock.method(globalThis,'fetch',async (url,options)=>{
    ++requests
    assert.equal(url,base+'data/works.json')
    assert.equal(options.credentials,'omit')
    assert.equal(options.referrerPolicy,'no-referrer')
    assert.equal(options.redirect,'error')
    return Response.json([{kind:'book',id:'book-101',title:'Book'},
      {kind:'movie',id:'movie-23',title:'Example',year:'1997',rating:4,comment:'Private',creator:'Director',date:'2025-01-01',originalTitle:'Film'}])
  })
  const signal=new AbortController().signal
  await assert.rejects(readArchive('unrelated',signal))
  const rows=await readArchive(owner,signal)
  assert.equal(requests,1)
  assert.deepEqual(rows,[{id:'23',title:'Example',year:1997,originalTitle:'Film',cover_url:base+'assets/covers/movie-23.webp'}])
})
