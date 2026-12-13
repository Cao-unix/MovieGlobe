// Start the first page immediately, then pace new requests. Two slots let one
// slow page finish while the next page starts. Never race through an upstream limit.
const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms))
export async function loadPages({getPage,cached=[],onPage,signal,gap=2000}){
  const stop=new AbortController()
  signal=AbortSignal.any([signal,stop.signal])
  const byStart=new Map(cached.map(p=>[p.start,p]))
  let last=-Infinity
  async function page(start){
    signal.throwIfAborted()
    if(byStart.has(start))return validate(byStart.get(start),start)
    const due=Math.max(performance.now(),last+gap)
    last=due
    if(due>performance.now())await sleep(due-performance.now())
    signal.throwIfAborted()
    last=Math.max(last,performance.now())
    const data=await getPage(start,signal)
    return validate(data,start)
  }
  function validate(data,start) {
    if(data.start!==start||!Array.isArray(data.rows)||!Number.isSafeInteger(data.total)||data.rows.length>15||new Set(data.rows.map(m=>m.id)).size!==data.rows.length||data.total<0||data.total>100000||
       data.next!==(start+15<data.total?start+15:null))throw Error('豆瓣分页暂时异常，请稍后重新读取。')
    return data
  }
  const first=await page(0)
  const pages=Math.max(1,Math.ceil(first.total/15))
  let done=0
  const seen=new Set()
  async function append(data) {
    signal.throwIfAborted()
    if(data.total!==first.total||data.rows.some(r=>seen.has(r.id)))throw Error('片单发生变化，请重新读取。')
    for(const m of data.rows)seen.add(m.id)
    await onPage(data,++done,pages,byStart.has(data.start))
  }
  await append(first)
  let cursor=1
  async function worker(){
    while(cursor<pages){
      const p=cursor++
      await append(await page(p*15))
    }
  }
  try{await Promise.all([worker(),worker()])}catch(error){stop.abort();throw error}
}

const remote='https://movieglobe.blossomingmap32.chatgpt.site/page'
const api=['localhost','127.0.0.1','[::1]'].includes(location.hostname)?'/page':remote
export async function requestPage(id,start,signal) {
  const response=await fetch(api,{method:'POST',body:JSON.stringify({id,start}),referrerPolicy:api==='/page'?'same-origin':'no-referrer',
    credentials:'omit',signal:AbortSignal.any([signal,AbortSignal.timeout(20000)])})
  if(!response.ok) {
    const error=new Error(({
      404:'没有找到该用户，请核对豆瓣 ID。',
      403:'豆瓣暂未开放这份片单，可能需要登录或稍后重试。',
      429:'豆瓣或读取服务暂时限流，请稍后继续。',
      502:'未读到公开片单，请检查 ID、公开设置或稍后再试。',
      504:'豆瓣响应超时，请稍后继续。'
    })[response.status]||'暂时无法连接豆瓣，请稍后继续。')
    error.status=response.status
    throw error
  }
  return response.json()
}

// One recent import, accessible only in this browser. Do not store reviews or ratings.
const CACHE='movieglobe:public:v1'
export function cache(id) {
  try{
    const data=JSON.parse(localStorage.getItem(CACHE))
    if(data?.id===id && data.saved>Date.now()-86400000 && Array.isArray(data.pages))return data.pages
  }catch{}
  return []
}
export function save(id,pages) {
  try {localStorage.setItem(CACHE,JSON.stringify({id,saved:Date.now(),pages}));return true}
  catch{return false}
}
export function clearCache(){
  try{localStorage.removeItem(CACHE)}catch{}
}

// The archive namespace is independent of Douban usernames. Only fetch configured sites.
export const archives=new Map([
  ['ashuuu',{name:'Ashuuu',base:'https://cao-unix.github.io/myfantasy/'}]
])
export function archiveAlias(input){
  const alias=input.trim().match(/^@([\w-]{1,48})$/)?.[1].toLowerCase()
  return archives.has(alias)?alias:''
}
export async function readArchive(alias,signal){
  const base=archives.get(alias)?.base
  if(!base)throw Error('没有关联的公开片单。')
  const response=await fetch(base+'data/works.json',{credentials:'omit',redirect:'error',
    referrerPolicy:'no-referrer',signal:AbortSignal.any([signal,AbortSignal.timeout(18000)])})
  if(!response.ok)throw Error('暂时无法访问个人主页片单。')
  const items=await response.json()
  const movies=[]
  for(const item of items){
    if(item.kind!=='movie'||!/^movie-\d{1,14}$/.test(item.id)||typeof item.title!=='string')continue
    movies.push({id:item.id.slice(6),title:item.title,year:/^\d{4}$/.test(item.year)?Number(item.year):null,
      originalTitle:String(item.originalTitle||''),cover_url:base+'assets/covers/'+item.id+'.webp'})
  }
  if(!movies.length)throw Error('暂未找到可用的主页片单。')
  return movies
}
