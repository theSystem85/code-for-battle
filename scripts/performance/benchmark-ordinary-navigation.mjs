// Hardware-GPU ordinary-navigation diagnostic; not a whole-game 60 FPS certificate.
// Launch against isolated baseline and candidate Vite servers; never run concurrently.
import { chromium } from 'playwright'
import { mkdir, writeFile } from 'node:fs/promises'
import { dirname } from 'node:path'
const output = process.env.BENCHMARK_OUTPUT || 'tmp/ordinary-navigation-gpu-results.json'
await mkdir(dirname(output), { recursive: true })
const browser = await chromium.launch({ channel: 'chrome', headless: false, ignoreDefaultArgs: ['--enable-unsafe-swiftshader'] })
try {
  const session = await browser.newBrowserCDPSession()
  const {gpu} = await session.send('SystemInfo.getInfo')
  const adapter = gpu.devices[0]
  if (!/Apple|NVIDIA|AMD|Intel/i.test(JSON.stringify(adapter)) || /swiftshader|llvmpipe|software|basic render|lavapipe/i.test(JSON.stringify(adapter)) || gpu.featureStatus.rasterization !== 'enabled') throw Error('Hardware GPU gate failed')
  console.log(JSON.stringify({adapter,rasterization:gpu.featureStatus.rasterization,browser:await browser.version()}))
  const summaries=[]
  for(const [name,url] of [['baseline',process.env.BENCHMARK_BASELINE_URL || 'http://127.0.0.1:4217'],['candidate',process.env.BENCHMARK_CANDIDATE_URL || 'http://127.0.0.1:4218']]) {
    const context=await browser.newContext({viewport:{width:1280,height:720},deviceScaleFactor:2})
    const page=await context.newPage(); await page.bringToFront()
    const errors=[];page.on('pageerror', e=>errors.push(e.message))
    await page.goto(`${url}/?tutorial=0&seed=11&size=100&players=2&oreFields=12`,{waitUntil:'domcontentloaded'})
    await page.waitForFunction(()=>window.gameState?.gameStarted&&window.gameInstance?.gameLoop?.allAssetsLoaded&&window.gameInstance?.renderer?.textureManager.allTexturesLoaded&&document.getElementById('loadingScreen')?.classList.contains('loading-screen--hidden'),null,{timeout:120000})
    const result=await page.evaluate(async()=>{
      const s=window.gameState, g=window.gameInstance
      s.gamePaused=true
      const {updateGlobalPathfinding}=await import('/src/game/pathfinding.js')
      const {clearPathCache}=await import('/src/game/pathCache.js')
      const {renderProfiler}=await import('/src/performance/renderProfiler.js')
      const {resetPerformanceStatistics}=await import('/src/performanceUtils.js')
      const {createUnit,initializeOccupancyMap}=await import('/src/units.js')
      const {factories,mapGrid,units}=await import('/src/main.js')
      const factory=factories.find(f=>f.id===s.humanPlayer||f.owner===s.humanPlayer)||factories[0]
      const occupied=new Set(units.map(u=>`${u.tileX},${u.tileY}`));let count=0
      for(let y=10;y<Math.min(35,mapGrid.length-1)&&count<100;y++) for(let x=10;x<Math.min(35,mapGrid[0].length-1)&&count<100;x++) {
        const t=mapGrid[y][x];if(t.type==='rock'||t.type==='water'||t.building||t.seedCrystal||occupied.has(`${x},${y}`))continue
        units.push(createUnit(factory,'ambulance',x,y));occupied.add(`${x},${y}`);count++
      }
      if(count!==100)throw Error('Insufficient visible courier slots '+count)
      s.occupancyMap=initializeOccupancyMap(units,mapGrid)
      s.scrollOffset.x=10*32;s.scrollOffset.y=10*32;g.gameLoop.requestRender()
      // Independent, matched noncombat navigation fixture: 100 couriers, a fixed
      // impassable divider, no actions or other game simulation effects.
      const grid=Array.from({length:24},(_,y)=>Array.from({length:45},(_,x)=>({x,y,type:x===22?'rock':'land',building:null,seedCrystal:false})))
      const occ=grid.map(row=>row.map(()=>0))
      const couriers=Array.from({length:100},(_,i)=>({id:`bench-courier-${i}`,owner:'player1',type:'ambulance',health:100,tileX:1+i%10,tileY:1+Math.floor(i/10),x:(1+i%10)*32,y:(1+Math.floor(i/10))*32,moveTarget:{x:33+i%10,y:1+Math.floor(i/10)},path:[]}))
      const nav={simulationTime:1000,lastGlobalPathCalc:1,humanPlayer:'player1'}
      clearPathCache();resetPerformanceStatistics();renderProfiler.setEnabled(true,{persist:false})
      const frames=[],calls=[],times=[];const start=performance.now();let last=null;let ticks=0,previous=0
      await new Promise(resolve=>{function frame(now){if(last!==null)frames.push(now-last);last=now
        if(now-start>=60000){resolve();return}
        nav.simulationTime=1000+ticks*1000/60
        const begin=performance.now();updateGlobalPathfinding(couriers,grid,occ,nav);times.push(performance.now()-begin)
        const computed=window.performanceStatistics.findPath?.callCount||0;calls.push(computed-previous);previous=computed;ticks++
        g.gameLoop.requestRender();requestAnimationFrame(frame)
      };requestAnimationFrame(frame)})
      const summarize=(arr)=>{const a=arr.slice().sort((x,y)=>x-y);const q=p=>a[Math.ceil(a.length*p)-1];return {mean:a.reduce((x,y)=>x+y,0)/a.length,p95:q(.95),p99:q(.99),max:q(1)}}
      const frameStats=summarize(frames),worst=frames.slice().sort((a,b)=>b-a).slice(0,Math.max(1,Math.ceil(frames.length*.01)))
      return {duration:performance.now()-start,ticks,fps:1000/frameStats.mean,onePercentLow:1000/(worst.reduce((a,b)=>a+b,0)/worst.length),frames:frameStats,over33:frames.filter(x=>x>33.4).length,over50:frames.filter(x=>x>50).length,over60HzDeadline:frames.filter(x=>x>16.667).length,searches:calls.reduce((a,b)=>a+b,0),peakSearches:Math.max(...calls),perTick:summarize(times),unreachable:couriers.filter(u=>!u.path?.length).length,visibleCouriers:count,dpr:devicePixelRatio,visibility:document.visibilityState,focus:document.hasFocus(),backend:s.renderStats?.gpuTerrain?.backend,heap:performance.memory?.usedJSHeapSize,canvas:{width:document.getElementById('gameCanvas')?.width,height:document.getElementById('gameCanvas')?.height}}
    })
    console.log(JSON.stringify({name,...result,errors})); summaries.push({name,...result,errors});await writeFile(output,JSON.stringify({gpu,summaries},null,2));await context.close()
  }
}finally{await browser.close()}
