// Bundle a Worker ES module without any third-party runtime dependencies.
// Precompute unique title keys at build time. Lazily parse only the data the
// worker isolate needs. Both paths use the same matcher as local file imports.
import {readFileSync,writeFileSync} from 'node:fs'
import {resolve} from 'node:path'
import {fileURLToPath} from 'node:url'
import {normalize} from '../web/library.mjs'
const read=path=>readFileSync(new URL(path,import.meta.url),'utf8')
const source=read('./worker.mjs')
const marker='function locatePage(data){return data}'
if(!source.includes(marker))throw Error('Worker insertion point not found')
const snapshot={}
const byName=Object.create(null)
const idRows=JSON.parse(read('../web/data/locations.json'))
const extra=JSON.parse(read('../web/data/fallback.json'))
for (const [id,,,lat,lng,place,qid] of idRows)snapshot[id]=[lat,lng,place,qid]
for (const [,name,year,lat,lng,place,qid,original] of extra) {
  if(!year)continue
  const record=[lat,lng,place,qid]
  for(const text of new Set([name,original].map(normalize).filter(Boolean))){
    const key=text+'|'+year
    byName[key]=Object.hasOwn(byName,key)?null:record
  }
}
function enrich(data,ids,titles,normalize) {
  return {...data,located:true,rows:data.rows.map(movie=>{
    const direct=ids[movie.id]
    let point=direct
    if(!point&&movie.year){
      const matches=[movie.title,movie.originalTitle].filter(Boolean)
        .map(s=>titles[normalize(s)+'|'+movie.year]).filter(v=>v!==undefined)
      if(matches.length&&matches.every(r=>r&&r[3]===matches[0]?.[3]))point=matches[0]
    }
    return point ? {...movie,lat:point[0],lng:point[1],location_name:point[2],source:point[3],method:direct?'id':'title'}
                 : {...movie,method:'none'}
  })}
}
export function bundle(){
  const literal=value=>JSON.stringify(JSON.stringify(value))
  const injected=`const norm=${normalize.toString()}
const enrich=${enrich.toString()}
let byId,byName
function locatePage(data){
  byId??=JSON.parse(${literal(snapshot)})
  byName??=JSON.parse(${literal(byName)})
  return enrich(data,byId,byName,norm)
}`
  return source.replace(marker,()=>injected)
}
export function matchPage(data){return enrich(data,snapshot,byName,normalize)}
if(process.argv[1] && fileURLToPath(import.meta.url)===resolve(process.argv[1])){
  const out=resolve(process.argv[2]||'movieglobe-worker.local')
  if(!/[.](?:local|js|mjs)$/.test(out)||out===fileURLToPath(new URL('./worker.mjs',import.meta.url)))throw Error('Choose a new Worker output file')
  writeFileSync(out,bundle())
  console.log('Worker generated for',idRows.length+extra.length,'locations')
}
