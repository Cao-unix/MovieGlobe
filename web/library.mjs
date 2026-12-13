export function account(input) {
  let raw=input.trim()
  if(/^https?:\/\//i.test(raw)){
    let url
    try{url=new URL(raw)}catch{return ''}
    if(!/^(?:www\.|movie\.|m\.)?douban\.com$/.test(url.hostname)||url.username||url.password||url.port)return ''
    raw=url.pathname.match(/^\/people\/([\w-]{1,48})(?:\/|$)/)?.[1]||''
  }
  return /^[\w-]{1,48}$/.test(raw) ? raw : ''
}
export const normalize=s=>String(s||'').normalize('NFKC').toLowerCase().replace(/[\s\p{P}]/gu,'')
const names=row=>[...new Set([row[1],row[7]].filter(Boolean).map(normalize).filter(Boolean))]
const key=(s,y)=>s+'|'+y

export function catalog(primary,secondary=[]) {
  const ids=new Map(primary.map(r=>[r[0],r]))
  const alt=new Map()
  for(const r of secondary){
    if(!r[2])continue
    for(const name of names(r)){
      const k=key(name,r[2])
      alt.set(k,alt.has(k)?null:r)
    }
  }
  return movie=>{
    const exact=ids.get(movie.id)
    let row=exact
    if(!row && movie.year) {
      const matches=new Set([movie.title,movie.originalTitle].filter(Boolean)
        .map(s=>alt.get(key(normalize(s),movie.year))).filter(v=>v!==undefined))
      if(matches.size===1) row=matches.values().next().value
    }
    if(!row)return {...movie,method:'none'}
    return {...movie,lat:row[3],lng:row[4],location_name:row[5],source:row[6],method:exact?'id':'title'}
  }
}

export const mapped=m=>Number.isFinite(m.lat)&&Number.isFinite(m.lng)
export function prepare(m) {
  return {...m,searchKey:normalize([m.title,m.originalTitle,m.year,m.location_name].filter(Boolean).join(' '))}
}

// Cache normalized text once. Use the smallest posting list for longer queries, then
// verify the original substring so repeated bigrams cannot cause false hits.
export class FilmIndex {
  all=[]
  postings=new Map()
  add(movies) {
    for(const movie of movies){
      const m=prepare(movie), s=m.searchKey
      this.all.push(m)
      const keys=new Set()
      for(let i=0;i<s.length-1;i++) keys.add(s.slice(i,i+2))
      for(const k of keys) {
        let list=this.postings.get(k)
        if(!list)this.postings.set(k,list=[])
        list.push(m)
      }
    }
  }
  find(input='') {
    const q=normalize(input)
    if(!q)return this.all
    let candidates=this.all
    for(let i=0;i<q.length-1;i++) {
      const list=this.postings.get(q.slice(i,i+2))
      if(!list)return []
      if(list.length<candidates.length)candidates=list
    }
    return candidates.filter(m=>m.searchKey.includes(q))
  }
}

export function decodeFile(raw) {
  const items=Array.isArray(raw)?raw:raw?.movies
  if(!Array.isArray(items)||items.length>30000)throw Error('请选用包含影片列表的 JSON 文件，最多 3 万条。')
  const out=new Map()
  for(const data of items){
    if(!data||typeof data.title!=='string'||!data.title.trim()||data.kind&&data.kind!=='movie')continue
    const subject=String(data.douban_id||data.id||'').replace(/^movie-/,'')
    const id=/^\d{1,14}$/.test(subject)?subject:'local-'+out.size
    const cover=String(data.cover_url||data.cover||'')
    const m={id,title:data.title.slice(0,300),originalTitle:String(data.originalTitle||'').slice(0,300),
      year:/^(18|19|20)\d{2}$/.test(data.year)?Number(data.year):null,
      cover_url:/^https:\/\/(?:img\d*\.doubanio\.com|image\.tmdb\.org)\/[^?#\s]{1,250}$/.test(cover)?cover:''}
    if(mapped(data)&&Math.abs(data.lat)<=90&&Math.abs(data.lng)<=180) {
      Object.assign(m,{lat:data.lat,lng:data.lng,location_name:String(data.location_name||'自带坐标').slice(0,180),method:'file'})
      if(/^Q\d+$/.test(data.source))m.source=data.source
    }
    out.set(id,m)
  }
  if(!out.size)throw Error('文件里没有可读取的影片。')
  return [...out.values()]
}
