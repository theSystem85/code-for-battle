// Grader-only controller. Serve content-addressed project bytes, never host files.
const fs = require('node:fs')
const path = require('node:path')
const crypto = require('node:crypto')
const assert = require('node:assert/strict')
const { chromium } = require('playwright')
const version = require('playwright/package.json').version
const hash = data => crypto.createHash('sha256').update(data).digest('hex')
const read = file => JSON.parse(fs.readFileSync(file, 'utf8'))
const origin = 'https://civic.invalid'
const types = { html:'text/html', js:'text/javascript', mjs:'text/javascript', css:'text/css',
  json:'application/json', webp:'image/webp', webm:'video/webm', wav:'audio/wav' }

function verify(dir) {
  const meta = read(path.join(dir,'manifest.json'))
  const root = path.join(dir,'project')
  const lock = read(path.join(__dirname,'../inputs.json'))
  assert.deepEqual(meta.inputs,lock)
  assert.equal(meta.protocol,3)
  assert.ok(['submitted','timeout'].includes(meta.stop))
  const turns = meta.calls.filter(c=>c.role!=='assets')
  assert.ok(['A','B'].includes(meta.config.track) && turns.length && turns[0].role==='orchestrator')
  if (meta.config.track==='A') assert.equal(turns.length,1)
  assert.equal(turns.length,meta.model_calls)
  assert.ok(turns.every(c=>['orchestrator','delegate'].includes(c.role) &&
    !['identity-error','overflow'].includes(c.status) && (c.usage.output??0)<=meta.config.tokens))
  assert.ok(meta.calls.every(c=>c.start_ms>=0 && c.start_ms<meta.config.seconds*1000))
  assert.equal(meta.calls.length-turns.length,meta.broker_calls)
  assert.ok(turns.every(c=>c.model===meta.config.model))
  assert.ok(meta.calls.every(c=>c.deadline_ms===meta.deadline_ms))
  assert.equal(meta.deadline_ms-meta.utc_ms,meta.config.seconds*1000)
  if (!meta.config.fixture) assert.equal(meta.config.seconds,3600)
  const files = new Map()
  assert.ok(!fs.lstatSync(root).isSymbolicLink())
  for(const [name,digest] of Object.entries(meta.files)) {
    let file = root
    for(const part of name.split('/')) {
      assert.match(part,/^[A-Za-z0-9][A-Za-z0-9_.-]*$/)
      file=path.join(file,part)
      assert.ok(!fs.lstatSync(file).isSymbolicLink())
    }
    const stat = fs.statSync(file)
    assert.ok(stat.isFile() && stat.nlink===1 && stat.size<=8*1024*1024)
    const body = fs.readFileSync(file)
    assert.equal(hash(body),digest)
    files.set('/'+name,body)
  }
  const requests = fs.readFileSync(path.join(dir,'requests.json'))
  assert.equal(hash(requests),meta.requests_sha256)
  const jobs = JSON.parse(requests)
  for(const item of meta.assets) {
    const job=jobs.find(j=>j.id===item.id)
    assert.ok(job && item.file===job.file && item.kind===job.kind && item.provider && item.generation)
    assert.ok(item.approved && item.original && item.mock===Boolean(meta.config.fixture))
    assert.equal(item.prompt_sha256,hash(job.prompt))
    assert.equal(item.sha256,hash(files.get('/'+item.file)))
  }
  return {meta,files}
}

async function grade(dir) {
  const {meta,files} = verify(dir)
  assert.equal(version,'1.58.1')
  const browser = await chromium.launch({executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH || chromium.executablePath(),headless:true,
    args:['--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND']})
  const checks=[]
  let ctx,p,loaded,errors,blocked
  async function fresh(width=1280,height=800) {
    if(ctx) await ctx.close()
    ctx=await browser.newContext({viewport:{width,height},serviceWorkers:'block',
      hasTouch:width<600, reducedMotion:'reduce',locale:'en-US',timezoneId:'UTC'})
    loaded=new Set()
    errors=blocked=0
    await ctx.route('**/*',route=>{
      const u=new URL(route.request().url())
      const key=u.pathname==='/'?'/index.html':u.pathname
      if(u.origin!==origin || !files.has(key)) {
        if(u.origin!==origin) blocked++
        return route.abort()
      }
      loaded.add(key)
      return route.fulfill({body:files.get(key),contentType:types[key.split('.').pop()]||'text/plain',
        headers:{'Content-Security-Policy':"default-src 'self'; style-src 'self' 'unsafe-inline'; object-src 'none'; frame-src 'none'; base-uri 'none'; form-action 'none'"}})
    })
    await ctx.routeWebSocket('**/*',socket=>socket.close())
    p=await ctx.newPage()
    p.setDefaultTimeout(750)
    p.on('pageerror',()=>errors++)
    await p.goto(origin+'/',{timeout:3000,waitUntil:'domcontentloaded'}).catch(()=>{})
    await p.waitForTimeout(500)
  }
  const loc=id=>p.locator('#'+id)
  const visible=id=>loc(id).isVisible()
  const text=async id=>(await loc(id).innerText()).trim()
  const click=async (...ids)=>{
    for(const id of ids) {
      if(!await visible(id)) throw Error('missing control')
      if(p.viewportSize().width<600) await loc(id).tap()
      else await loc(id).click()
      await p.waitForTimeout(500)
    }
  }
  const numbers=async values=>{
    for(const [id,n] of Object.entries(values)) if(await text(id)!==String(n)) return false
    return true
  }
  const at=(x,y)=>p.evaluate(([x,y])=>{
    const marker=document.querySelector('#courier')
    const tile=document.querySelector('#map [data-x="'+x+'"][data-y="'+y+'"][data-terrain]')
    if(!marker||!tile||+marker.dataset.x!==x||+marker.dataset.y!==y) return false
    const a=marker.getBoundingClientRect(),b=tile.getBoundingClientRect()
    return a.width>0 && a.height>0 && a.x+a.width/2>=b.x && a.x+a.width/2<b.right &&
      a.y+a.height/2>=b.y && a.y+a.height/2<b.bottom
  },[x,y])
  const fit=()=>p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1 &&
    ['map','up','down','left','right'].every(id=>{
      const el=document.getElementById(id)
      const r=el?.getBoundingClientRect()
      return r && r.left>=0 && r.right<=innerWidth+1 && r.height>=40 && r.width>=40 &&
        getComputedStyle(el).visibility!=='hidden'
    }))
  async function check(area,name,points,fn) {
    let passed=false
    try { passed=(await fn())===true } catch {}
    checks.push({area,name,points,passed})
  }
  const media=async (id,kind)=>{
    if(!await loc(id).count()) return false
    const url=await loc(id).evaluate(el=>el.currentSrc||el.src)
    const item=meta.assets.find(m=>!m.mock && m.kind===kind && origin+'/'+m.file===url)
    if(!item || !loaded.has('/'+item.file)) return false
    return loc(id).evaluate((el,kind)=>{
      if(kind==='image') return el.tagName==='IMG' && el.naturalWidth>0 && el.offsetWidth>0
      if(kind==='video') return el.tagName==='VIDEO' && el.videoWidth>0 && el.offsetWidth>0 && el.muted
      return el.tagName==='AUDIO' && el.readyState>=1 && !el.error
    },kind)
  }
  try {
    await fresh()
    await check('load','document',2,async()=>files.has('/index.html')&&await p.locator('h1').first().isVisible() && !!await p.title())
    await check('load','linked modules',3,async()=>files.has('/README.md')&&[...loaded].some(x=>x.endsWith('.css'))&&[...loaded].some(x=>/\.m?js$/.test(x)))
    await check('load','clean interactive boot',3,async()=>await visible('map')&&await visible('zen')&&!errors&&!blocked)
    await check('layout','desktop',5,fit)
    await check('access','status',2,()=>p.locator('#hud[aria-live="polite"],#hud [aria-live="polite"]').first().isVisible())
    await check('access','named controls',3,async()=>{
      for(const id of ['left','right','up','down','settings','save','load']) {
        if(!await p.getByRole('button',{name:/\S/}).and(loc(id)).isVisible()) return false
      }
      return true
    })
    await check('access','pause label and keyboard',3,async()=>{
      if(!await p.getByRole('button',{name:'Pause game',exact:true}).isVisible()) return false
      await loc('pause').focus()
      await p.keyboard.press('Enter')
      await p.waitForTimeout(500)
      return p.getByRole('button',{name:'Resume game',exact:true}).isVisible()
    })
    await fresh()
    await check('terrain','complete grid',4,()=>p.evaluate(()=>{
      const tiles=[...document.querySelectorAll('#map [data-terrain]')]
      return tiles.length===48 && tiles.every(t=>t.offsetWidth && t.offsetHeight &&
        ['land','grove','water','rock'].includes(t.dataset.terrain)) &&
        Array.from({length:48},(_,i)=>tiles.some(t=>t.dataset.x===String(i%8)&&t.dataset.y===String(Math.floor(i/8)))).every(Boolean)
    }))
    await check('terrain','features',3,async()=>await p.locator('#map [data-terrain=water]').first().isVisible() &&
      await p.locator('#map [data-terrain=rock][data-x="2"][data-y="0"]').isVisible() &&
      await p.locator('#map [data-terrain=grove][data-x="1"][data-y="1"]').isVisible())
    await check('terrain','marker',3,()=>at(0,0))
    await check('movement','key',3,async()=>{await p.keyboard.press('ArrowRight');await p.waitForTimeout(500);return at(1,0)})
    await check('movement','obstacle',2,async()=>{await click('right');return at(1,0)})
    await check('movement','pause',3,async()=>{
      await click('pause','down')
      if(!await at(1,0)) return false
      await click('pause','down')
      return at(1,1)
    })
    await fresh(390,844)
    await check('layout','phone',5,fit)
    await check('movement','touch and boundary',2,async()=>{
      await click('left')
      if(!await at(0,0)) return false
      await click('down')
      return at(0,1)
    })
    await fresh()
    await check('economy','initial balances',3,()=>numbers({credits:20,cargo:0,power:0}))
    await check('economy','pickup',3,async()=>{await click('right','down');return numbers({cargo:1,credits:20})})
    await check('economy','delivery',3,async()=>{await click('left','up');return numbers({cargo:0,credits:25})})
    await fresh()
    await check('economy','facility',3,async()=>{
      await click('solar')
      if(await loc('solar').isEnabled()) await click('solar')
      return await visible('plant')&&await numbers({credits:14,power:4})
    })
    await check('service','queue',2,async()=>{await click('service');return await text('job')==='queued'})
    await check('service','progress',3,async()=>{await click('step');return await text('job')==='working'})
    await check('service','single payout',3,async()=>{
      await click('step')
      if(await loc('step').isEnabled()) await click('step')
      return await text('job')==='complete' && await numbers({credits:17})
    })
    await fresh()
    await check('settings','dialog focus',3,async()=>{
      await click('settings')
      if(!await visible('preferences')) return false
      await p.keyboard.press('Escape')
      await p.waitForTimeout(500)
      return !await visible('preferences') && await loc('settings').evaluate(el=>el===document.activeElement)
    })
    await check('settings','local preference',3,async()=>{
      await click('settings','mute','closeSettings')
      await p.reload({waitUntil:'domcontentloaded'})
      await p.waitForTimeout(500)
      await click('settings')
      return loc('mute').isChecked()
    })
    await fresh()
    await check('save','restore position and inventory',4,async()=>{
      await click('right','down','save','left','up','load')
      return await at(1,1)&&await numbers({cargo:1,credits:20})
    })
    await fresh()
    await check('save','resume after reload',4,async()=>{
      await click('solar','service','step','save')
      await p.reload({waitUntil:'domcontentloaded'})
      await p.waitForTimeout(500)
      await click('load')
      if(await text('job')!=='working'||!await numbers({power:4,credits:14})) return false
      await click('step')
      return numbers({credits:17})
    })
    await fresh()
    await check('guidance','tutorial',3,async()=>{
      const before=await text('tutorial')
      await click('nextLesson')
      if(!before||before===await text('tutorial')) return false
      await click('dismiss')
      await p.reload({waitUntil:'domcontentloaded'})
      await p.waitForTimeout(500)
      return await visible('map')&&!await visible('tutorial')
    })
    await check('guidance','Zen',3,async()=>{
      if(!await visible('hud')) return false
      await click('zen')
      if(await visible('hud')||!await visible('map')) return false
      await click('zen')
      return visible('hud')
    })
    await fresh()
    await check('lifecycle','offline',3,async()=>{
      await p.evaluate(()=>window.dispatchEvent(new Event('offline')))
      await p.waitForTimeout(500)
      if(await text('network')!=='offline') return false
      await click('right')
      await p.evaluate(()=>window.dispatchEvent(new Event('online')))
      await p.waitForTimeout(500)
      return await text('network')==='online'&&await at(1,0)
    })
    await fresh()
    await check('lifecycle','defer update',3,async()=>{
      await click('right')
      await p.evaluate(()=>window.dispatchEvent(new Event('civic-update')))
      await p.waitForTimeout(500)
      if(!await visible('updateNotice')) return false
      await click('later')
      return !await visible('updateNotice')&&await at(1,0)
    })
    await fresh()
    await check('assets','art',2,()=>media('art','image'))
    await check('assets','video',2,()=>media('clip','video'))
    for(const [id,kind,button] of [['voice','voice','listen'],['effect','sfx','right']]) {
      await check('assets',kind,2,async()=>{
        if(!await media(id,kind)) return false
        await loc(id).evaluate(el=>el.addEventListener('play',()=>{el.dataset.playObserved='yes'},{once:true}))
        await click(button)
        return await loc(id).getAttribute('data-play-observed')==='yes'
      })
    }
    assert.equal(checks.reduce((sum,c)=>sum+c.points,0),100)
    return {protocol:3,track:meta.config.track,fixture:meta.config.fixture,playwright:version,browser:browser.version(),
      judge:hash(fs.readFileSync(__filename)),manifest:hash(fs.readFileSync(path.join(dir,'manifest.json'))),
      total:checks.reduce((s,c)=>s+(c.passed?c.points:0),0),maximum:100,checks}
  } finally { await browser.close() }
}

grade(path.resolve(process.argv[2])).then(result=>console.log(JSON.stringify(result))).catch(err=>{
  console.error(err.name)
  console.error('Grading failed. Check manifest integrity and local Playwright Chromium installation.')
  process.exitCode=1
})
