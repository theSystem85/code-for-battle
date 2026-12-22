// Matched HUD-active hardware diagnostic; not a whole-game performance certificate.
import { chromium } from 'playwright'
import { mkdir, writeFile } from 'node:fs/promises'
import { dirname } from 'node:path'
const output = process.env.BENCHMARK_OUTPUT || 'tmp/microstutter-hud-gpu-results.json'
await mkdir(dirname(output), { recursive: true })
const browser=await chromium.launch({channel:'chrome',headless:false,ignoreDefaultArgs:['--enable-unsafe-swiftshader']})
try {
 const session=await browser.newBrowserCDPSession(); const {gpu}=await session.send('SystemInfo.getInfo'); const adapter=gpu.devices[0]
 if(!/Apple|NVIDIA|AMD|Intel/i.test(JSON.stringify(adapter))||/swiftshader|llvmpipe|software|basic render|lavapipe/i.test(JSON.stringify(adapter))||gpu.featureStatus.rasterization!=='enabled')throw Error('GPU gate failed')
 console.log(JSON.stringify({adapter,rasterization:gpu.featureStatus.rasterization,browser:await browser.version()}))
 const summaries=[]
 for(const [name,url] of [['baseline',process.env.BENCHMARK_BASELINE_URL || 'http://127.0.0.1:4223'],['candidate',process.env.BENCHMARK_CANDIDATE_URL || 'http://127.0.0.1:4224']]) {
  const context=await browser.newContext({viewport:{width:1280,height:720},deviceScaleFactor:2});const page=await context.newPage();await page.bringToFront(); const errors=[];page.on('pageerror',e=>errors.push(e.message))
  await page.goto(`${url}/?tutorial=0&seed=11&size=100&players=2&oreFields=12`,{waitUntil:'domcontentloaded'})
  await page.waitForFunction(()=>window.gameState?.gameStarted&&window.gameInstance?.gameLoop?.allAssetsLoaded&&window.gameInstance?.renderer?.textureManager.allTexturesLoaded&&document.getElementById('loadingScreen')?.classList.contains('loading-screen--hidden'),null,{timeout:120000})
  await page.evaluate(async()=>{
   const s=window.gameState,g=window.gameInstance;s.gamePaused=true
   for(const party of s.partyStates||[]) party.aiActive=false
   const {createUnit,initializeOccupancyMap}=await import('/src/units.js');const {factories,mapGrid,units}=await import('/src/main.js')
   const factory=factories.find(f=>f.id===s.humanPlayer||f.owner===s.humanPlayer)||factories[0];const occupied=new Set(units.map(u=>`${u.tileX},${u.tileY}`));let count=0
   for(let y=10;y<Math.min(35,mapGrid.length-1)&&count<100;y++)for(let x=10;x<Math.min(35,mapGrid[0].length-1)&&count<100;x++){
    const t=mapGrid[y][x];if(t.type==='rock'||t.type==='water'||t.building||t.seedCrystal||occupied.has(`${x},${y}`))continue
    units.push(createUnit(factory,'ambulance',x,y));occupied.add(`${x},${y}`);count++
   }
   if(count!==100)throw Error('Insufficient courier slots');s.occupancyMap=initializeOccupancyMap(units,mapGrid);s.scrollOffset.x=10*32;s.scrollOffset.y=10*32;s.gamePaused=false;g.gameLoop.resumeFromPause()
  })
  await page.waitForFunction(()=>window.gameInstance.gameLoop.bootFrameEnded===true)
  if(!await page.locator('#fpsDisplay').isVisible())await page.keyboard.press('p')
  await page.waitForFunction(()=>document.getElementById('fpsDisplay')?.classList.contains('visible'))
  const result=await page.evaluate(async()=>{
   const s=window.gameState,g=window.gameInstance,display=g.gameLoop.fpsDisplay,original=display.updateFPS
   let calls=0,total=0,max=0;display.updateFPS=function(...args){const start=performance.now();try{return original.apply(this,args)}finally{const ms=performance.now()-start;calls++;total+=ms;max=Math.max(max,ms)}}
   const frames=[],start=performance.now();let last=null
   await new Promise(resolve=>{function frame(now){if(last!==null)frames.push(now-last);last=now;if(now-start<30000)requestAnimationFrame(frame);else resolve()}requestAnimationFrame(frame)})
   display.updateFPS=original
   const a=frames.slice().sort((x,y)=>x-y),q=p=>a[Math.ceil(a.length*p)-1],mean=a.reduce((x,y)=>x+y,0)/a.length,worst=a.slice(-Math.max(1,Math.ceil(a.length*.01)))
   return {duration:performance.now()-start,fps:1000/mean,p95:q(.95),p99:q(.99),max:q(1),onePercentLow:1000/(worst.reduce((x,y)=>x+y,0)/worst.length),longFrames:frames.filter(x=>x>33.4).length,updateFPS:{calls,meanMs:total/calls,maxMs:max},hudVisible:document.getElementById('fpsDisplay').classList.contains('visible'),microstutters:document.getElementById('frameMicrostutters')?.textContent||null,gamePaused:s.gamePaused,backend:s.renderStats?.gpuTerrain?.backend,visibility:document.visibilityState,focus:document.hasFocus(),dpr:devicePixelRatio,units:g.units.length,canvas:{width:document.getElementById('gameCanvas')?.width,height:document.getElementById('gameCanvas')?.height}}
  })
  console.log(JSON.stringify({name,...result,errors}));summaries.push({name,...result,errors});await writeFile(output,JSON.stringify({gpu,summaries},null,2));await context.close()
 }
}finally{await browser.close()}
