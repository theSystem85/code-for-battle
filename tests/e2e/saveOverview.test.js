import { expect, test } from '@playwright/test'
import { waitForLoadingScreenHidden } from './helpers/loadingScreen.js'

async function openSaveList(page) {
  await page.addInitScript(() => {
    localStorage.setItem('rts_tutorial_settings', JSON.stringify({ showTutorial: false, speechEnabled: false }))
    localStorage.setItem('rts_tutorial_progress', JSON.stringify({ completed: true, stepIndex: 0 }))
  })
  await page.goto('/?seed=15&size=100&players=2')
  await page.waitForFunction(() => window.gameState?.gameStarted && window.gameInstance?.gameLoop)
  await waitForLoadingScreenHidden(page)
  const expected = await page.evaluate(async() => {
    const { encodeCompactSave } = await import('/src/saveFormat.js')
    const { packFile } = await import('/src/saveEnvelope.js')
    const { setStoredItem, flushGameStorageWrites, getStoredItemSize } = await import('/src/storage/indexedDbStorage.js')
    const { updateSaveGamesList } = await import('/src/saveGame.js')
    const state = {
      gameState: { playerCount: 3, humanPlayer: 'player2', money: 15320, gameTime: 3661 },
      buildings: [{ owner: 'player1' }, { owner: 'player2' }, { owner: 'player2' }, { owner: 'player3' }],
      mapTileState: [[{ type: 'land' }]],
      overviewNotes: 'Synthetic repetitive save metadata. '.repeat(2000)
    }
    const raw = encodeCompactSave({ label: 'Compact overview', time: 10000, state })
    const legacy = JSON.stringify({ label: 'Legacy overview', time: 5000, state: JSON.stringify({ ...state, gameState: { playerCount: 2, humanPlayer: 'player1', money: 0, gameTime: 42 } }) })
    setStoredItem('rts_save_Compact overview', raw)
    setStoredItem('rts_save_Legacy overview', legacy)
    // Let the durable browser codec finish, then inspect the stored record
    // directly rather than treating decoded in-memory text as persisted bytes.
    await flushGameStorageWrites()
    updateSaveGamesList()
    const db = await new Promise((resolve, reject) => {
      const request = globalThis.indexedDB.open('code-for-battle-storage', 1)
      request.onsuccess = () => resolve(request.result)
      request.onerror = () => reject(request.error)
    })
    const record = await new Promise((resolve, reject) => {
      const request = db.transaction('keyValue', 'readonly').objectStore('keyValue').get('rts_save_Compact overview')
      request.onsuccess = () => resolve(request.result.value)
      request.onerror = () => reject(request.error)
    })
    db.close()
    const blob = new Blob([raw])
    return { raw: blob.size, stored: record.byteLength, reported: getStoredItemSize('rts_save_Compact overview'), packed: (await packFile(blob)).size }
  })
  const mobileMenu = page.locator('#mobileSidebarMenuBtn')
  if (await mobileMenu.isVisible()) {
    await mobileMenu.tap()
    await expect(page.locator('#mobileSidebarModal')).toHaveAttribute('aria-hidden', 'false')
    await page.waitForTimeout(350)
  }
  const toggle = page.locator('#saveLoadToggle')
  if (await toggle.getAttribute('aria-expanded') !== 'true') {
    await toggle.click()
    await page.waitForTimeout(350)
  }
  return expected
}

test('[E05228] save-list hover and focus show compact and legacy snapshot metrics and exact CFBZ size', async({ page }, testInfo) => {
  const size = await openSaveList(page)
  const compact = page.locator('.save-game-label-button', { hasText: 'Compact overview' })
  const panel = page.getByRole('tooltip').filter({ hasText: 'Compact overview' })
  await compact.hover()
  await expect(panel).toBeVisible()
  await expect(panel).toContainText('Players3')
  await expect(panel).toContainText('Your buildings2')
  await expect(panel).toContainText('Your money$15,320')
  await expect(panel).toContainText('Elapsed game time01:01:01')
  expect(size.stored).toBeLessThan(size.raw / 3)
  expect(size.stored).toBe(size.reported)
  const storedValue = panel.locator('dt', { hasText: 'Stored snapshot size' }).locator('xpath=following-sibling::dd[1]')
  const downloadValue = panel.locator('dt', { hasText: 'CFBZ download size' }).locator('xpath=following-sibling::dd[1]')
  await expect(storedValue).toContainText(`${size.stored.toLocaleString('en-US')} B`)
  await expect(downloadValue).toContainText(`${size.packed.toLocaleString('en-US')} B`)
  await page.screenshot({ path: testInfo.outputPath('save-overview.png') })
  await page.keyboard.press('Escape')
  await expect(panel).toBeHidden()
  const legacy = page.locator('.save-game-label-button', { hasText: 'Legacy overview' })
  await legacy.focus()
  await expect(page.locator('#save-overview-popover')).toContainText('Your money$0')
  await expect(page.locator('#save-overview-popover')).toContainText('Your buildings1')
  await expect(page.locator('#save-overview-popover')).toContainText('Elapsed game time00:00:42')
})

test('[E05229] touch can inspect a saved game independently from loading it', async({ browser }, testInfo) => {
  const page = await browser.newPage({ viewport: { width: 844, height: 390 }, isMobile: true, hasTouch: true })
  try {
    await openSaveList(page)
    const button = page.getByRole('button', { name: 'Save details: Compact overview' })
    await button.tap()
    const panel = page.locator('#save-overview-popover')
    await expect(panel).toBeVisible()
    await expect(panel).toContainText('Your buildings2')
    await page.screenshot({ path: testInfo.outputPath('save-overview-touch.png') })
    await page.waitForTimeout(350)
    await button.tap()
    await expect(panel).toBeHidden()
    await expect(page.locator('#saveGamesList')).toBeVisible()
  } finally {
    await page.close()
  }
})
