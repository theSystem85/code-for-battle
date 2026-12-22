import { chromium } from 'playwright'
import { fileURLToPath } from 'node:url'
import { spawn } from 'node:child_process'
const cwd=fileURLToPath(new URL('../..', import.meta.url))
const port = '5196'
const origin=`http://127.0.0.1:${port}`
const server=spawn('npm',['run','dev','--','--host','127.0.0.1','--port',port,'--strictPort'],{cwd,env:{...process.env,VITE_HEADLESS_E2E_MUTE_AUDIO:'1'},stdio:['ignore','pipe','pipe']})
server.stdout.resume();server.stderr.resume()
let browser
try {
  for(let i=0;i<80;i++){try{if((await fetch(origin)).ok)break}catch{};await new Promise(r=>setTimeout(r,250))}
  browser=await chromium.launch({channel:'chrome',headless:false,args:['--use-angle=metal','--disable-software-rasterizer','--mute-audio']})
  const page=await browser.newPage({viewport:{width:1280,height:800}})
  await page.route('**/assets/neutral-probe-old.css',r=>r.fulfill({contentType:'text/css',body:'#neutral-update-probe{font-size:10px}'}))
  await page.route('**/assets/neutral-probe-new.css',async r=>{await new Promise(x=>setTimeout(x,600));await r.fulfill({contentType:'text/css',body:'#neutral-update-probe{font-size:12px}'})})
  await page.route('**/assets/update-notice-12345678.js*',async r=>{await new Promise(x=>setTimeout(x,3000));await r.fulfill({contentType:'text/javascript',body:'export const hotSwappable=true;export const safeUpdateText=()=>"Verified neutral update";'})})
  await page.addInitScript(()=>{localStorage.setItem('cfb-story-intro-v1','seen');localStorage.setItem('rts_tutorial_settings',JSON.stringify({showTutorial:false,speechEnabled:false}));localStorage.setItem('rts_tutorial_progress',JSON.stringify({completed:true,stepIndex:0}));globalThis.__PLAYWRIGHT_MUTE_AUDIO__=true})
  await page.goto(origin+'/?seed=11&size=100&players=2',{waitUntil:'domcontentloaded'})
  await page.waitForFunction(()=>window.gameState?.gameStarted && document.getElementById('loadingScreen')?.classList.contains('loading-screen--hidden'),null,{timeout:60000})
  const hardware=await page.evaluate(()=>{
    const c=document.createElement('canvas'), gl=c.getContext('webgl2')
    const info=gl?.getExtension('WEBGL_debug_renderer_info')
    return {gpu:info?gl.getParameter(info.UNMASKED_RENDERER_WEBGL):null,dpr:devicePixelRatio,canvas:{w:document.getElementById('gameCanvas')?.width,h:document.getElementById('gameCanvas')?.height}}
  })
  console.log('hardware',JSON.stringify(hardware))
  if(!hardware.gpu || /swiftshader|llvmpipe|software/i.test(hardware.gpu)||!/Apple|Metal/i.test(hardware.gpu))throw Error('No qualifying hardware GPU')
  await page.evaluate(async()=>{
    const {createLiveUpdater}=await import('/src/pwa/liveUpdate.js')
    const {setActiveLiveSwapScheduler}=await import('/src/pwa/liveSwapScheduler.js')
    const {GAME_STATE_SCHEMA_VERSION:schema}=await import('/src/gameStateSchema.js')
    const old={version:'0.0.1',commit:'probe-old',stateSchemaVersion:schema,jsSignature:'js-old',coreJsSignature:'neutral-core',css:{'html:0':'/assets/neutral-probe-old.css'},modules:{'update-notice':{url:'/assets/update-notice-aaaaaaaa.js',signature:'old'}}}
    const next={...old,version:'0.0.2',commit:'probe-new',jsSignature:'js-new',css:{'html:0':'/assets/neutral-probe-new.css'},update:{kind:'safe'},modules:{'update-notice':{url:'/assets/update-notice-12345678.js',signature:'new'}}}
    let offered=old
    const link=document.createElement('link');link.rel='stylesheet';link.href=old.css['html:0'];document.head.append(link)
    const probe=document.createElement('div');probe.id='neutral-update-probe';probe.style.position='absolute';probe.style.left='-9999px';document.body.append(probe)
    const updater=createLiveUpdater({running:old,runningSchema:schema,getGameState:()=>window.gameState,seamlessEnabled:()=>true,fetchImpl:async()=>({ok:true,json:async()=>offered}),reload:()=>{window.__unexpectedReload=true}})
    setActiveLiveSwapScheduler(updater.swapScheduler)
    await updater.check()
    window.__neutralOffer=async()=>{offered=next;return updater.check()}
    window.__readNeutral=()=>({version:updater.getBaseline()?.commit,font:getComputedStyle(probe).fontSize,paused:window.gameState.gamePaused,unexpectedReload:!!window.__unexpectedReload})
    window.__sample=ms=>new Promise(resolve=>{
      const s=window.gameState, initialX=s.scrollOffset.x, initialY=s.scrollOffset.y
      const frames=[],longTasks=[]
      let observer
      try{observer=new PerformanceObserver(list=>{for(const t of list.getEntries())longTasks.push(t.duration)});observer.observe({type:'longtask',buffered:false})}catch{}
      const start=performance.now(), gameStart=s.gameTime
      let last=start
      const frame=now=>{
        frames.push(now-last);last=now
        // Neutral, repeated bounded camera pan; no orders or entity changes.
        s.scrollOffset.x=Math.max(0,initialX+120+120*Math.sin((now-start)/650))
        s.scrollOffset.y=Math.max(0,initialY+60+60*Math.sin((now-start)/850))
        if(now-start<ms)requestAnimationFrame(frame)
        else{
          observer?.disconnect(); s.scrollOffset.x=initialX;s.scrollOffset.y=initialY
          frames.shift(); const sorted=frames.slice().sort((a,b)=>a-b)
          const pct=p=>sorted[Math.min(sorted.length-1,Math.floor(sorted.length*p))]
          resolve({n:frames.length,fps:1000*frames.length/frames.reduce((a,b)=>a+b,0),p95:pct(.95),p99:pct(.99),max:pct(1),over33:frames.filter(x=>x>33.4).length,longTasks,gameTimeDelta:s.gameTime-gameStart})
        }
      };requestAnimationFrame(frame)
    })
  })
  await page.waitForTimeout(1000)
  const baseline=await page.evaluate(()=>window.__sample(5500))
  const offered=await page.evaluate(()=>window.__neutralOffer())
  if(offered!=='hot-ready')throw Error('Compatible offer missing')
  const sampling=page.evaluate(()=>window.__sample(5500))
  await page.getByRole('button',{name:'Load',exact:true}).first().click()
  const staging=await sampling
  const result=await page.evaluate(()=>window.__readNeutral())
  console.log(JSON.stringify({baseline,staging,result}))
  if(result.version!=='probe-new'||result.font!=='12px'||result.paused||result.unexpectedReload)throw Error('Safe-point update failed')
} finally {await browser?.close();server.kill()}
