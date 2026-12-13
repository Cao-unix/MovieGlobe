// Stateless public-list reader. Never accept a visitor-controlled URL, cookie or authorization header.
const origin = 'https://cao-unix.github.io'
const home = origin + '/MovieGlobe/'
const quota = new Map()
const running = new Map()
const errors = {400:'invalid',403:'denied',404:'missing',429:'limited',502:'unreadable',503:'unavailable',504:'timeout'}
const respond = (data, status = 200) => Response.json(data, {status,headers:{
  'Access-Control-Allow-Origin':origin, 'Cache-Control':'no-store',
  'X-Content-Type-Options':'nosniff', 'Referrer-Policy':'no-referrer',
  'X-Robots-Tag':'noindex', 'Vary':'Origin'
}})
const error = status => respond({error:errors[status]},status)

function plain(html='') {
  const entities={amp:'&',lt:'<',gt:'>',quot:'"',apos:"'",nbsp:' '}
  return html.replace(/<[^>]*>/g,'').replace(/&(#x[\da-f]+|#\d+|\w+);/gi,(all,key)=>{
    if(key[0]!=='#')return entities[key]??all
    const cp=Number(key.slice(1).replace(/^x/i,'0x'))
    return cp>0 && cp<=0x10ffff ? String.fromCodePoint(cp) : ''
  }).replace(/\s+/g,' ').trim()
}

export function readPage(html,start) {
  const heading=plain(html.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i)?.[1])
  const match=heading.match(/看过的(?:影视|电影)\s*[(（](\d+)[)）]/)
  if(!match)throw Error('unreadable')
  const total=Number(match[1])
  if(!Number.isSafeInteger(total)||start>total)throw Error('unreadable')
  const rows=[]
  for(const part of html.split(/<div class="item comment-item"[^>]*>/).slice(1)){
    const id=part.match(/href="https:\/\/movie\.douban\.com\/subject\/(\d+)\//)?.[1]
    const [title,originalTitle='']=plain(part.match(/<em>([\s\S]*?)<\/em>/)?.[1]).split(' / ')
    const year=Number(part.match(/class="intro">\s*((?:18|19|20)\d{2})\b/)?.[1])||null
    const cover=part.match(/<img [^>]*src="(https:\/\/img\d*\.doubanio\.com\/view\/[^"]{1,210})"/)?.[1]??''
    if(!id||!title||title.length>500)throw Error('unreadable')
    rows.push({id,title,originalTitle,year,cover_url:cover})
  }
  if(rows.length>15 || new Set(rows.map(r=>r.id)).size!==rows.length)throw Error('unreadable')
  const next=start+15<total ? start+15:null
  const link=html.match(/<link rel="next" href="[^"]*?[?&]start=(\d+)/)
  if(next!== (link?Number(link[1]):null) || rows.length>total-start)throw Error('unreadable')
  return {total,start,next,rows}
}

async function load(id,start) {
  const base='https://movie.douban.com/people/'+id+'/collect'
  const url=base+(start?'?start='+start+'&sort=time&mode=grid&filter=all&type=all':'')
  const response=await fetch(url,{redirect:'manual',signal:AbortSignal.timeout(12500),headers:{'Accept':'text/html','Accept-Language':'zh-CN,zh;q=0.9'}})
  if(!response.ok) return {status:response.status===404?404:response.status===429?429:response.status===403||response.status===302?403:503}
  return {data:readPage(await response.text(),start)}
}

// The deployment build injects the data snapshot. Local dev uses the browser catalog.
function locatePage(data){return data}

export default {
  async fetch(request){
    const path=new URL(request.url).pathname
    if(path==='/' && request.method==='GET')return Response.redirect(home,302)
    if(path!=='/page'||request.method!=='POST')return error(404)
    if(request.headers.get('Origin')!==origin)return error(403)
    if(!/^text\/plain\b/.test(request.headers.get('Content-Type')||'')||Number(request.headers.get('Content-Length'))>256)return error(400)
    let id,start
    try {
      const raw=await request.text()
      if(raw.length>256) return error(400)
      ;({id,start}=JSON.parse(raw))
    }catch{return error(400)}
    if(typeof id!=='string'||!/^[\w-]{1,48}$/.test(id)||!Number.isSafeInteger(start)||start<0||start%15||start>99990)return error(400)
    // Small, transient per-isolate limiter. Nothing from the request goes into a log or database.
    const ip=request.headers.get('CF-Connecting-IP')
    if(ip){
      const now=Date.now()
      if(quota.size>=3000)for(const [key,t] of quota)if(t<=now)quota.delete(key)
      if((quota.get(ip)||0)>now)return error(429)
      if(quota.size<3000)quota.set(ip,now+950)
    }
    const key=id+'/'+start
    if(!running.has(key)){
      if(running.size>=10)return error(429)
      running.set(key,load(id,start).finally(()=>running.delete(key)))
    }
    try{
      const {status,data}=await running.get(key)
      return status?error(status):respond(locatePage(data))
    }catch(e){return error(e.name==='TimeoutError'?504:e.message==='unreadable'?502:503)}
  }
}
