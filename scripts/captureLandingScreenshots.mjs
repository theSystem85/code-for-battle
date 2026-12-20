// Run npm run dev, then node scripts/captureLandingScreenshots.mjs
import { chromium } from '@playwright/test'
import sharp from 'sharp'

const base = process.env.PLAYWRIGHT_BASE_URL || 'http://127.0.0.1:5173'
const browser = await chromium.launch({
  executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH,
  args: ['--mute-audio']
})
const shots = new Map()
async function capture(mobile, views) {
  const context = await browser.newContext({
    hasTouch: mobile,
    isMobile: mobile,
    viewport: views[0],
    deviceScaleFactor: 2
  })
  const page = await context.newPage()
  const errors = []
  page.on('pageerror', (error) => errors.push(error))
  page.setDefaultTimeout(120000)
  await page.addInitScript(() => {
    localStorage.setItem('rts_graphics_settings', JSON.stringify({ rendererBackendChoice: 'webgl' }))
    localStorage.setItem(
      'rts_tutorial_settings',
      JSON.stringify({ showTutorial: false, speechEnabled: false })
    )
    localStorage.setItem('rts-game-master-volume', '0')
  })
  await page.goto(base)
  await page.waitForFunction(
    () => document.querySelector('.loading-screen--hidden') && window.gameInstance && window.gameState
  )
  await page.evaluate(async () => (await import('/scripts/landingBattle.js')).stageBattle())
  await page.addStyleTag({
    content: `
    #fpsDisplay,.notification,.tutorial-overlay,.tutorial-card,#gamepadCursor,#mobileMinimapOverlay,#minimapViewport{display:none!important}
    *{cursor:none!important}
  `
  })
  for (const { width, height, name, x, y } of views) {
    await page.setViewportSize({ width, height })
    if (name === 'Backdrop')
      await page.addStyleTag({
        content: ':root{--sidebar-width:0px!important} #sidebar{display:none!important}'
      })
    await page.evaluate(() => window.dispatchEvent(new Event('resize')))
    await page.waitForTimeout(600)
    await page.evaluate(
      async ([x, y]) => (await import('/scripts/landingBattle.js')).frameBattle(x, y),
      [x, y]
    )
    await page.waitForTimeout(700)
    await page.evaluate(() => window.gameInstance.gameLoop.requestRender())
    await page.waitForTimeout(350)
    const png = await page.screenshot({ animations: 'disabled', scale: 'css' })
    if (errors.length) throw errors[0]
    shots.set(name, png)
    console.log(name)
  }
  await context.close()
}
async function writeShots() {
  const file = (label) => 'public/images/docs/GamePlay' + label + '.webp'
  for (const [name, png] of shots) {
    await sharp(png).webp({ quality: 85 }).toFile(file(name))
    if (name === 'Backdrop') await sharp(png).resize(960).webp({ quality: 85 }).toFile(file('BackdropMobile'))
  }
}
try {
  await capture(false, [
    { name: 'Desktop', width: 1600, height: 1000, x: 0, y: 0 },
    { name: 'Backdrop', width: 1920, height: 1080, x: 0, y: 0 }
  ])
  await capture(true, [
    { name: 'Landscape', width: 845, height: 392, x: -3, y: -3.8 },
    { name: 'Portrait', width: 391, height: 846, x: -1.6, y: 0 }
  ])
  await writeShots()
} finally {
  await browser.close()
}
