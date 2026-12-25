const $ = s => document.querySelector(s)
const canvas = $('canvas'), bg = document.createElement('canvas')
let c, w, x, scale, base
const rect = (X,Y,W,H,color) => { c.fillStyle=color; c.fillRect(X,Y,W,H) }
function disk(X,Y,r,color){
  if (!(r > 0)) return
  c.fillStyle=color;c.beginPath();c.arc(X,Y,r,0,Math.PI*2);c.fill()
}
function stops(g,colors){
  colors.forEach((v,i)=>g.addColorStop(i/(colors.length-1),v))
  return g
}
function glow(X,Y,r,color){
  const g=c.createRadialGradient(X,Y,0,X,Y,r)
  g.addColorStop(0,color);g.addColorStop(1,color.slice(0,7)+'00')
  rect(X-r,Y-r,2*r,2*r,g)
}
function shape(color,...points){
  c.fillStyle=color;c.beginPath()
  for(let i=0;i<points.length;i+=2)c.lineTo(points[i],points[i+1])
  c.closePath();c.fill()
}
const ink='#111930',steel='#353557',rim='#ffae78'
function prepare(){
  const {width,height}=canvas.getBoundingClientRect()
  scale=height/900*devicePixelRatio
  canvas.width=bg.width=Math.round(width*devicePixelRatio)
  canvas.height=bg.height=Math.round(height*devicePixelRatio)
  w=canvas.width/scale
  x=w<930?w*.46:w*.55
  base=Math.min(662,900-205*900/height)
  c=bg.getContext('2d');c.scale(scale,scale)
  let seed=87
  const rand=()=> (seed=seed*16807%2147483647)/2147483647
  const sea=base-27
  rect(0,0,w,900,stops(c.createLinearGradient(0,0,0,sea),['#080e28','#20295b','#675587','#e27d84','#ffca87']))
  const sun=x+(w-x)*.57
  glow(sun,sea-93,335,'#ffb45dab')
  for(let i=0;i<w*.26;i++)disk(rand()*w,rand()*sea*.67,rand()**4*1.35+.3,'#fffada99')
  disk(sun,sea-113,Math.min(w*.084,74),'#ffdfaa')
  for(let i=0;i<85;i++){
    const a=rand()*w,b=sea-30-rand()*260
    shape(i%3?'#ffc09c39':'#75467832',a-130,b,a,b-rand()*9,a+rand()*200,b)
  }
  for(let j=0;j<3;j++){
    for(let i=-100;i<w+140;i+=52){
      const y=sea-(35+rand()*78)*(1-j*.26)-Math.cos(i/92)*24
      const color=['#bd6980','#885777','#463960'][j]
      shape(color,i-122,sea,i,y,i+33,y+17,i+130,sea)
      shape('#ffa67c40',i,y,i+33,y+17,i+78,sea)
    }
  }
  rect(0,sea,w,900-sea,stops(c.createLinearGradient(0,sea,0,sea+145),['#955d80','#283459',ink]))
  for(let i=0;i<w*2;i++){
    const a=rand()*w,b=rand()
    rect(a,sea+b*b*158,rand()*30,rand()*2,Math.abs(a-sun)<rand()*92?'#ffbf8888':'#161e462f')
  }
  for(let i=0;i<w/3;i++){
    const a=rand()*w,h=rand()*28
    rect(a,sea-h,rand()*15,h,steel)
    rect(a,sea-5,3,2,'#ffcc92')
  }
  c.translate(x,base)
  for(const a of [-159,116]){
    rect(a,-117,4,125,ink)
    shape(steel,a-10,0,a+2,-97,a+12,0)
    rect(a-3,-85,10,3,rim)
    glow(a,-117,14,'#ff6a50');disk(a,-117,2,'#fff8ce')
  }
  c.translate(56,0)
  rect(3,-276,3,276,ink)
  rect(-4,-239,43,243,ink)
  for(let i=-232;i<0;i+=32){
    rect(1,i,32,28,steel)
    shape(ink,0,i,6,i,34,i+27,28,i+27)
    shape(ink,33,i,27,i,0,i+27,6,i+27)
    rect(-8,i-4,51,5,ink);rect(-8,i-4,49,1,rim)
    rect(-6,i,9,2,'#ffce94')
  }
  rect(-4,-238,2,238,rim)
  rect(15,-236,7,236,'#20233e')
  glow(4,-276,15,'#ff6445');disk(4,-276,2,'#fff1c1')
  rect(-140,4,207,14,ink)
  rect(-155,-11,247,17,ink);rect(-152,-12,235,2,rim)
  shape(ink,-182,14,78,14,160,63,-260,63)
  for(let a=-140;a<90;a+=16)rect(a,0,6,2,'#ffbd73')
  c=canvas.getContext('2d')
  draw()
}
const ease=(t,a,b)=>{
  const u=Math.max(0,Math.min(1,(t-a)/(b-a)))
  return u*u*(3-2*u)
}
const chapters=[
  [0,'Departure','Tower release'],[3,'Ascent','Vertical ascent'],
  [8,'Return I','Lower section'],[16,'Return II','Upper section']
]
let t=0, previous=-1
function hull(top,bottom,nose){
  const pearl=stops(c.createLinearGradient(-21,0,21,0),['#383959','#8d91b0','#ece2d8','#fff5dc','#ffad72'])
  if(nose){
    c.fillStyle=pearl;c.beginPath();c.moveTo(-21,top+58)
    c.bezierCurveTo(-21,top+26,-6,top,0,top)
    c.bezierCurveTo(6,top,21,top+26,21,top+58);c.fill()
    top+=57
    rect(-20,top-5,40,9,ink)
    rect(3,top-4,13,2,'#84ffff')
  }
  rect(-21,top,42,bottom-top,pearl)
  rect(-21,top+10,42,4,'#de6043')
  rect(-21,bottom-13,42,13,ink)
  rect(-20,bottom-9,40,2,rim)
  rect(-14,top+16,2,bottom-top-34,'#52597988')
  for(const side of [-1,1]){
    shape(ink,side*19,bottom-49,side*32,bottom-17,side*32,bottom-3,side*19,bottom-10)
    rect(side*31,bottom-16,2,11,rim)
  }
  const m=(top+bottom)/2
  shape('#313558',0,m-12,4,m-2,10,m,4,m+2,0,m+12,-4,m+2,-10,m,-4,m-2)
}
function satellite(){
  // A cutaway between the launch and recovery illustrations.
  const alpha=ease(t,5.25,6.15)-ease(t,7.65,8.55)
  if(!alpha)return
  c.save()
  c.globalAlpha=alpha
  c.translate(x,w<930?283:228)
  c.rotate(-.23+(t-7)*.07)
  glow(0,0,147,'#ffd3ab77')
  const span=ease(t,5.9,7)
  for(const side of [-1,1]){
    c.save()
    c.scale(side*span,1)
    rect(0,-3,126,6,ink)
    rect(32,-25,96,50,rim)
    for(let i=0;i<6;i++)for(let j=0;j<3;j++)
      rect(33+i*16,-24+j*16,15,15,['#25295b','#39477b','#596eaa'][j])
    c.restore()
  }
  rect(-25,-27,50,54,'#ffc075')
  rect(-21,-32,42,64,'#fff0ce')
  disk(0,0,19,steel);disk(0,0,13,ink);disk(4,-4,5,'#81edf8')
  glow(4,-4,27,'#87faff99')
  c.restore()
}
const heading=$('section')
function draw(){
  c.setTransform(1,0,0,1,0,0);c.drawImage(bg,0,0)
  c.scale(scale,scale)
  satellite()
  heading.style.opacity=w<930?1-ease(t,3,3.8)+ease(t,5.4,6)-ease(t,8,8.7)+ease(t,11,11.8)-ease(t,16,16.7)+ease(t,19,19.8):1
  c.translate(x,base)
  const first=t<8,lower=t>=8&&t<16
  const y=first?-980*ease(t,3,7):lower?-790+713*ease(t,8,13):-790+713*ease(t,16,21)
  const open=ease(t,.5,2.7)-ease(t,13,14.4)+ease(t,15,16)-ease(t,21,22.6)
  canvas.dataset.arms=open.toFixed(3)
  const power=first?ease(t,.6,3):1-ease(t,lower?11:19,lower?13:21)
  c.save()
  if(lower)c.globalAlpha=1-ease(t,14.95,15.95)
  c.translate(0,y-18)
  if(power){
    c.save();c.scale(1,power)
    glow(0,20,155,'#ff7327ee')
    glow(0,86,109,'#ff994cdd')
    for(let i=0;i<7;i++){
      const r=28-i*3
      c.fillStyle=i<4?'#ff993b50':'#fffadcb0'
      c.beginPath();c.moveTo(-r*.6,0)
      c.quadraticCurveTo(-r,48,0,193-i*15+10*Math.sin(t*21+i))
      c.quadraticCurveTo(r,48,r*.6,0);c.fill()
    }
    c.restore()
  }
  if(first||lower)hull(-142,0,false)
  if(first)hull(-291,-142,true)
  else if(!lower)hull(-149,0,true)
  c.restore()
  for(let i=0;i<2;i++){
    c.save();c.translate(66,-121+i*16)
    c.rotate((-0.15+i*.3)+open*(i?1.12:-1.12))
    const len=i?47:95
    rect(-len,-7,len,14,ink);rect(-len,-6,len,2,rim)
    rect(-len,-1,len,3,steel)
    rect(-len-3,-10,8,20,ink);rect(-len-3,-8,3,13,'#ffac53')
    disk(0,0,9,ink);disk(0,0,4,rim)
    c.restore()
  }
  const smoke=first?ease(t,1,3)*(1-ease(t,4,8)):power*ease(y,-280,-90)
  if(smoke){
    c.globalAlpha=smoke
    for(let i=0;i<90;i++){
      const a=(i%2?1:-1)*((i*37%103)*2+12)*smoke
      const b=13-((i*71)%43)+12*Math.sin(i+t*2)
      const r=(16+i%24)*smoke
      disk(a,b,r,'#ae8293');disk(a,b+4,r-1,'#755f81')
    }
    glow(0,-24,160,'#ff9b54');glow(0,-31,68,'#fffccc')
    c.globalAlpha=1
  }
  const n=chapters.findLastIndex(([start])=>start<=t)
  if(n!==previous){
    $('h2').textContent=chapters[n][2]
    $('#number').textContent='Scene 0'+(n+1)+' / 04'
    buttons.forEach((b,i)=>b.setAttribute('aria-current',i===n))
    previous=n
  }
  $('input').value=t
  $('time').textContent='00:'+String(Math.floor(t)).padStart(2,'0')+' / 00:24'
}
const motion=matchMedia('(prefers-reduced-motion: reduce)')
let running=false, last, frame
function play(on){
  cancelAnimationFrame(frame)
  running=on
  $('#toggle').textContent=running?'Ⅱ Pause':'▶ Play'
  if(on){
    if(t>=24)t=0
    last=performance.now()
    frame=requestAnimationFrame(tick)
  }
}
function tick(now){
  t=Math.min(24,t+Math.max(0,now-last)/1000);last=now
  draw()
  if(t===24)play(false)
  else frame=requestAnimationFrame(tick)
}
function seek(value){play(false);t=value;draw()}
const buttons=chapters.map(([,name],i)=>{
  const b=document.createElement('button')
  b.textContent=name
  b.onclick=()=>seek([0,4.35,14.5,23][i])
  $('#chapters').append(b)
  return b
})
$('input').oninput=e=>seek(+e.target.value)
$('#toggle').onclick=()=>play(!running)
$('#replay').onclick=()=>{seek(0);play(true)}
$('select').onchange=e=>{
  $('section small').textContent='Civilian launch / 0'+(e.target.selectedIndex+1)
}
function preference(){
  $('#mode').textContent=motion.matches?'Still frames':'Visual study'
  play(!motion.matches)
}
motion.onchange=preference
window.onresize=prepare
prepare();preference()
