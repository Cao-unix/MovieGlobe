// Orthographic globe. Surface and markers share the same camera basis.
// The basemap is local. See assets/earth.md for the geographic data credits.
const PI = Math.PI, RAD = PI / 180, TAU = 2 * PI
const clamp = (v, min, max) => Math.max(min, Math.min(v, max))
const wrap = x => x - Math.round(x / TAU) * TAU
const initial = {lng: 90 * RAD, lat: 33 * RAD, scale: 1}

const vertex = `
attribute vec2 pos;
void main(){gl_Position=vec4(pos,0.,1.);}`

// One analytic ray/sphere intersection and one texture lookup per fragment.
// Clipping beyond the halo also saves fill cost on very wide displays.
const fragment = `
precision highp float;
uniform vec2 size;
uniform vec3 camera;
uniform float radius;
uniform sampler2D earth;
void main(){
  vec2 p=(gl_FragCoord.xy-size*.5)/radius;
  float r=length(p);
  if(r>1.19) discard;
  float light=clamp(.56+dot(p,vec2(-.41,.47)),.12,1.);
  float halo=exp(-max(r-1.,0.)*32.)*(.32+.55*light);
  vec3 glow=vec3(.12,.48,1.);
  float z=sqrt(max(0.,1.-r*r));
  float latitude=asin(clamp(p.y*camera.x+z*camera.y,-1.,1.));
  float longitude=atan(p.x,z*camera.x-p.y*camera.y)+camera.z;
  vec2 uv=vec2(.5+longitude*.159154943,.5-latitude*.318309886);
  vec3 rgb=texture2D(earth,uv).rgb;
  float rim=1.-z;
  rgb*=.57+.81*light;
  rgb+=vec3(.015,.09,.19)*rim*light;
  rgb+=vec3(.04,.29,.59)*rim*rim*(.37+light);
  rgb+=vec3(.41,.75,1.)*pow(rim,12.)*light;
  float edge=smoothstep(-.85,.85,(1.-r)*radius);
  gl_FragColor=mix(vec4(glow*halo,halo),vec4(rgb,1.),edge);
}`

function webglSurface(canvas) {
  const gl = canvas.getContext('webgl', {
    alpha:true, antialias:false, depth:false, stencil:false, powerPreference:'low-power'
  })
  if (!gl) return
  const program = gl.createProgram()
  for (const [kind,source] of [[gl.VERTEX_SHADER,vertex],[gl.FRAGMENT_SHADER,fragment]]) {
    const shader = gl.createShader(kind)
    gl.shaderSource(shader,source)
    gl.compileShader(shader)
    gl.attachShader(program,shader)
    gl.deleteShader(shader)
  }
  gl.linkProgram(program)
  if (!gl.getProgramParameter(program,gl.LINK_STATUS)) {
    gl.deleteProgram(program)
    return
  }
  gl.useProgram(program)
  const buffer = gl.createBuffer()
  gl.bindBuffer(gl.ARRAY_BUFFER,buffer)
  gl.bufferData(gl.ARRAY_BUFFER,new Float32Array([-1,-1,3,-1,-1,3]),gl.STATIC_DRAW)
  const pos = gl.getAttribLocation(program,'pos')
  gl.enableVertexAttribArray(pos)
  gl.vertexAttribPointer(pos,2,gl.FLOAT,false,0,0)
  const [size,camera,radius] = ['size','camera','radius'].map(n=>gl.getUniformLocation(program,n))
  const texture = gl.createTexture()
  gl.bindTexture(gl.TEXTURE_2D,texture)
  gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE)
  gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR_MIPMAP_LINEAR)
  gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,1,1,0,gl.RGBA,gl.UNSIGNED_BYTE,new Uint8Array([8,33,69,255]))
  return {
    load(image) {
      if (image.width > gl.getParameter(gl.MAX_TEXTURE_SIZE)) {
        const small = document.createElement('canvas')
        small.width = 2048
        small.height = 1024
        small.getContext('2d').drawImage(image,0,0,small.width,small.height)
        image = small
      }
      gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,image)
      gl.generateMipmap(gl.TEXTURE_2D)
    },
    draw({lat,lng},r) {
      gl.viewport(0,0,canvas.width,canvas.height)
      gl.clear(gl.COLOR_BUFFER_BIT)
      gl.uniform2f(size,canvas.width,canvas.height)
      gl.uniform3f(camera,Math.cos(lat),Math.sin(lat),lng)
      gl.uniform1f(radius,r)
      gl.drawArrays(gl.TRIANGLES,0,3)
    },
    dispose() {
      gl.deleteTexture(texture)
      gl.deleteBuffer(buffer)
      gl.deleteProgram(program)
    }
  }
}

// Canvas fallback keeps the full 3-D projection. During a spin only longitude
// changes, so the per-pixel inverse projection is reused for the entire turn.
function canvasSurface(canvas) {
  const ctx = canvas.getContext('2d')
  const sample = document.createElement('canvas')
  const source = sample.getContext('2d',{willReadFrequently:true})
  let pixels, offsets, frame, bitmap, lastLat, lastR
  function project(size,r,lat) {
    sample.width = sample.height = size
    lastLat = lat
    lastR = r
    frame = source.createImageData(size,size)
    bitmap = new Uint32Array(frame.data.buffer)
    offsets = new Int32Array(bitmap.length).fill(-1)
    const c = Math.cos(lat), s = Math.sin(lat)
    for (let row=0; row<size; row++) {
      const y = (size/2-row-.5)/r
      for (let col=0; col<size; col++) {
        const x = (col+.5-size/2)/r
        const zz = 1-x*x-y*y
        if (zz<0) continue
        const z = Math.sqrt(zz)
        const u = (1024+Math.atan2(x,z*c-y*s)*2048/TAU)&2047
        const v = clamp(Math.floor(512-Math.asin(clamp(y*c+z*s,-1,1))*1024/PI),0,1023)
        offsets[row*size+col] = (v<<11)+u
      }
    }
  }
  return {
    load(image) {
      sample.width = 2048
      sample.height = 1024
      source.drawImage(image,0,0,2048,1024)
      pixels = new Uint32Array(source.getImageData(0,0,2048,1024).data.buffer)
    },
    draw({lng,lat},r,moving) {
      const cx = canvas.width/2, cy = canvas.height/2
      ctx.clearRect(0,0,canvas.width,canvas.height)
      const span = Math.min(2*r,canvas.width>canvas.height ? canvas.width : canvas.height)
      if (pixels) {
        const size = Math.min(moving?320:760,Math.ceil(span))
        const radius = r*size/span
        if (lat!==lastLat || sample.width!==size || radius!==lastR) project(size,radius,lat)
        const shift = Math.round(lng*2048/TAU)
        for (let i=0; i<offsets.length; i++) {
          const index = offsets[i]
          if (index>=0) bitmap[i] = pixels[(index & ~2047) + ((index+shift)&2047)]
        }
        source.putImageData(frame,0,0)
        ctx.drawImage(sample,cx-span/2,cy-span/2,span,span)
      } else {
        ctx.beginPath()
        ctx.arc(cx,cy,r,0,TAU)
        ctx.fillStyle = '#082145'
        ctx.fill()
      }
      const glow = ctx.createRadialGradient(cx,cy,r*.74,cx,cy,r*1.13)
      for (const [n,color] of [[0,'#1471c900'],[.59,'#1780df38'],[.66,'#62c5ffc0'],[.69,'#3692fa60'],[1,'#2385f000']]) glow.addColorStop(n,color)
      ctx.fillStyle = glow
      ctx.fillRect(0,0,canvas.width,canvas.height)
    },
    dispose() { pixels=offsets=frame=bitmap=null }
  }
}

// Collapse exact coordinate duplicates once before doing any per-frame work.
function locations(movies) {
  const byPosition = new Map()
  for (const movie of movies) {
    if (!Number.isFinite(movie.lat) || !Number.isFinite(movie.lng) || Math.abs(movie.lat)>90 || Math.abs(movie.lng)>180) continue
    const key = movie.lat+','+movie.lng
    if (!byPosition.has(key)) {
      const a = movie.lat*RAD, b = movie.lng*RAD
      byPosition.set(key,{x:Math.cos(a)*Math.sin(b),y:Math.sin(a),z:Math.cos(a)*Math.cos(b),movies:[]})
    }
    byPosition.get(key).movies.push(movie)
  }
  return [...byPosition.values()].sort((a,b)=>b.movies.length-a.movies.length)
}

// Use a screen-space spatial hash. Cluster anchors stay at a real location,
// even around the dateline or where many films share the same coordinates.
function clusters(places,view,r,width,height,active) {
  const a = Math.sin(view.lng), b = Math.cos(view.lng)
  const c = Math.cos(view.lat), d = Math.sin(view.lat)
  const cell = width<500?23:26
  const columns = Math.ceil(width/cell)+6
  const grid = new Map(), groups = []
  for (const place of places) {
    const forward = place.z*b+place.x*a
    const depth = place.y*d+forward*c
    if (depth<=0) continue
    const x = width/2+r*(place.x*b-place.z*a)
    const y = height/2-r*(place.y*c-forward*d)
    if (x < -10 || x > width+10 || y < -10 || y > height+10) continue
    const index = Math.floor(x/cell)+Math.floor(y/cell)*columns
    let existing
    for (let j=-1; j<=1 && !existing; j++) for (let i=-1; i<=1; i++) {
      const bucket = grid.get(index+i+j*columns)
      if (!bucket) continue
      existing = bucket.find(g=>(x-g.x)**2+(y-g.y)**2 < cell*cell)
      if (existing) break
    }
    if (existing) {
      existing.members.push(place)
      existing.count += place.movies.length
    } else {
      const group = {x,y,depth,count:place.movies.length,members:[place],selected:place===active}
      groups.push(group)
      if (!grid.has(index)) grid.set(index,[])
      grid.get(index).push(group)
    }
  }
  return groups
}

function disc(ctx,x,y,r,color,stroke=0) {
  ctx.beginPath()
  ctx.arc(x,y,r,0,TAU)
  if (stroke) {
    ctx.strokeStyle = color
    ctx.lineWidth = stroke
    ctx.stroke()
  } else {
    ctx.fillStyle = color
    ctx.fill()
  }
}

function glowSprite() {
  const sprite = document.createElement('canvas')
  sprite.width = sprite.height = 64
  const ctx = sprite.getContext('2d')
  const gradient = ctx.createRadialGradient(32,32,2,32,32,32)
  gradient.addColorStop(0,'#ffbd47e6')
  gradient.addColorStop(.35,'#ff871c6a')
  gradient.addColorStop(1,'#ff670000')
  ctx.fillStyle = gradient
  ctx.fillRect(0,0,64,64)
  return sprite
}

function label(ctx,g,width,height,movie) {
  const location = movie.location_name || movie.title || ''
  const name = location.length>24 ? location.slice(0,23)+'…' : location
  if (!name) return
  ctx.font = '500 13px system-ui, sans-serif'
  const w = Math.min(ctx.measureText(name).width+24,width-12)
  if (w<30) return
  const x = clamp(g.x-w/2,6,width-w-6)
  const y = clamp(g.y<57 ? g.y+20 : g.y-52,5,height-36)
  ctx.beginPath()
  if (ctx.roundRect) ctx.roundRect(x,y,w,31,8)
  else ctx.rect(x,y,w,31)
  ctx.fillStyle = '#091727f2'
  ctx.fill()
  ctx.strokeStyle = '#ffc67999'
  ctx.lineWidth = 1
  ctx.stroke()
  ctx.fillStyle = '#fff4e2'
  ctx.fillText(name,x+w/2,y+15.5,w-18)
}

export function createGlobe(container,{onSelect,onRotateChange}={}) {
  const holder = document.createElement('div')
  holder.style.cssText='position:relative;width:100%;height:100%;overflow:hidden;isolation:isolate'
  let surface = document.createElement('canvas')
  const overlay = document.createElement('canvas')
  const ctx = overlay.getContext('2d')
  const sprite = glowSprite()
  const texture = new Image()
  const reduced = matchMedia('(prefers-reduced-motion: reduce)')
  const events = new AbortController()
  const listen = (node,event,fn,opts={})=>node.addEventListener(event,fn,{...opts,signal:events.signal})
  const layerStyle='display:block;position:absolute;inset:0;width:100%;height:100%'
  overlay.style.cssText=layerStyle+';cursor:grab;touch-action:none;user-select:none;-webkit-tap-highlight-color:transparent'
  overlay.tabIndex=0
  overlay.setAttribute('aria-label','电影地球。拖动或用方向键旋转，双指或加减键缩放，空格暂停，Home 复位。')
  overlay.setAttribute('role','application')
  surface.style.cssText=layerStyle
  surface.setAttribute('aria-hidden','true')
  holder.append(surface,overlay)
  container.append(holder)

  let renderer = webglSurface(surface)
  let width=0, height=0, dpr=1, radius=1, frame=0, previous=0
  let rotating=!reduced.matches, visible=true, destroyed=false, software=false
  let view={...initial}, target=null, places=[], groups=[], selected=null, active=null, hover=null
  let drag=null, pinch=0
  const fingers = new Map()

  function useCanvas() {
    renderer?.dispose()
    const replacement = surface.cloneNode(false)
    surface.replaceWith(replacement)
    surface = replacement
    renderer = canvasSurface(surface)
    software = true
    if (texture.naturalWidth) renderer.load(texture)
    request()
  }
  if (renderer) listen(surface,'webglcontextlost',useCanvas,{once:true})
  else useCanvas()
  const fullMap = new URL('./assets/earth.webp',import.meta.url).href
  const smallMap = new URL('./assets/earth-small.webp',import.meta.url).href
  texture.decoding='async'
  texture.onerror=()=>{
    if (destroyed) return
    texture.onerror=null
    texture.src=texture.src===smallMap ? fullMap : smallMap
  }
  texture.onload=()=>{
    if (destroyed) return
    renderer.load(texture)
    request()
  }
  texture.src=software || matchMedia('(max-width: 760px)').matches ? smallMap : fullMap

  function resize() {
    width=holder.clientWidth
    height=holder.clientHeight
    if (!width || !height) return
    dpr=Math.min(window.devicePixelRatio||1,2,Math.sqrt(2_200_000/(width*height)))
    for (const layer of [surface,overlay]) {
      layer.width=Math.round(width*dpr)
      layer.height=Math.round(height*dpr)
    }
    ctx.setTransform(dpr,0,0,dpr,0,0)
    request()
  }
  function request() {
    if (!frame && width && height && visible && !document.hidden && !destroyed)
      frame=requestAnimationFrame(render)
  }
  function visibility() {
    previous=0
    cancelAnimationFrame(frame)
    frame=0
    request()
  }
  function render(now) {
    frame=0
    const dt=previous ? Math.min(60,now-previous) : 16
    if (rotating && !target && !drag && dt<(software?46:31) && previous) return request()
    previous=now
    if (target) {
      const dl=wrap(target.lng-view.lng), da=target.lat-view.lat, ds=target.scale-view.scale
      if (reduced.matches || Math.abs(dl)+Math.abs(da)+Math.abs(ds)<.001) {
        view=target
        target=null
      } else {
        const f=1-Math.exp(-dt/108)
        view.lng+=dl*f
        view.lat+=da*f
        view.scale+=ds*f
      }
    } else if (rotating) view.lng=wrap(view.lng+dt*.000052)
    radius=Math.min(width,height)*.422*view.scale
    renderer.draw(view,radius*dpr,Boolean(drag || target))
    groups=clusters(places,view,radius,width,height,active)
    drawMarkers()
    if (rotating || target) request()
  }
  function hit(p) {
    if (!p) return
    let closest, distance=(p.touch?19:14)**2
    for (const group of groups) {
      const d=(p.x-group.x)**2+(p.y-group.y)**2
      if (d<distance) { distance=d; closest=group }
    }
    return closest
  }
  function drawMarkers() {
    const pointed=hit(hover)
    const cursor=drag?'grabbing':pointed?'pointer':'grab'
    if (overlay.style.cursor!==cursor) overlay.style.cursor=cursor
    ctx.clearRect(0,0,width,height)
    ctx.textAlign='center'
    ctx.textBaseline='middle'
    ctx.font='bold 11px system-ui, sans-serif'
    let chosen
    for (const g of groups) {
      const {x,y,count}=g
      ctx.globalAlpha=Math.min(1,g.depth*8)
      const big=count>1
      const r=big ? count<10?9.5:count<100?11:12 : 4.2
      const halo=big ? 23 : 15
      ctx.drawImage(sprite,x-halo,y-halo,2*halo,2*halo)
      if (g===pointed || g.selected) {
        disc(ctx,x,y,r+6,'#ffb04c',1.5)
        disc(ctx,x,y,r+10,'#ffc2586b',1)
      }
      disc(ctx,x,y,r,big?'#ffaa4e':'#ff9529')
      disc(ctx,x,y,r,'#ffe6a6',1.2)
      if (big) {
        ctx.fillStyle='#301600'
        ctx.fillText(count>999?'999+':String(count),x,y+.4,2*r-3)
      }
      if (g.selected) chosen=g
    }
    ctx.globalAlpha=1
    if (pointed || chosen) {
      const g=pointed || chosen
      label(ctx,g,width,height,g.selected?selected:g.members[0].movies[0])
    }
  }
  function setRotating(next) {
    if (rotating===Boolean(next)) return
    rotating=Boolean(next)
    previous=0
    onRotateChange?.(rotating)
    request()
  }
  function setActive(movie) {
    selected=movie
    active=movie && places.find(p=>p.movies.some(m=>m.id===movie.id))
    // Give the selected location priority when several points are clustered.
    if (active && active!==places[0]) {
      places.splice(places.indexOf(active),1)
      places.unshift(active)
    }
  }
  function setMovies(movies) {
    places=locations(movies)
    setActive(selected)
    if (!active) selected=null
    request()
  }
  function focus(movie) {
    if (movie && (!Number.isFinite(movie.lat) || !Number.isFinite(movie.lng))) return
    setActive(movie)
    if (movie) {
      setRotating(false)
      target={lng:movie.lng*RAD,lat:clamp(movie.lat,-90,90)*RAD,scale:Math.max(view.scale,1.12)}
    }
    request()
  }
  function zoom(factor) {
    if (!Number.isFinite(factor) || factor<=0) return
    target={...(target||view),scale:clamp((target||view).scale*factor,.72,7)}
    request()
  }
  function home() {
    target={...initial}
    setActive(null)
    request()
  }
  function position(e) {
    const rect=overlay.getBoundingClientRect()
    return {x:e.clientX-rect.left,y:e.clientY-rect.top,touch:e.pointerType==='touch'}
  }
  function pinchDistance() {
    const [a,b]=fingers.values()
    return Math.hypot(a.x-b.x,a.y-b.y)
  }
  function down(e) {
    if (e.button!==0) return
    overlay.setPointerCapture(e.pointerId)
    const p=position(e)
    fingers.set(e.pointerId,p)
    hover=null
    setRotating(false)
    target=null
    drag={...p,start:{...view},moved:fingers.size>1}
    if (fingers.size>1) pinch=pinchDistance()
    request()
  }
  function move(e) {
    const p=position(e)
    if (!fingers.has(e.pointerId)) {
      if (p.touch || drag) return
      const changed=hit(hover)!==hit(p)
      hover=p
      if (changed) drawMarkers()
      return
    }
    fingers.set(e.pointerId,p)
    if (fingers.size>1) {
      const distance=pinchDistance()
      if (pinch>1) view.scale=clamp(view.scale*distance/pinch,.72,7)
      pinch=distance
    } else {
      const dx=p.x-drag.x, dy=p.y-drag.y
      if (!drag.moved && Math.abs(dx)+Math.abs(dy)<4) return
      drag.moved=true
      view.lng=wrap(drag.start.lng-dx/radius)
      view.lat=clamp(drag.start.lat+dy/radius,-1.55,1.55)
    }
    request()
  }
  function up(e) {
    if (!fingers.delete(e.pointerId)) return
    if (fingers.size) {
      drag={...fingers.values().next().value,start:{...view},moved:true}
      return
    }
    const g=!drag.moved && e.type==='pointerup' && hit(position(e))
    drag=null
    if (g) {
      const movies=g.members.flatMap(p=>p.movies)
      const movie=g.selected?selected:movies[0]
      focus(movie)
      onSelect?.(movie,movies)
    }
    request()
  }
  listen(overlay,'pointerdown',down)
  listen(overlay,'pointermove',move)
  for (const event of ['pointerup','pointercancel','lostpointercapture']) listen(overlay,event,up)
  listen(overlay,'pointerleave',()=>{hover=null; drawMarkers()})
  listen(overlay,'wheel',e=>{
    e.preventDefault()
    zoom(Math.exp(-clamp(e.deltaY*(e.deltaMode?16:1),-220,220)*.0016))
  },{passive:false})
  listen(overlay,'keydown',e=>{
    const step=12*RAD/view.scale
    if (e.key==='Home') home()
    else if (e.key===' ') setRotating(!rotating)
    else if (e.key==='+' || e.key==='=') zoom(1.25)
    else if (e.key==='-') zoom(.8)
    else if (['ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(e.key)) {
      setRotating(false)
      target={...(target||view)}
      if (e.key==='ArrowLeft') target.lng-=step
      if (e.key==='ArrowRight') target.lng+=step
      if (e.key==='ArrowUp') target.lat=Math.min(1.55,target.lat+step)
      if (e.key==='ArrowDown') target.lat=Math.max(-1.55,target.lat-step)
      request()
    } else return
    e.preventDefault()
  })
  listen(reduced,'change',()=>{if (reduced.matches) setRotating(false)})
  listen(document,'visibilitychange',visibility)
  const bounds=new ResizeObserver(resize)
  bounds.observe(holder)
  const intersection=new IntersectionObserver(([entry])=>{visible=entry.isIntersecting; visibility()})
  intersection.observe(holder)
  resize()
  onRotateChange?.(rotating)
  return {
    setMovies,focus,zoom,home,setRotating,
    destroy() {
      destroyed=true
      cancelAnimationFrame(frame)
      bounds.disconnect()
      intersection.disconnect()
      events.abort()
      texture.onload=texture.onerror=null
      renderer.dispose()
      holder.remove()
    }
  }
}
