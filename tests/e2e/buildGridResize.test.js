import { devices, expect, test } from '@playwright/test'
import { prepareRegressionScenario } from './helpers/regressionScenario.js'

test.use({
  viewport: devices['iPhone 13'].viewport,
  userAgent: devices['iPhone 13'].userAgent,
  hasTouch: true,
  isMobile: true,
  deviceScaleFactor: 1
})

async function revealBuildButtons(page) {
  await page.evaluate(() => {
    const style = document.createElement('style')
    style.textContent = '#sidebar #buildingsTabContent .production-button { display: block !important; }'
    document.head.appendChild(style)
  })
}

async function swipeBuildList(page, deltaY) {
  const grid = page.locator('#sidebar #buildingsTabContent')
  const box = await grid.boundingBox()
  const x = box.x + box.width / 2
  const y = box.y + Math.min(box.height / 2, 70)
  const client = await page.context().newCDPSession(page)
  await client.send('Input.dispatchTouchEvent', {
    type: 'touchStart',
    touchPoints: [{ x, y, id: 1 }]
  })
  await client.send('Input.dispatchTouchEvent', {
    type: 'touchMove',
    touchPoints: [{ x, y: y - deltaY, id: 1 }]
  })
  await client.send('Input.dispatchTouchEvent', {
    type: 'touchEnd',
    touchPoints: []
  })
  await client.detach()
}

test('[E00297] mobile expanded sidebar reaches the content below the build list and keeps a dragged height', async({ page }, testInfo) => {
  await prepareRegressionScenario(page, '419', 64)
  await expect(page.locator('body')).toHaveClass(/mobile-portrait/)
  await page.locator('#mobileSidebarExpandBtn').click()
  await expect(page.locator('body')).not.toHaveClass(/sidebar-condensed/)
  const handle = page.locator('#buildGridResizeHandle')
  const grid = page.locator('#sidebar #buildingsTabContent')
  const sidebar = page.locator('#sidebarScroll')
  const speed = page.locator('#sidebar #speedControl')
  await revealBuildButtons(page)
  await expect.poll(() => grid.evaluate((element) => element.scrollHeight > element.clientHeight + 1)).toBe(true)
  await expect(handle).toBeVisible()
  await handle.scrollIntoViewIfNeeded()
  const handleBox = await handle.boundingBox()
  expect(handleBox.height).toBeGreaterThanOrEqual(32)
  const knobClipWidth = 140
  const knobClipHeight = 56
  await page.screenshot({
    path: testInfo.outputPath('build-grid-resize-handle.png'),
    clip: {
      x: Math.max(0, handleBox.x + handleBox.width / 2 - knobClipWidth / 2),
      y: Math.max(0, handleBox.y + handleBox.height / 2 - knobClipHeight / 2),
      width: knobClipWidth,
      height: knobClipHeight
    }
  })

  await grid.evaluate((element) => { element.scrollTop = element.scrollHeight })
  const before = await sidebar.evaluate((element) => element.scrollTop)
  await swipeBuildList(page, 160)
  await expect.poll(() => sidebar.evaluate((element) => element.scrollTop)).toBeGreaterThan(before)

  for (let step = 0; step < 6; step += 1) {
    const reached = await speed.evaluate((element) => {
      const port = document.getElementById('sidebarScroll').getBoundingClientRect()
      const item = element.getBoundingClientRect()
      return item.top < port.bottom - 4 && item.bottom > port.top
    })
    if (reached) break
    await swipeBuildList(page, 180)
  }
  await expect.poll(() => speed.evaluate((element) => {
    const port = document.getElementById('sidebarScroll').getBoundingClientRect()
    const item = element.getBoundingClientRect()
    return item.top < port.bottom - 4 && item.bottom > port.top
  })).toBe(true)
  const speedBox = await speed.boundingBox()
  await page.screenshot({
    path: testInfo.outputPath('build-grid-sidebar-below.png'),
    clip: {
      x: 0,
      y: Math.max(0, speedBox.y - 24),
      width: 390,
      height: Math.min(220, 844 - Math.max(0, speedBox.y - 24))
    }
  })

  const heightBefore = await grid.evaluate((element) => Number.parseFloat(window.getComputedStyle(element).maxHeight))
  await handle.scrollIntoViewIfNeeded()
  const dragFrom = await handle.boundingBox()
  await page.mouse.move(dragFrom.x + dragFrom.width / 2, dragFrom.y + dragFrom.height / 2)
  await page.mouse.down()
  await page.mouse.move(dragFrom.x + dragFrom.width / 2, dragFrom.y + 8, { steps: 6 })
  await page.mouse.up()
  const heightAfter = await grid.evaluate((element) => Number.parseFloat(window.getComputedStyle(element).maxHeight))
  expect(heightAfter).toBeLessThan(heightBefore)
  expect(heightAfter).toBeGreaterThan(40)

  await page.reload()
  await page.waitForFunction(() => Boolean(window.gameState?.gameStarted), null, { timeout: 30000 })
  await page.locator('#mobileSidebarExpandBtn').click()
  await expect.poll(() => page.locator('#sidebar #buildingsTabContent').evaluate((element) => {
    return Number.parseFloat(window.getComputedStyle(element).maxHeight)
  })).toBe(heightAfter)
})
