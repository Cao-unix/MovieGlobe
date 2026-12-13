import {createGlobe} from './globe.mjs'
import {icon,esc,$,poster,addExamples,toast,sky,info} from './ui.mjs'
import {account,FilmIndex,catalog,decodeFile,mapped} from './library.mjs'
import {loadPages,requestPage,cache,save,clearCache,archives,archiveAlias,readArchive} from './import.mjs'
import sample from './sample.mjs'

for(const el of document.querySelectorAll('[data-icon]'))el.innerHTML=icon(el.dataset.icon)
document.addEventListener('error',e=>{if(e.target.matches?.('.poster img'))e.target.remove()},true)
sky()
addExamples(sample)
$('#covers').innerHTML=sample.slice(0,3).map(poster).join('')
let rotation=true,mode='landing',filter='all',user='',controller,selected,group=[],index,shown=[],limit,matchTask
const action=name=>document.querySelector('[data-action="'+name+'"]')
const globe=createGlobe($('#globe'),{
  onRotateChange(value){
    rotation=value
    const button=action('rotate')
    button.title=value?'暂停自转':'开始自转'
    button.setAttribute('aria-label',button.title)
    button.setAttribute('aria-pressed',String(value))
    button.innerHTML=icon(value?'pause':'play')
  },
  onSelect(movie,items){
    if(mode==='landing')example(false)
    choose(movie,items)
  }
})
globe.setMovies(sample)
const list=$('#list'),search=$('#search'),progress=$('progress'),detail=$('#detail')
const buttonMovie=movie=>`<button class="row" data-id="${esc(movie.id)}" aria-current="${selected?.id===movie.id}">
  ${poster(movie)}<span><strong>${esc(movie.title)}</strong><small>${mapped(movie)?'<i class="pin"></i>'+esc(movie.location_name):'暂无取景地'}</small></span>
  <span class="year">${esc(movie.year)}</span></button>`

function hideDetail(){
  selected=null
  group=[]
  detail.hidden=true
  $('.row[aria-current=true]')?.setAttribute('aria-current','false')
  globe.focus(null)
}

function choose(movie,items){
  selected=movie
  group=items||shown.filter(m=>mapped(m)&&m.lat===movie.lat&&m.lng===movie.lng)
  $('.row[aria-current=true]')?.setAttribute('aria-current','false')
  list.querySelector('[data-id="'+CSS.escape(movie.id)+'"]')?.setAttribute('aria-current','true')
  globe.focus(mapped(movie)?movie:null)
  const matchLabel={id:'豆瓣编号匹配',title:'片名与年份匹配',file:'文件自带坐标',none:'缺少可靠的取景记录'}[movie.method]
  detail.innerHTML=`<button class="dismiss" aria-label="关闭影片" data-action="dismiss">${icon('x')}</button>
    ${poster(movie)}<div><h3>${esc(movie.title)}</h3>
    <p>${movie.year?esc(movie.year)+' · ':''}${matchLabel||''}</p>
    ${mapped(movie)?`<p class="place">${esc(movie.location_name)}</p>`:''}
    ${/^\d+$/.test(movie.id)?`<a href="https://movie.douban.com/subject/${movie.id}/" target="_blank" rel="noopener">豆瓣 ↗</a>`:''}
    ${/^Q\d+$/.test(movie.source)?`<a href="https://www.wikidata.org/wiki/${movie.source}#P915" target="_blank" rel="noopener">取景出处 ↗</a>`:''}
    ${group.length>1?`<button data-action="cycle" class="cycle">附近 ${group.findIndex(m=>m.id===movie.id)+1}/${group.length} →</button>`:''}</div>`
  detail.hidden=false
}

function appendRows(){
  list.querySelector('.more')?.remove()
  const batch=shown.slice(limit,limit+(32-limit%32))
  limit+=batch.length
  list.insertAdjacentHTML('beforeend',batch.map(buttonMovie).join(''))
  if(limit<shown.length)list.insertAdjacentHTML('beforeend','<button class="more" data-action="more">加载更多影片 ↓</button>')
}
function render(reset=false){
  const all=index.find(search.value)
  const geo=all.filter(mapped)
  const counts={all:all.length,located:geo.length,missing:all.length-geo.length}
  for(const el of document.querySelectorAll('[data-filter]')){
    el.setAttribute('aria-pressed',el.dataset.filter===filter)
    el.querySelector('span').textContent=counts[el.dataset.filter]
  }
  const next=filter==='all'?all:filter==='located'?geo:all.filter(m=>!mapped(m))
  if(selected&&!next.some(m=>m.id===selected.id))hideDetail()
  globe.setMovies(filter==='missing'?[]:geo)
  shown=next
  if(reset||!limit) {
    list.replaceChildren()
    limit=0
    list.scrollTop=0
  }
  if(!shown.length){
    list.innerHTML='<p>'+(index.all.length?'没有符合条件的影片。':controller?'正在读取影片…':'暂无公开影片。')+'</p>'
    return
  }
  list.querySelector('p')?.remove()
  if(!limit||limit<32)appendRows()
  else if(limit<shown.length&&!list.querySelector('.more'))list.insertAdjacentHTML('beforeend','<button class="more" data-action="more">加载更多影片 ↓</button>')
}
function state(text,{retry=false,busy=false,ratio=0}={}){
  $('#progress-text').textContent=text
  $('#resume').hidden=!retry
  $('#stop').hidden=!busy
  progress.hidden=!busy
  progress.value=ratio
  action('refresh').disabled=busy
  action('download').disabled=!index?.all.length
}
function cancel(){controller?.abort();controller=null}
function begin(next,id='',reset=true){
  cancel()
  hideDetail()
  mode=next
  user=id
  const home=mode==='landing'
  document.body.classList.toggle('exploring',!home)
  $('#intro').hidden=!home
  $('#results').hidden=home
  $('#error').hidden=true
  action('refresh').hidden=!id
  action('refresh').title=mode==='archive'?'重新读取公开副本':'重新读取豆瓣'
  action('refresh').setAttribute('aria-label',action('refresh').title)
  action('share').hidden=mode==='file'
  filter='all'
  search.value=''
  index=new FilmIndex()
  shown=[]
  list.replaceChildren()
  limit=0
  window.scrollTo(0,0)
  if(reset)globe.home()
  if(home)globe.setRotating(!matchMedia('(prefers-reduced-motion: reduce)').matches)
  globe.setMovies(home?sample:[])
  const owner=mode==='archive'?archives.get(id).name:id
  $('#label').textContent=mode==='example'?'示例片单':mode==='file'?'我的片单':owner+' 的电影地球'
  document.title=home?'MovieGlobe · 电影地球':$('#label').textContent+' · MovieGlobe'
  const hash=mode==='archive'?'#archive/'+id:id?'#u/'+id:mode==='example'?'#example':''
  history.replaceState(null,'',location.pathname+location.search+hash)
}
function summary(prefix=''){
  const count=index.all.filter(mapped)
  const places=new Set(count.map(m=>m.lat+','+m.lng))
  state(prefix+index.all.length+' 部影视 · '+places.size+' 个取景地')
}
function example(reset=true){
  begin('example','',reset)
  index.add(sample)
  summary()
  render(true)
}

async function matcher(){
  if(!matchTask){
    const load=async name=>{
      const response=await fetch('./data/'+name+'.json')
      if(!response.ok)throw Error('取景地索引暂时无法加载，请稍后重试。')
      return response.json()
    }
    matchTask=Promise.all([load('locations'),load('fallback')]).then(parts=>catalog(...parts)).catch(e=>{matchTask=null;throw e})
  }
  return matchTask
}

function describe(error){
  if(error.name==='TimeoutError')return '读取超时，稍后可从这里继续。'
  if(error.name==='TypeError')return '网络连接失败，请检查网络后继续。'
  return error.message||'读取失败，请稍后重试。'
}
async function archive(alias){
  begin('archive',alias)
  const task=controller=new AbortController()
  const {signal}=task
  state('读取个人主页公开片单…',{busy:true})
  render(true)
  try{
    const [rows,locate]=await Promise.all([readArchive(alias,signal),matcher()])
    if(signal.aborted)return
    index.add(rows.map(locate))
    controller=null
    render(true)
    summary('个人主页副本 · ')
  }catch(error){
    if(signal.aborted)return
    cancel()
    render()
    state(describe(error),{retry:true})
  }
}
async function read(id,fresh=false){
  begin('online',id)
  const task=controller=new AbortController()
  const {signal}=task
  const old=fresh?[]:cache(id)
  const stored=[]
  let buffered=[],scheduled=false,first=true,total=0
  function flush(){
    scheduled=false
    if(!buffered.length||signal.aborted)return
    index.add(buffered)
    buffered=[]
    render(first)
    first=false
    action('download').disabled=!index.all.length
  }
  state(old.length?'加载本地片单…':'读取公开片单…',{busy:true})
  render(true)
  try{
    await loadPages({
      getPage:(start,signal)=>requestPage(id,start,signal),
      cached:old,signal,
      async onPage(data,done,pages,hit){
        total=data.total
        stored.push(data)
        if(!hit)save(id,stored)
        const rows=data.located?data.rows:data.rows.map(await matcher())
        if(signal.aborted)return
        buffered.push(...rows)
        if(!scheduled){scheduled=true;requestAnimationFrame(flush)}
        state(`正在读取 · ${done} / ${pages} 页`,{busy:true,ratio:done/pages})
      }
    })
    if(signal.aborted)return
    flush()
    controller=null
    if(!index.all.length){
      render()
      state('暂未找到公开的「看过」记录。')
    }else summary((old.length===stored.length?'本地缓存 · ':'')+(index.all.length<total?'公开可读 ':''))
  }catch(error){
    if(signal.aborted)return
    flush()
    cancel()
    if(!index.all.length)render()
    state(describe(error),{retry:true})
  }
}
async function fileInput(file){
  if(!file)return
  if(file.size>16*1024*1024)return toast('请选择小于 16 MB 的 JSON 文件。')
  try{
    const rows=decodeFile(JSON.parse(await file.text()))
    const locate=rows.every(mapped)?null:await matcher()
    begin('file')
    index.add(rows.map(m=>mapped(m)?m:locate(m)))
    render(true)
    summary()
  }catch(e){toast(e instanceof SyntaxError?'文件格式有误，请使用 JSON 片单。':describe(e))}
}
function download(){
  const link=document.createElement('a')
  const movies=index.all.map(({searchKey,...m})=>({...m,douban_id:/^\d+$/.test(m.id)?m.id:undefined}))
  const url=URL.createObjectURL(new Blob([JSON.stringify({movies},null,2)],{type:'application/json'}))
  link.href=url
  link.download='movieglobe-'+(user||mode)+'.json'
  link.click()
  setTimeout(()=>URL.revokeObjectURL(url),2000)
}
function modal(content){
  $('#dialog-body').innerHTML=content
  $('dialog').showModal()
}
const reload=fresh=>mode==='archive'?archive(user):read(user,fresh)
const actions={
  landing:()=>begin('landing'),
  help:()=>modal(info.help),
  sources:()=>modal(info.sources),
  close:()=>$('dialog').close(),
  clear:()=>{clearCache();$('dialog').close();toast('本地片单缓存已清除')},
  import:()=>$('#file').click(),example:()=>example(),
  rotate:()=>globe.setRotating(!rotation),
  plus:()=>globe.zoom(1.25),minus:()=>globe.zoom(.8),
  home:()=>{hideDetail();globe.home()},
  dismiss:hideDetail,more:appendRows,download,
  cycle:()=>choose(group[(group.findIndex(m=>m.id===selected.id)+1)%group.length],group),
  stop:()=>{cancel();render();state('已暂停 · 读取了 '+index.all.length+' 部',{retry:true})},
  resume:()=>reload(false),refresh:()=>reload(true),
  share:async()=>{
    const link=location.origin+location.pathname+location.hash
    try{await navigator.clipboard.writeText(link);toast(mode==='archive'?'已复制公开副本链接':user?'已复制链接，含豆瓣 ID':'已复制示例链接')}
    catch{modal(`<h2 id="dialog-title">复制链接</h2><p>${esc(link)}</p>`)}
  }
}
document.addEventListener('click',event=>{
  const btn=event.target.closest('button')
  if(!btn)return
  if(btn.dataset.action)actions[btn.dataset.action]?.()
  else if(btn.dataset.filter){filter=btn.dataset.filter;render(true)}
  else if(btn.dataset.id)choose(shown.find(m=>m.id===btn.dataset.id))
})
$('#lookup').onsubmit=event=>{
  event.preventDefault()
  const input=$('#account').value
  const alias=archiveAlias(input)
  if(alias)return archive(alias)
  const id=account(input)
  if(id)return read(id)
  $('#error').hidden=false
  $('#error').textContent=input.trim().startsWith('@')?'未找到这个别名的公开副本。':'请输入豆瓣 ID 或完整的豆瓣个人主页链接。'
  $('#account').focus()
}
$('#account').oninput=()=>$('#error').hidden=true
$('#file').onchange=e=>{fileInput(e.target.files[0]);e.target.value=''}
search.oninput=()=>render(true)
document.addEventListener('keydown',e=>{
  if($('dialog').open)return
  if(e.key==='Escape'&&!detail.hidden)hideDetail()
  if(e.key==='/'&&mode!=='landing'&&e.target.tagName!=='INPUT'){e.preventDefault();search.focus()}
})
function route(){
  const id=location.hash.match(/^#u\/([\w-]{1,48})$/)?.[1]
  const alias=archiveAlias(location.hash.replace(/^#archive\//,'@'))
  if(alias)archive(alias)
  else if(location.hash.startsWith('#archive/')){
    begin('landing')
    $('#error').hidden=false
    $('#error').textContent='公开副本链接已失效，请使用新的 @别名。'
  }
  else if(id)read(id)
  else if(location.hash==='#example')example()
  else if(mode!=='landing')begin('landing')
}
window.addEventListener('hashchange',route)
route()
