import { chromium } from 'playwright'
import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import assert from 'node:assert/strict'
import { test, after } from 'node:test'

const browser = await chromium.launch({ channel: 'chrome', args:['--disable-gpu'] })
after(() => browser.close())
const page = await browser.newPage({ viewport:{ width:1320, height:780 } })
await page.goto(new URL('../../../public/docs/terrain-study-20261225/index.html',import.meta.url).href)
async function capture(name) {
  const directory = process.env.CFB_TERRAIN_CAPTURE_DIR
  if (!directory) return
  await mkdir(directory, { recursive: true })
  const shot = await page.screenshot()
  const data = await page.evaluate(async src => {
    const img = new Image()
    img.src = src
    await img.decode()
    const canvas = document.createElement('canvas')
    canvas.width = img.width
    canvas.height = img.height
    canvas.getContext('2d').drawImage(img,0,0)
    return canvas.toDataURL('image/webp',.85).split(',')[1]
  }, 'data:image/png;base64,'+shot.toString('base64'))
  await writeFile(join(directory, name+'.webp'),Buffer.from(data,'base64'))
}
const read = () => page.evaluate(()=>Array.from(document.querySelectorAll('canvas'),c=>c.toDataURL()))
const original = await read()
await capture('shaded')
await page.getByText('Flat ground',{exact:true}).click()
await capture('flat')
await page.evaluate(()=>{window.flatPixels=Array.from(document.querySelectorAll('canvas'),c=>c.getContext('2d').getImageData(0,0,408,408).data)})
await page.getByText('Shaded recesses',{exact:true}).click()
test('Switching treatments reproduces three distinct panels',async()=>{
  assert.equal(new Set(original).size,3)
  assert.deepEqual(await read(),original)
})
test('Broad floors, directional banks and stable foreground fixtures',async()=>{
  const results = await page.evaluate(()=>Array.from(document.querySelectorAll('canvas'),(canvas,k)=>{
    const data=canvas.getContext('2d').getImageData(0,0,408,408).data
    const base=window.flatPixels[k]
    let area=0, fixtures=0, dark=0, bright=0
    for(let i=0;i<data.length;i+=4){
      const x=i/4%408,y=Math.floor(i/1632)
      const delta=Math.abs(data[i]-base[i])+Math.abs(data[i+1]-base[i+1])+Math.abs(data[i+2]-base[i+2])
      if(x>=144 && x<264 && y>=150 && y<226 && delta>20) area++
      if((y>=329 || (x<77 && y<56) || (x>=334 && y>=48 && y<86) || (x>=45 && x<69 && y>=288 && y<300)) && delta) fixtures++
      if(x>142 && x<266 && y>75 && y<137 && data[i+1]<74) dark++
      if(x>142 && x<266 && y>240 && y<298 && data[i]>156) bright++
    }
    return {area,fixtures,dark,bright}
  }))
  console.log(results)
  for(const r of results){
    assert.equal(r.fixtures,0)
    assert.ok(r.area>7200 && r.dark>600 && r.bright>600)
  }
})

test('Phone-width preview stacks panels without horizontal overflow', async () => {
  await page.setViewportSize({ width: 390, height: 844 })
  const layout = await page.evaluate(() => ({
    width: document.documentElement.scrollWidth,
    panels: Array.from(document.querySelectorAll('article'), n => {
      const r = n.getBoundingClientRect()
      return { x: r.x, y: r.y, width: r.width }
    })
  }))
  assert.ok(layout.width <= 390)
  assert.equal(new Set(layout.panels.map(p => p.x)).size, 1)
  assert.ok(layout.panels[0].y < layout.panels[1].y && layout.panels[1].y < layout.panels[2].y)
  assert.ok(layout.panels.every(p => p.width > 330 && p.width <= 390))
  await page.getByText('Flat ground', { exact: true }).click()
  await page.getByText('Shaded recesses', { exact: true }).click()
  assert.deepEqual(await read(), original)
})
