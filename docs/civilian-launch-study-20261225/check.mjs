import { chromium } from 'playwright'
import assert from 'node:assert/strict'
import { writeFile } from 'node:fs/promises'
const browser = await chromium.launch({channel:'chrome',args:['--disable-background-networking']})
try {
  for(const [width,height] of [[1440,900],[390,844]]){
    const p=await browser.newPage({viewport:{width,height},reducedMotion:'reduce',offline:true})
    const errors=[]
    p.on('pageerror',e=>errors.push(e.message))
    p.on('request',r=>{if(!r.url().startsWith('file:')) errors.push(r.url())})
    await p.clock.install({time:new Date('2026-01-01T00:00:00Z')})
    await p.clock.pauseAt(new Date('2026-01-01T00:00:01Z'))
    await p.goto(new URL('../../public/docs/civilian-launch-study-20261225/index.html',import.meta.url).href)
    const shot=async name=>{
      const png=await p.screenshot()
      const data=await p.evaluate(async url=>{
        const img=new Image()
        img.src=url
        await img.decode()
        const c=document.createElement('canvas')
        c.width=img.width;c.height=img.height
        c.getContext('2d').drawImage(img,0,0)
        return c.toDataURL('image/webp',.85).split(',')[1]
      },'data:image/png;base64,'+png.toString('base64'))
      await writeFile(new URL(width+'-'+name+'.webp',import.meta.url),Buffer.from(data,'base64'))
    }
    const pixels=()=>p.locator('canvas').evaluate(c=>c.toDataURL())
    const initial=await pixels()
    await p.clock.fastForward(1100)
    assert.ok(initial===await pixels())
    await shot('release')
    const click=s=>p.locator(s).dispatchEvent('click')
    await click('#toggle')
    await p.clock.fastForward(3000)
    assert.ok(initial!==await pixels())
    await click('#toggle')
    const paused=await pixels()
    await p.clock.fastForward(1000)
    assert.ok(paused===await pixels())
    for(const [t,arms,name] of [[0,0],[3,1],[4.35,1,'ascent'],[7,1,'satellite'],[12,1],[14.5,0,'lower'],[16,1],[20,1],[23,0,'upper']]){
      await p.locator('input').evaluate((el,v)=>{el.value=v;el.dispatchEvent(new Event('input'))},t)
      assert.equal(Number(await p.locator('canvas').getAttribute('data-arms')),arms)
      // Sample the amber tip on the long arm, independent of the scene label.
      const tip=await p.locator('canvas').evaluate((canvas,open)=>{
        const k=canvas.height/900
        const center=canvas.width*(canvas.width/k<930?.46:.55)
        const base=Math.min(662,900-205/k)
        const dx=open?38:-29
        const dy=open?-30:-107
        const pixels=canvas.getContext('2d').getImageData(center+dx*k-5,(base+dy)*k-5,11,11).data
        return pixels.some((v,i)=>i%4===0&&v>228&&pixels[i+1]>130&&pixels[i+1]<202&&pixels[i+2]<113)
      },arms)
      if(![3,4.35,12,20].includes(t))assert.ok(tip,'arm tip at '+t)
      if(name)await shot(name)
      assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth&&document.documentElement.scrollHeight<=innerHeight&&[...document.querySelectorAll('button,select,input,h1,h2')].every(el=>{
        const r=el.getBoundingClientRect()
        return r.left>=0&&r.right<=innerWidth&&r.top>=0&&r.bottom<=innerHeight&&el.scrollWidth<=el.clientWidth
      })))
    }
    for(let i=0;i<4;i++){
      await p.locator('select').selectOption({index:i})
      assert.equal(await p.locator('select').inputValue(),['Earth observation','Broadband','Compute','Solar'][i])
      await click('#chapters button:nth-child('+(i+1)+')')
      assert.equal(await p.locator('[aria-current=true]').textContent(),['Departure','Ascent','Return I','Return II'][i])
    }
    // Exercise transition frames, including tiny smoke radii during fade-in/out.
    await p.locator('input').evaluate(el=>{
      for(let i=0;i<=480;i++){el.value=i/20;el.dispatchEvent(new Event('input'))}
    })
    assert.deepEqual(errors,[])
    await click('#replay')
    assert.ok(initial===await pixels())
    await p.clock.fastForward(25000)
    assert.match(await p.locator('#toggle').textContent(),/Play/)
    assert.deepEqual(errors,[])
    console.log(width,'passed')
    await p.close()
  }
} finally { await browser.close() }
