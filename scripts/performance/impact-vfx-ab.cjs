const { chromium } = require('playwright');
(async () => {
  const b = await chromium.launch({headless:false, executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', args:['--window-size=1280,950','--disable-background-timer-throttling','--disable-renderer-backgrounding']});
  try {
    const cdp=await b.newBrowserCDPSession();
    const gpu=(await cdp.send('SystemInfo.getInfo')).gpu;
    console.log(JSON.stringify({gpu:gpu.devices,features:gpu.featureStatus,renderer:gpu.auxAttributes?.glRenderer}));
    if (!gpu.devices.some(d=>/Apple|Metal/i.test(d.deviceString+' '+d.vendorString)) || /SwiftShader|software/i.test(gpu.auxAttributes?.glRenderer||'') || !/enabled/i.test(gpu.featureStatus?.['2d_canvas']||'')) throw Error('Not verified hardware canvas');
    const page=await b.newPage({viewport:{width:1280,height:800},deviceScaleFactor:2});
    await page.goto((process.env.IMPACT_BENCH_URL || 'http://127.0.0.1:4193/benchmark-impact.html'));
    const result=await page.evaluate(async () => {
      const after=await import('/src/rendering/vfx/impactVfx.js');
      const before=await import('/src/rendering/vfx/impactVfx.before-benchmark.js');
      const canvas=document.querySelector('canvas'), ctx=canvas.getContext('2d',{alpha:false});
      const width=1280,height=800,dpr=devicePixelRatio;
      canvas.width=width*dpr; canvas.height=height*dpr; ctx.scale(dpr,dpr);
      const state={lowEnd:false,shadowOfWarEnabled:false}, scroll={x:0,y:0};
      const next=()=>new Promise(requestAnimationFrame);
      const q=(values,p)=>{const a=[...values].sort((a,b)=>a-b);return a[Math.floor((a.length-1)*p)]};
      async function trial(module,label,collect) {
        const pool=new module.ImpactVfx();
        // 16 concurrent fictional presentation events occupy the entire pool.
        const events=Array.from({length:16},(_,i)=>({x:180+i%4*245,y:140+Math.floor(i/4)*165,visualSeed:1234+i*43,startTime:0,duration:1500,loop:true,maxRadius:40,impactProfile:module.selectImpactProfile('howitzer'),impactSurface:'ground',impactAngle:0}));
        const t0=await next(), times=[], cpu=[]; let last=t0;
        for(let i=0;i<330;i++){
          const t=await next(); const now=t-t0;
          const start=performance.now();
          ctx.fillStyle='#565345';ctx.fillRect(0,0,width,height);
          scroll.x=24*Math.sin(now/500);scroll.y=12*Math.sin(now/700);
          pool.beginFrame(now);
          for(const event of events) pool.emit(event,now,false);
          pool.render(ctx,state,scroll,now,width,height);
          if(i>=30){times.push(t-last);cpu.push(performance.now()-start)}
          last=t;
        }
        if(!collect)return null;
        return {label,frames:times.length,fps:1000/(times.reduce((a,b)=>a+b,0)/times.length),p95:q(times,.95),p99:q(times,.99),max:Math.max(...times),misses:times.filter(t=>t>17.1).length,cpuP95:q(cpu,.95),cpuP99:q(cpu,.99),cpuMax:Math.max(...cpu),pool:pool.particles.length,profile:events[0].impactProfile,dpr,visibility:document.visibilityState};
      }
      const runs=[];
      for(const [m,label] of [[before,'before'],[after,'after'],[after,'after'],[before,'before']]) runs.push(await trial(m,label,true));
      return runs;
    });
    console.log(JSON.stringify(result));
  } finally {await b.close()}
})().catch(err=>{console.error(err.message);process.exit(1)});
