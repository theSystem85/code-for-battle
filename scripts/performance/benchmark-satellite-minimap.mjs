import { chromium } from 'playwright'
import { writeFile } from 'node:fs/promises'
const browser = await chromium.launch({ channel: 'chrome', headless: false, ignoreDefaultArgs: ['--enable-unsafe-swiftshader'] })
try {
  const cdp=await browser.newBrowserCDPSession()
  const {gpu}=await cdp.send('SystemInfo.getInfo')
  const adapter=gpu.devices[0]
  if(!/Apple|NVIDIA|AMD|Intel/i.test(JSON.stringify(adapter))||/swiftshader|llvmpipe|software|basic render|lavapipe/i.test(JSON.stringify(adapter))||gpu.featureStatus.rasterization!=='enabled')throw Error('GPU gate failed')
  console.log(JSON.stringify({adapter,rasterization:gpu.featureStatus.rasterization,browser:await browser.version()}))
  const results=[]
  for(const size of [100,200])for(const [name,port] of [['baseline',4277],['candidate',4278]]) {
    const context=await browser.newContext({viewport:{width:1280,height:720},deviceScaleFactor:2})
    await context.addInitScript(()=>{globalThis.__RECORD_BOOT_TIMING=true;globalThis.__satelliteFrames=[];globalThis.__longTasks=[];new PerformanceObserver(list=>{for(const entry of list.getEntries())globalThis.__longTasks.push({start:entry.startTime,duration:entry.duration})}).observe({type:'longtask',buffered:true});let last;function frame(now){ if(last!==undefined)globalThis.__satelliteFrames.push({at:now,ms:now-last});last=now;requestAnimationFrame(frame)}requestAnimationFrame(frame)})
    const page=await context.newPage()
    await page.bringToFront()
    const errors=[]
    page.on('pageerror',e=>errors.push(e.message))
    await page.goto('http://127.0.0.1:'+port+'/?tutorial=0&seed=11&size='+size+'&players=2&oreFields=12',{waitUntil:'domcontentloaded'})
    await page.waitForFunction(()=>window.gameState?.gameStarted&&window.gameInstance?.gameLoop?.allAssetsLoaded&&document.getElementById('loadingScreen')?.classList.contains('loading-screen--hidden'),null,{timeout:120000})
    const result=await page.evaluate(async({candidate})=>{
      const interactiveAt=performance.now(),{getGameRenderer}=await import('/src/rendering.js')
      const renderer=getGameRenderer(),m=renderer.minimapRenderer,mapRenderer=renderer.mapRenderer
      const {mapGrid}=await import('/src/main.js')
      const wasReady=Boolean(m.satelliteImage?.grid===mapGrid)
      const patchTimes=[]
      const original=mapRenderer.drawBaseLayer
      mapRenderer.drawBaseLayer=function(...args){
        // Satellite patches have non-native transforms and minimap-scale canvases.
        const matrix=args[0]?.getTransform?.(),tracked=matrix&&matrix.a<0.25
        const start=performance.now()
        try{return original.apply(this,args)}finally{if(tracked)patchTimes.push(performance.now()-start)}
      }
      let readyAt=null
      const deadline=performance.now()+90000
      await new Promise(resolve=>{function poll(now){if(m.satelliteImage?.grid===mapGrid){readyAt=now;resolve()}else if(now>deadline)resolve();else requestAnimationFrame(poll)}requestAnimationFrame(poll)})
      const generationEnd=performance.now()
      await new Promise(resolve=>setTimeout(resolve,12000))
      const report=(start,end)=>{
        const a=window.__satelliteFrames.filter(x=>x.at-x.ms>=start&&x.at<=end).map(x=>x.ms).sort((a,b)=>a-b)
        if(!a.length)return null
        const q=p=>a[Math.ceil(a.length*p)-1],worst=a.slice(-Math.max(1,Math.ceil(a.length*.01)))
        return {samples:a.length,fps:1000/(a.reduce((x,y)=>x+y,0)/a.length),p95:q(.95),p99:q(.99),max:q(1),onePercentLow:1000/(worst.reduce((x,y)=>x+y,0)/worst.length)}
      }
      mapRenderer.drawBaseLayer=original
      const patchEntries=performance.getEntriesByName('satellite-patch').map(x=>({start:x.startTime,duration:x.duration}));
      const data={longTasks:window.__longTasks,patchEntries,stalls:window.__satelliteFrames.filter(x=>x.ms>33.4),matchedPlaying:report(interactiveAt,interactiveAt+10000),interactiveAt,wasReady,readyAt,generationMs:readyAt&&readyAt-interactiveAt,loading:report(0,interactiveAt),during:report(interactiveAt,generationEnd),after:report(generationEnd,performance.now()),patchMaxMs:Math.max(0,...patchTimes),patchSamples:patchTimes.length,actualMapSize:mapGrid.length,bootTiming:window.__bootTiming,backend:window.gameState.renderStats?.gpuTerrain?.backend,visibility:document.visibilityState,dpr:devicePixelRatio}
      if(candidate&&readyAt) {
        const {satellitePatches}=await import('/src/rendering/prepared/satelliteMinimap.js')
        const old=m.satelliteImage.canvas,width=old.width,height=old.height
        const a=document.createElement('canvas'),b=document.createElement('canvas')
        a.width=b.width=width;a.height=b.height=height
        const ac=a.getContext('2d',{willReadFrequently:true}),bc=b.getContext('2d',{willReadFrequently:true})
        const draw=mapRenderer.createSatellitePatchRenderer(mapGrid)
        mapRenderer.renderSatelliteTerrain(ac,mapGrid)
        for(const patch of satellitePatches(mapGrid[0].length,mapGrid.length,width,height)){
          draw(bc,patch,width,height)
        }
        const aa=ac.getImageData(0,0,width,height).data,bb=bc.getImageData(0,0,width,height).data
        let changed=0,large=0,sum=0,max=0
        for(let i=0;i<aa.length;i+=4){let d=0;for(let j=0;j<4;j++)d=Math.max(d,Math.abs(aa[i+j]-bb[i+j]));if(d)changed++;if(d>12)large++;sum+=d;max=Math.max(max,d)}
        data.comparisonImages=[a.toDataURL(),b.toDataURL()];data.quality={width,height,changedPixels:changed,largePixels:large,maxChannelDifference:max,meanMaxChannelDifference:sum/(aa.length/4)}
      }
      return data
    },{candidate:name==='candidate'})
    if(result.comparisonImages){ for(const [i,image] of result.comparisonImages.entries())await writeFile('/tmp/cfb-satellite-'+size+'-'+i+'.png',Buffer.from(image.split(',')[1],'base64'));delete result.comparisonImages }
    console.log(JSON.stringify({size,name,...result,errors}))
    results.push({size,name,...result,errors})
    await writeFile('/tmp/cfb-satellite-gpu-results-v2.json',JSON.stringify({gpu,results},null,2))
    await context.close()
  }
}finally{await browser.close()}
