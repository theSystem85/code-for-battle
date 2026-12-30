import { expect, test } from '@playwright/test'
import { waitForLoadingScreenHidden } from './helpers/loadingScreen.js'

test('[E98422] sidebar toolbar icons use a consistent grid and optically balanced playback shapes', async({ page }, info) => {
  await page.addInitScript(() => {
    localStorage.setItem('rts_tutorial_settings', JSON.stringify({ showTutorial: false, speechEnabled: false }))
    localStorage.setItem('rts_tutorial_progress', JSON.stringify({ completed: true, stepIndex: 0 }))
    localStorage.setItem('cfb-story-intro-v1', 'seen')
  })
  await page.goto('/?seed=11&size=64&players=1&tutorial=0')
  await waitForLoadingScreenHidden(page)
  const skip = page.getByRole('button', { name: 'Skip tutorial', exact: true })
  if (await skip.isVisible()) await skip.click()
  const pause = page.locator('#pauseBtn')
  const icon = pause.locator('.play-pause-icon')
  for (const id of ['repairBtn', 'sellBtn', 'powerDisconnectBtn', 'zenModeBtn', 'pauseBtn', 'restartBtn', 'musicControl', 'musicNextButton', 'policiesBtn']) {
    const item = page.locator(`#${id} .button-icon`)
    await expect(item).toBeVisible()
    const box = await item.boundingBox()
    expect(box.width, id).toBeCloseTo(20, 0)
    expect(box.height, id).toBeCloseTo(20, 0)
  }
  for (const state of ['play', 'pause']) {
    if (await icon.getAttribute('data-playback-icon') !== state) await pause.click()
    await expect(icon).toHaveAttribute('data-playback-icon', state)
    const shape = await icon.evaluate(el => {
      const style = window.getComputedStyle(el, '::before')
      return { width: style.width, height: style.height, color: window.getComputedStyle(el).color }
    })
    expect(shape).toEqual({ width: '13px', height: '16px', color: 'rgb(255, 255, 255)' })
    await page.locator('#actions').screenshot({ path: info.outputPath(`sidebar-${state}.png`), animations: 'disabled' })
  }
})
