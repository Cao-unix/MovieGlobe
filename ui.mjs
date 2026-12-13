const paths={
  info:'M12 11v5m0-9v.3M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0Z',
  github:'M9 22v-3C5 20 5 17 3 16m12 6v-4a3 3 0 0 0-.8-2.25C17.8 15.35 21 14 21 8.9a5.5 5.5 0 0 0-1.5-3.8A5 5 0 0 0 19 1.8S17.6 1.4 15 3a14 14 0 0 0-6 0C6.4 1.4 5 1.8 5 1.8a5 5 0 0 0-.5 3.3A5.5 5.5 0 0 0 3 8.9c0 5.1 3.2 6.45 6.8 6.85A3 3 0 0 0 9 18v4',
  user:'M19 21v-2a5 5 0 0 0-5-5h-4a5 5 0 0 0-5 5v2M16 7a4 4 0 1 1-8 0 4 4 0 1 1 8 0Z',
  arrow:'M3 12h17m-7-7 7 7-7 7', back:'M21 12H4m7-7-7 7 7 7',
  next:'m9 5 7 7-7 7',upload:'M12 15V3m-5 5 5-5 5 5M4 14v6h16v-6',
  download:'M12 3v12m-5-5 5 5 5-5M4 16v5h16v-5',
  home:'M21 12a9 9 0 1 1-9-9 9 9 0 0 1 9 9Zm-9-11v5m0 12v5M1 12h5m12 0h5M12 12h.1',
  pause:'M8 5v14m8-14v14',play:'M7 4v16l12-8Z',
  minus:'M5 12h14',plus:'M5 12h14M12 5v14',x:'M6 6l12 12m0-12L6 18',
  refresh:'M20 10a8 8 0 1 0 0 5M20 4v6h-6',
  share:'M10 14l4-4m-5 1-2 2a3.5 3.5 0 0 0 5 5l2-2m1-3 2-2a3.5 3.5 0 0 0-5-5l-2 2',
  search:'M18 10.5a7.5 7.5 0 1 1-15 0 7.5 7.5 0 1 1 15 0Zm-2 5.5 5 5',
}
export const icon=(name,size=18)=>`<svg width="${size}" height="${size}" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="${name==='pause'?3:1.7}"><path d="${paths[name]}"/></svg>`
export const esc=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))
export const $=selector=>document.querySelector(selector)
// Only the curated examples have a thumbnail available in the author's public gallery.
const thumbnails=new Set()
export function addExamples(movies){
  for(const movie of movies)if(movie.cover_url)thumbnails.add(movie.id)
}
export function poster(m){
  const url=/^https:\/\/(?:img\d*\.doubanio\.com|image\.tmdb\.org)\//.test(m.cover_url)?m.cover_url:''
  const gallery=/^https:\/\/cao-unix\.github\.io\/myfantasy\/assets\/covers\/movie-\d+\.webp$/.test(m.cover_url)
  const photo=gallery?m.cover_url:thumbnails.has(m.id)?'https://cao-unix.github.io/myfantasy/assets/covers/movie-'+m.id+'.webp':url
  const seed=Array.from(m.title).reduce((n,c)=>(n*31+c.codePointAt(0))%10007,0)
  const color=['#b7614c','#52899b','#865378','#a77f47','#547b71','#5274a6','#936451'][seed%7]
  const artwork=`<svg viewBox="0 0 42 63" aria-hidden="true" preserveAspectRatio="xMidYMid slice"><circle cx="${10+seed%22}" cy="${14+seed%15}" r="${5+seed%5}" fill="#ffe4ac" opacity=".84"/><path fill="#090f23" opacity=".36" d="M0 36 11 ${20+seed%13} 22 35 36 ${16+seed%15} 42 27V63H0Z"/><path fill="#081627" opacity=".75" d="M0 ${26+seed%14} 20 42 42 ${25+seed%13}V63H0Z"/><text x="21" y="54" font-size="6" font-family="sans-serif" fill="#fff5dd" text-anchor="middle" letter-spacing=".8">${esc(m.year||'FILM')}</text></svg>`
  return `<span class="poster" style="--cover:${color}" aria-hidden="true">${artwork}${photo?`<img loading="lazy" decoding="async" src="${esc(photo)}" referrerpolicy="no-referrer" alt="">`:''}</span>`
}
let timer
export function toast(message){
  clearTimeout(timer)
  $('#toast').textContent=message
  timer=setTimeout(()=>$('#toast').textContent='',3000)
}

export function sky(){
  const surface=$('#sky')
  const ctx=surface.getContext('2d')
  function draw(){
    let seed=782
    const rng=()=>((seed=Math.imul(1664525,seed)+1013904223>>>0)/4294967296)
    const w=surface.width=innerWidth,h=surface.height=innerHeight
    ctx.clearRect(0,0,w,h)
    for(let i=0;i<w*h/1230;i++){
      const x=rng()*w,y=rng()*h
      const r=.28+Math.pow(rng(),6)*1.08
      ctx.fillStyle=`rgba(178,209,255,${(.12+.56*rng())*(x/w+.6)})`
      ctx.beginPath();ctx.arc(x,y,r,0,Math.PI*2);ctx.fill()
      if(i%63===0){ctx.fillRect(x-3,y,6,.55);ctx.fillRect(x,y-3,.55,6)}
    }
  }
  draw()
  window.addEventListener('resize',draw)
}
export const info={
  help:`<h2 id="dialog-title">从哪里找到豆瓣 ID？</h2>
    <p>打开豆瓣个人主页，复制网址里 <b>/people/</b> 后面的数字或自定义用户名。也可以直接粘贴整个主页链接。</p>
    <p>只读取公开的「看过」列表，不需要登录或提供 Cookie。第一批影片读完就会显示，剩余页面陆续补入。若豆瓣限制访问，可稍后继续，或导入 MovieGlobe 的 JSON 片单。</p>
    <p>如有公开副本的别名，请在首页输入 <b>@别名</b>。副本直接从个人网站读取，分享链接只含别名。</p>
    <p>最近一次读取的豆瓣片单在当前浏览器可复用 24 小时。服务端不保存片单和短评。分享豆瓣片单时，链接含豆瓣 ID，接收方会重新读取公开记录。</p>
    <p><button data-action="clear">清除本地片单缓存</button></p>`,
  sources:`<h2 id="dialog-title">关于这些光点</h2>
    <p>每部作品选取一个有坐标的实拍地点。地点来自 <a href="https://www.wikidata.org/wiki/Property:P915" target="_blank" rel="noopener">Wikidata 取景地</a>。按豆瓣编号优先匹配，缺少编号时尝试唯一的片名和年份组合。点击影片可核对出处。</p>
    <p>资料有时只精确到城市、州或国家，光点会落在该区域的代表坐标。没有可靠匹配的作品列在「待定位」里。</p>
    <p>片单和海报来自豆瓣。地球使用 <a href="https://science.nasa.gov/earth/earth-observatory/earth-at-night/maps/" target="_blank" rel="noopener">NASA 2016 夜光数据</a> 和 <a href="https://www.naturalearthdata.com/" target="_blank" rel="noopener">Natural Earth</a> 地理数据。</p>`
}
