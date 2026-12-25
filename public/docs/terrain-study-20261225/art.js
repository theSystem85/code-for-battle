const panels = [...document.querySelectorAll('canvas')]
const buttons = [...document.querySelectorAll('button')]
const size = 408
const { sin, cos, floor, hypot, atan2, PI } = Math
const clamp = x => Math.max(0, Math.min(1, x))
function hash(x, y) {
  let n = Math.imul(x, 374761393) + Math.imul(y, 668265263)
  n = Math.imul(n ^ n >>> 13, 1274126177)
  return ((n ^ n >>> 16) >>> 0) / 4294967296
}
function grain(x, y, scale) {
  x /= scale
  y /= scale
  const i = floor(x), j = floor(y)
  const mix = (a, b, t) => a + (b - a) * t
  return mix(mix(hash(i,j), hash(i+1,j), x-i), mix(hash(i,j+1), hash(i+1,j+1), x-i), y-j) - .5
}
// Hand-drawn shelf vertices in local coordinates.
const shelf = [[-152,-25],[-89,-96],[-24,-92],[5,-111],[98,-97],[141,-54],[116,-13],[151,25],[91,89],[17,84],[-41,114],[-119,81],[-112,41]]
function contour(k, x, y) {
  const a = atan2(y,x)
  if (k === 0) return 1 - hypot(x/140,y/114) + .043*sin(5*a) + .027*cos(8*a)
  if (k === 2) {
    const left = hypot((x+68)/86,(y+23)/94)
    const right = hypot((x-62)/96,(y-25)/99)
    return 1 - Math.min(left,right) + .15*clamp(1-Math.abs(left-right)/.6)**2
  }
  let d = Infinity, inside = false
  let [u,v] = shelf.at(-1)
  for (const [i,j] of shelf) {
    const dx = i-u, dy = j-v
    const t = clamp(((x-u)*dx+(y-v)*dy)/(dx*dx+dy*dy))
    d = Math.min(d,hypot(x-u-t*dx,y-v-t*dy))
    if ((j>y)!==(v>y) && x < u+dx*(y-v)/dy) inside = !inside
    u=i
    v=j
  }
  return (inside ? d : -d)/104
}
const beds = [[135,132,76],[133,121,102],[190,114,66]]
function draw(canvas,k,shaded) {
  canvas.width = canvas.height = size
  const c = canvas.getContext('2d')
  const pixels = c.createImageData(size,size)
  const field = (x,y) => contour(k,x-204,y-188)+grain(x,y,17)*.085+grain(x,y,5)*.032
  for (let y=0;y<size;y++) for (let x=0;x<size;x++) {
    const patch = grain(x,y,28), speck = grain(x,y,3)
    let noise = patch*33 + speck*34 + grain(x,y,1)*32 + grain(x,y,9)*26
    const edge = x + sin(y/39)*24 + patch*44
    let color = edge<47 ? [161,139,92] : edge>353 ? [84,109,69] : [127,143,69]
    let light = 1
    const d = shaded ? field(x,y) : -1
    if (d>-.09) {
      const facing = Math.max(-1,Math.min(1,(field(x-3,y-4)-field(x+3,y+4))*12))
      const bank = [.34,.43,.39][k]
      if (d<0) {
        light += (1+d/.09)*(.12-facing*.24)
      } else if (d<bank) {
        const t = d/bank
        const stripe = (t*[2,3,4][k])%1
        color = t<.14 ? [166,151,82] : [[159,116,69],[157,134,105],[190,110,60]][k]
        light = .81 + facing*.48 - .21*t
        if (k) light += stripe<.12 ? .26 : stripe>.82 ? -.19 : 0
        if (t<.06) light += .25
        noise += grain(x+floor(y*.33),floor(y/3),5)*48
      } else {
        color = beds[k]
        const shadow = clamp((bank+.07+.22*Math.max(0,-facing)-d)*12)
        light = .98 - .42*shadow - .23*Math.exp((bank-d)*22) + patch*.17
        noise *= .72
      }
    }
    const offset = (y*size+x)*4
    for(let i=0;i<3;i++) pixels.data[offset+i]=(color[i]+noise)*light
    pixels.data[offset+3]=255
  }
  c.putImageData(pixels,0,0)
  function box(x,y,w,h,tint) {
    c.fillStyle=tint
    c.fillRect(floor(x),floor(y),w,h)
  }
  for(let i=1;i<2900;i++) {
    const x=floor(hash(i,1)*size), y=floor(hash(i,2)*size)
    const d=shaded ? field(x,y) : -1
    const w=2+floor(hash(i,3)*5)
    if(d>0 || x<44) {
      if(i%4 && (d<.04 || d>.4)) continue
      box(x,y,w,3,'#21161365')
      box(x-1,y-1,w-1,2,'#ffe5a256')
    } else {
      box(x,y,3,2,'#263b1f55')
      box(x,y-2,1,3,'#f8e27980')
      box(x+2,y-1,1,2,'#e1e17990')
    }
  }
  // Foreground fixtures are identical in both treatments.
  for(const [width,tint] of [[55,'#423929'],[51,'#ac946c'],[43,'#333839'],[38,'#555654'],[2,'#e3c991']]) {
    c.beginPath()
    c.moveTo(-8,380)
    c.bezierCurveTo(150,301,245,422,419,329)
    c.strokeStyle=tint
    c.lineWidth=width
    if(width===2)c.setLineDash([17,15])
    c.stroke()
  }
  for(const [x,y] of [[28,18],[334,48]]) {
    box(x+6,y+9,48,38,'#161c1a80')
    box(x,y,48,38,'#292e2a')
    box(x+3,y+3,42,27,'#87928b')
    box(x+3,y+3,42,3,'#dcd6b7')
    for(let i=0;i<5;i++) box(x+5,y+9+i*4,24,2,'#596867')
    box(x+31,y+10,12,16,'#303a3b')
    box(x+31,y+8,10,14,'#dc853e')
    box(x+31,y+8,10,3,'#ffd680')
    box(x+13,y+31,22,6,'#535756')
  }
  for(const [x,y] of [[18,55],[80,21],[359,31],[385,45],[57,295],[35,310],[342,301],[390,368],[107,399]]) {
    for(let i=0;i<26;i++) {
      const u=x+floor(hash(i,7)*32)-16,v=y+floor(hash(i,8)*24)-12
      box(u+4,v+6,13,10,'#18281c83')
      box(u,v,13,12,'#233c28')
      box(u-1,v-2,12,10,'#446632')
      box(u,v-3,8,6,'#779737')
      box(u,v-3,4,2,'#b3bc55')
    }
  }
}
function display(shaded) {
  panels.forEach((canvas,k)=>draw(canvas,k,shaded))
  buttons.forEach((button,i)=>button.setAttribute('aria-pressed',String(Boolean(i)===shaded)))
}
buttons.forEach((button,i)=>button.onclick=()=>display(Boolean(i)))
display(true)
