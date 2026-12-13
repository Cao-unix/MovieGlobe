import test from 'node:test'
import assert from 'node:assert/strict'
import {setImmediate as tick} from 'node:timers/promises'
import worker, {readPage} from '../server/worker.mjs'

const origin='https://cao-unix.github.io'
const valid={id:'sample_viewer-1',start:0}
const item=(id=101)=>`
  <div class="item comment-item" data-id="${id}">
    <a href="https://movie.douban.com/subject/${id}/">
      <img width="75" src="https://img3.doubanio.com/view/photo/s_ratio_poster/public/sample.jpg">
      <em>夜色&nbsp;&amp; 月光 / Moon &#x26; Light &#33;</em>
    </a>
    <li class="intro"> 2021-09-12 / 某位演员</li>
    <span class="rating5-t"></span>
    <span class="date">2023-01-03</span>
    <span class="comment">不要收录这条短评</span>
  </div>`

const html=(total=1,content=item(),next=null)=>`<!doctype html><html><head>
  ${next===null?'':`<link rel="next" href="/people/test/collect?start=${next}&amp;sort=time">`}
  </head><body><h1>影迷看过的影视 (${total})</h1>${content}</body></html>`

function send(body=valid,headers={}){
  return worker.fetch(new Request('https://service.example/page',{
    method:'POST',headers:{Origin:origin,...headers},body:typeof body==='string'?body:JSON.stringify(body)
  }))
}

test('只导出公开展示字段，解析电影 ID、译名、原名、年份、封面和字符实体',()=>{
  const value=readPage(html(),0)
  assert.deepEqual(value,{start:0,total:1,next:null,rows:[{
    id:'101',title:'夜色 & 月光',originalTitle:'Moon & Light !',year:2021,
    cover_url:'https://img3.doubanio.com/view/photo/s_ratio_poster/public/sample.jpg'
  }]})
  assert.doesNotMatch(JSON.stringify(value),/短评|影迷|rating|2023-01-03|演员/)
  const simple=html().replace('影视 (1)','电影（1）').replace('2021-09-12','无日期')
    .replace('img3.doubanio.com','example.invalid').replace(' / Moon &#x26; Light &#33;','')
  const row=readPage(simple,0).rows[0]
  assert.equal(row.originalTitle,'')
  assert.equal(row.cover_url,'')
  assert.equal(row.year,null)
})

test('分页按偏移量推进，私密条目可使公开页不足十五部或整页为空',()=>{
  const full=Array.from({length:15},(_,i)=>item(100+i)).join('')
  assert.equal(readPage(html(31,full,15),0).next,15)
  assert.deepEqual(readPage(html(31,'',30),15),{start:15,total:31,rows:[],next:30})
  assert.equal(readPage(html(31,item(120)),30).next,null)
  assert.deepEqual(readPage(html(0,''),0),{start:0,total:0,rows:[],next:null})
})

test('不把登录页、异常偏移量、错误下一页、残缺或重复条目判为成功',()=>{
  const tooMany=Array.from({length:16},(_,i)=>item(100+i)).join('')
  for(const [body,start=0] of [
    ['<h1>请登录</h1>'],[html(),15],[html(31,item(),30)],[html(16,item())],
    [html(1,item(),15)],[html(2,item()+item())],[html(1,item()+item(102))],
    [html(16,tooMany,15)],[html().replace('subject/101','subject/abc')],
    [html().replace(/<em>.*?<\/em>/,'')]
  ])assert.throws(()=>readPage(body,start),/unreadable/)
})

test('跨站、非文本、超大请求、错误 ID 及非法页号在读取前返回',async t=>{
  const upstream=t.mock.method(globalThis,'fetch',async()=>new Response(html()))
  assert.equal((await send(valid,{Origin:'https://outside.example'})).status,403)
  assert.equal((await send(valid,{'Content-Type':'application/json'})).status,400)
  for(const data of ['{',null,' '.repeat(300),{...valid,id:'a'.repeat(49)},
    {...valid,id:'https://example.org/'},{...valid,id:'观众'},{...valid,id:5},
    {...valid,start:1},{...valid,start:-15},{...valid,start:100005},{...valid,start:'15'}
  ])assert.equal((await send(data)).status,400)
  assert.equal((await worker.fetch(new Request('https://service.example/page'))).status,404)
  assert.equal(upstream.mock.callCount(),0)
})

test('只请求固定的豆瓣公开列表地址，不转发访客凭证或响应中的私密字段',async t=>{
  const upstream=t.mock.method(globalThis,'fetch',async()=>new Response(html(16,item(500))))
  const response=await send({...valid,start:15,url:'https://outside.example/'},{
    Cookie:'fake=bogus',Authorization:'Bearer synthetic'
  })
  assert.equal(response.status,200)
  assert.equal(response.headers.get('Cache-Control'),'no-store')
  assert.equal(response.headers.get('Access-Control-Allow-Origin'),origin)
  const data=await response.json()
  assert.equal(data.start,15)
  assert.equal(data.rows[0].id,'500')
  assert.doesNotMatch(JSON.stringify(data),/短评|synthetic|bogus/)
  assert.equal(upstream.mock.callCount(),1)
  const [target,options]=upstream.mock.calls[0].arguments
  const url=new URL(target)
  assert.equal(url.origin,'https://movie.douban.com')
  assert.equal(url.pathname,'/people/sample_viewer-1/collect')
  assert.equal(url.searchParams.get('start'),'15')
  assert.equal(options.redirect,'manual')
  assert.ok(options.signal instanceof AbortSignal)
  assert.doesNotMatch(JSON.stringify(options.headers),/cookie|authorization/i)
})

test('单个来源短时间重复读取会触发 429',async t=>{
  const upstream=t.mock.method(globalThis,'fetch',async()=>new Response(html()))
  const headers={'CF-Connecting-IP':'192.0.2.1'}
  t.mock.method(Date,'now',()=>100000)
  assert.equal((await send(valid,headers)).status,200)
  assert.equal((await send(valid,headers)).status,429)
  assert.equal(upstream.mock.callCount(),1)
})

test('同一请求共享在途结果，最多并行读取十页，完成后释放并发额度',async t=>{
  let resume
  const gate=new Promise(resolve=>{resume=resolve})
  const upstream=t.mock.method(globalThis,'fetch',async()=>{await gate;return new Response(html())})
  const batch=Array.from({length:10},(_,n)=>send({id:'user'+n,start:0}))
  const duplicate=send({id:'user0',start:0})
  const overLimit=send({id:'user10',start:0})
  await tick()
  resume()
  assert.equal((await overLimit).status,429)
  for(const response of await Promise.all([...batch,duplicate]))assert.equal(response.status,200)
  assert.equal(upstream.mock.callCount(),10)
  assert.equal((await send({id:'user10',start:0})).status,200)
  assert.equal(upstream.mock.callCount(),11)
})

test('上游拒绝、重定向、限流、超时或页面异常时终止，不泄露原始响应',async t=>{
  let reply
  const upstream=t.mock.method(globalThis,'fetch',async()=>reply())
  const secret='synthetic-content'
  for (const [status,expected] of [[302,403],[403,403],[404,404],[429,429],[500,503],[200,502]]){
    reply=()=>new Response(secret,{status})
    const response=await send()
    assert.equal(response.status,expected)
    assert.ok(!(await response.text()).includes(secret))
  }
  reply=()=>{throw new DOMException(secret,'TimeoutError')}
  assert.equal((await send()).status,504)
  reply=()=>{throw new Error(secret)}
  assert.equal((await send()).status,503)
  assert.equal(upstream.mock.callCount(),8)
})
