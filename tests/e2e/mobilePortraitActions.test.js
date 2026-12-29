import { expect, test } from '@playwright/test'
import { waitForLoadingScreenHidden } from './helpers/loadingScreen.js'

test.use({ viewport: { width: 430, height: 932 }, isMobile: true, hasTouch: true, deviceScaleFactor: 3, reducedMotion: 'reduce' })

test('[E98405] portrait actions fit narrow phones, omit Zen and present white playback icons', async({ page }, info) => {
  await page.addInitScript(() => {
    localStorage.setItem('rts_tutorial_settings', JSON.stringify({ showTutorial: false, speechEnabled: false }))
    localStorage.setItem('rts_tutorial_progress', JSON.stringify({ completed: true, stepIndex: 0 }))
    localStorage.setItem('cfb-story-intro-v1', 'seen')
  })
  await page.goto('/?seed=11&size=64&players=1&tutorial=0')
  await waitForLoadingScreenHidden(page)
  const skip = page.getByRole('button', { name: 'Skip tutorial', exact: true })
  if (await skip.isVisible()) await skip.click()
  await expect(page.locator('body')).toHaveClass(/mobile-portrait/)
  await expect(page.locator('body')).toHaveClass(/sidebar-condensed/)
  await expect(page.locator('#zenModeBtn')).toBeHidden()
  const pause = page.locator('#pauseBtn')
  for (const width of [430, 390, 320]) {
    await page.setViewportSize({ width, height: 932 })
    await expect.poll(() => page.evaluate(() => {
      const container = document.getElementById('mobilePortraitActions')
      const bounds = container.getBoundingClientRect()
      const buttons = [...container.querySelectorAll('button')].filter(el => window.getComputedStyle(el).display !== 'none')
      const boxes = buttons.map(el => ({ id: el.id, ...el.getBoundingClientRect().toJSON() })).sort((a,b) => a.left - b.left)
      return { overflow: boxes.some(b => b.left < bounds.left - 1 || b.right > bounds.right + 1), overlap: boxes.some((b,i) => i > 0 && b.left < boxes[i - 1].right - 1), pause: boxes.some(b => b.id === 'pauseBtn'), count: boxes.length }
    })).toMatchObject({ overflow: false, overlap: false, pause: true })
    await expect(pause).toBeInViewport()
    await page.screenshot({ path: info.outputPath(`portrait-actions-${width}.png`), animations: 'disabled' })
  }
  const icon = pause.locator('.play-pause-icon')
  const before = await icon.getAttribute('data-playback-icon')
  await pause.tap()
  await expect(icon).toHaveAttribute('data-playback-icon', before === 'pause' ? 'play' : 'pause')
  expect(await icon.evaluate(el => ({ size: window.getComputedStyle(el).fontSize, shape: window.getComputedStyle(el, '::before').background, color: window.getComputedStyle(el).color }))).toMatchObject({ size: '0px', color: 'rgb(255, 255, 255)' })
  await page.waitForTimeout(350)
  await pause.tap()
  await expect(icon).toHaveAttribute('data-playback-icon', before)
})
