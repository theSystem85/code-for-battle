import { chromium } from 'playwright'
const browser=await chromium.launch({channel:'chrome',headless:false,ignoreDefaultArgs:['--enable-unsafe-swiftshader']})
try {
 for(const fallback of [false,true]) {
   const context=await browser.newContext({viewport:{width:1280,height:720},deviceScaleFactor:2})
   if(fallback)await context.addInitScript(()=>{const Native=window.Worker;window.Worker=class extends Native {constructor(url,options){if(String(url).includes('satelliteMinimap.worker'))throw Error('Synthetic unsupported worker');super(url,options)}}})
   const page=await context.newPage()
   await page.goto('http://127.0.0.1:4278/?tutorial=0&seed=11&size=100&players=2&oreFields=12')
   await page.waitForFunction(()=>window.gameState?.gameStarted&&document.getElementById('loadingScreen')?.classList.contains('loading-screen--hidden'),null,{timeout:60000})
   const result=await page.evaluate(async()=>{
     const {getGameRenderer}=await import('/src/rendering.js')
     const renderer=getGameRenderer().minimapRenderer
     const atInteractive=Boolean(renderer.satelliteImage)
     const end=performance.now()+20000
     while(!renderer.satelliteImage&&performance.now()<end)await new Promise(r=>setTimeout(r,50))
     return {atInteractive,lateImage:renderer.satelliteImage?.canvas?.constructor?.name??null}
   })
   console.log(JSON.stringify({fallback,...result}))
   if(result.atInteractive||result.lateImage!==(fallback?'HTMLCanvasElement':'ImageBitmap'))throw Error('Incorrect background lifecycle')
   await context.close()
 }
}finally{await browser.close()}
