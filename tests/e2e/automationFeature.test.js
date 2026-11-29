import { expect, test, devices } from '@playwright/test'
import { waitForLoadingScreenHidden } from './helpers/loadingScreen.js'

async function startGame(page) {
  await page.addInitScript(() => {
    localStorage.setItem('rts_tutorial_settings', JSON.stringify({ showTutorial: false, speechEnabled: false }))
    localStorage.setItem('rts_tutorial_progress', JSON.stringify({ completed: true, stepIndex: 0 }))
  })
  await page.goto('/?seed=41&size=64&players=2&oreFields=8')
  await page.waitForFunction(() => window.gameState?.gameStarted && window.gameInstance?.gameLoop)
  await waitForLoadingScreenHidden(page)
  await page.evaluate(async() => {
    const { setAutomationPerkMode } = await import('/src/perks/perkState.js')
    setAutomationPerkMode('allUnlocked')
  })
}

async function newAutomation(page, variant = 'unit') {
  await page.locator('#policiesBtn').click()
  await page.getByLabel('Add automation to', { exact: true }).selectOption(variant)
  return page.locator('.policy-editor')
}

test('[E00008] DAV and guided CFBL share changes, legal choices, history and persisted source', async({ page }) => {
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  await startGame(page)
  await page.locator('#policiesBtn').hover()
  expect(await page.locator('#actions').evaluate(element => Number(window.getComputedStyle(element).zIndex))).toBeGreaterThan(
    await page.locator('#energyBarContainer').evaluate(element => Number(window.getComputedStyle(element).zIndex)))
  expect(await page.locator('#actions').evaluate(element => Number(window.getComputedStyle(element).zIndex))).toBeGreaterThan(
    await page.locator('#moneyBarContainer').evaluate(element => Number(window.getComputedStyle(element).zIndex)))
  const editor = await newAutomation(page)
  const buttonsTab = editor.getByRole('button', { name: 'Default automation view', exact: true })
  const cfblTab = editor.getByRole('button', { name: 'Automation text view', exact: true })
  const buttonsBox = await buttonsTab.boundingBox()
  const cfblBox = await cfblTab.boundingBox()
  expect(buttonsBox.y).toBeCloseTo(cfblBox.y, 0)
  expect(cfblBox.x).toBeGreaterThanOrEqual(buttonsBox.x + buttonsBox.width)
  await expect(buttonsTab).toHaveAttribute('aria-pressed', 'true')
  await editor.getByLabel('Automation name', { exact: true }).fill('Integration patrol')
  await editor.getByRole('button', { name: '+ Add state', exact: true }).click()
  await editor.getByLabel('State 2 action', { exact: true }).selectOption('moveForward')
  await editor.getByRole('button', { name: '+ rule', exact: true }).first().click()
  await editor.getByRole('button', { name: 'Add ELSE', exact: true }).click()
  await editor.getByLabel('ELSE target state', { exact: true }).selectOption({ label: 'State 2' })
  await editor.getByRole('button', { name: 'Automation text view', exact: true }).click()
  await expect(cfblTab).toHaveAttribute('aria-pressed', 'true')
  await expect(buttonsTab).toHaveAttribute('aria-pressed', 'false')
  const source = editor.getByRole('textbox', { name: 'CFBL automation source', exact: true })
  const original = await source.inputValue()
  expect(original).toContain('moveForward(tiles=2)')
  expect(original).toMatch(/else goto 2;/)
  expect(original).toContain('state 1')
  expect(original).toContain('state 2')
  expect(await page.evaluate(() => window.gameState.gamePaused)).toBe(true)

  await source.evaluate(element => {
    const start = element.value.indexOf('moveForward')
    element.focus()
    element.setSelectionRange(start, start + 'moveForward'.length)
  })
  await editor.getByRole('button', { name: 'Choose next token', exact: true }).click()
  await editor.getByRole('searchbox', { name: 'Search legal CFBL options', exact: true }).fill('mvbk')
  await editor.getByRole('option').filter({ hasText: 'moveBackward' }).first().click()
  await expect(source).toHaveValue(original.replace('moveForward', 'moveBackward'))
  await editor.getByRole('button', { name: 'Default automation view', exact: true }).click()
  await expect(editor.getByLabel('State 2 action', { exact: true })).toHaveValue('moveBackward')
  await editor.getByRole('button', { name: 'Automation text view', exact: true }).click()
  await editor.getByRole('button', { name: 'Undo', exact: true }).click()
  await expect(source).toHaveValue(original)
  await editor.getByRole('button', { name: 'Redo', exact: true }).click()
  const accepted = await source.inputValue()
  await source.evaluate(element => {
    element.setSelectionRange(0, element.value.length)
    const clipboardData = new window.DataTransfer()
    clipboardData.setData('text/plain', 'control unit { do arbitraryJavaScript(); }')
    element.dispatchEvent(new window.ClipboardEvent('paste', { clipboardData, bubbles: true, cancelable: true }))
  })
  await expect(source).toHaveValue(accepted)
  await editor.getByRole('button', { name: 'Save automation', exact: true }).click()
  await expect(editor).toBeHidden()
  await page.locator('#policiesBtn').click()
  const card = page.locator('.policy-card').filter({ hasText: 'Integration patrol' })
  await card.getByRole('button', { name: 'Edit', exact: true }).click()
  await page.getByRole('button', { name: 'Automation text view', exact: true }).click()
  await expect(page.getByRole('textbox', { name: 'CFBL automation source', exact: true })).toHaveValue(accepted)
  expect(errors).toEqual([])
})

for (const [deviceName, fullScreen] of [['iPhone 13', true], ['iPad Pro 11', false]]) {
  test(`[E00009] ${deviceName} uses the correct Automation modal and preserves source on rotation`, async({ browser }) => {
    const context = await browser.newContext({ ...devices[deviceName], defaultBrowserType: undefined })
    const page = await context.newPage()
    try {
      await startGame(page)
      const editor = await newAutomation(page)
      const box = await editor.boundingBox()
      const viewport = page.viewportSize()
      if (fullScreen) {
        expect(box.width).toBeCloseTo(viewport.width, 0)
        expect(box.height).toBeCloseTo(viewport.height, 0)
      } else {
        expect(box.height).toBeLessThan(viewport.height)
        expect(await editor.evaluate(element => window.getComputedStyle(element).borderRadius)).not.toBe('0px')
      }
      await editor.getByRole('button', { name: 'Automation text view', exact: true }).click()
      const source = editor.getByRole('textbox', { name: 'CFBL automation source', exact: true })
      const code = await source.inputValue()
      await page.setViewportSize({ width: viewport.height, height: viewport.width })
      await expect(source).toHaveValue(code)
      await expect(editor.getByRole('button', { name: 'Save automation', exact: true })).toBeVisible()
      await editor.getByRole('button', { name: 'Cancel', exact: true }).click()
      await expect(editor).toBeHidden()
    } finally { await context.close() }
  })
}

for (const [variant, header, effect] of [
  ['unit', 'control unit', 'moveForward'],
  ['defence', 'control defence-building', 'holdFire'],
  ['unitBuild', 'build unit', 'buildUnits'],
  ['build', 'build building', 'buildBuilding']
]) {
  test(`[E00010] ${header} can be authored in Buttons and saved as synchronized CFBL`, async({ page }) => {
    const errors = []
    page.on('pageerror', error => errors.push(error.message))
    await startGame(page)
    const editor = await newAutomation(page, variant)
    await editor.getByLabel('Automation name', { exact: true }).fill(`Category ${variant}`)
    if (variant === 'unit' || variant === 'defence') await editor.getByLabel('Scope', { exact: true }).selectOption('global')
    await editor.getByLabel('State 1 action', { exact: true }).selectOption(effect)
    const completionMode = variant === 'unit' ? 'done' : variant === 'defence' ? null : 'produced'
    if (completionMode) await editor.getByLabel(`State 1 wait until ${completionMode}`, { exact: true }).check()
    await editor.getByRole('button', { name: 'Automation text view', exact: true }).click()
    const source = editor.getByRole('textbox', { name: 'CFBL automation source', exact: true })
    const accepted = await source.inputValue()
    expect(accepted).toContain(header)
    expect(accepted).toContain(`${effect}(`)
    if (completionMode) expect(accepted).toContain(`wait until ${completionMode};`)
    await editor.getByRole('button', { name: 'Default automation view', exact: true }).click()
    await expect(editor.getByLabel('State 1 action', { exact: true })).toHaveValue(effect)
    if (completionMode) await expect(editor.getByLabel(`State 1 wait until ${completionMode}`, { exact: true })).toBeChecked()
    await editor.getByRole('button', { name: 'Save automation', exact: true }).click()
    await expect(editor).toBeHidden()
    await page.locator('#policiesBtn').click()
    const card = page.locator('.policy-card').filter({ hasText: `Category ${variant}` })
    await expect(card.getByRole('switch')).toHaveAttribute('aria-checked', 'true')
    await card.getByRole('switch').click()
    await expect(card.getByRole('switch')).toHaveAttribute('aria-checked', 'false')
    await card.getByRole('button', { name: 'Edit', exact: true }).click()
    await page.getByRole('button', { name: 'Automation text view', exact: true }).click()
    await expect(page.getByRole('textbox', { name: 'CFBL automation source', exact: true })).toHaveValue(accepted)
    await page.getByRole('button', { name: 'Save automation', exact: true }).click()
    await page.locator('#policiesBtn').click()
    await expect(card.getByRole('switch')).toHaveAttribute('aria-checked', 'false')
    expect(errors).toEqual([])
  })
}

test('[E00291] Swipe to Code edits Buttons fields, spins values, and re-enters at ELSE', async({ page }) => {
  await startGame(page)
  const editor = await newAutomation(page, 'unitBuild')
  await editor.getByRole('button', { name: '+ rule', exact: true }).click()
  const launch = editor.getByRole('button', { name: 'Swipe to Code (experimental)' })
  const picker = editor.getByRole('group', { name: 'Swipe to Code', exact: true })

  await launch.click()
  await picker.getByRole('button', { name: 'Start at field…' }).click()
  await editor.getByLabel('State 1 action', { exact: true }).click()
  await picker.getByRole('button', { name: 'Build units', exact: true }).click()
  await expect(editor.getByLabel('State 1 action', { exact: true })).toHaveValue('buildUnits')
  await picker.getByRole('button', { name: 'Tank V1', exact: true }).click()
  await picker.getByRole('button', { name: '▲ Increase', exact: true }).click()
  await picker.getByRole('button', { name: '2', exact: true }).click()
  await expect(editor.getByLabel('State 1 units', { exact: true })).toHaveValue('2')
  await picker.getByRole('button', { name: 'Done', exact: true }).click()

  await launch.click()
  await picker.getByRole('button', { name: 'Start at field…' }).click()
  await editor.getByRole('button', { name: 'Add ELSE', exact: true }).click()
  await picker.getByRole('button', { name: 'Add ELSE', exact: true }).click()
  await picker.getByRole('button', { name: 'Create a new state', exact: true }).click()
  await expect(editor.getByLabel('State 2 name', { exact: true })).toHaveValue('State 2')
  await picker.getByRole('button', { name: 'Done', exact: true }).click()

  await editor.getByLabel('State 2 name', { exact: true }).fill('Reserve production')
  await editor.getByLabel('State 2 name', { exact: true }).press('Tab')
  await editor.getByRole('button', { name: 'Automation text view', exact: true }).click()
  const source = editor.getByLabel('CFBL automation source')
  const accepted = await source.inputValue()
  expect(accepted).toContain('state 2 "Reserve production" {')
  expect(accepted).toContain('else goto 2;')
  expect(accepted).toContain('quantity=2')
  await launch.click()
  const current = picker.locator('.swipe-picker__panel:not(.is-preview) [aria-current="true"]')
  await current.click()
  await current.click()
  await picker.getByRole('button', { name: /One-time/ }).click()
  await expect(source).toHaveValue(/run once;/)
  await picker.getByRole('button', { name: 'Cancel swipe', exact: true }).click()
  await expect(source).toHaveValue(accepted)
})

test('[E00292] Swipe to Code hands one mobile touch across alternating panels after dwelling', async({ browser }) => {
  const context = await browser.newContext({ ...devices['iPhone 13'], defaultBrowserType: undefined })
  const page = await context.newPage()
  try {
    await startGame(page)
    const editor = await newAutomation(page)
    await editor.getByRole('button', { name: 'Swipe to Code (experimental)' }).tap()
    const left = editor.locator('.swipe-picker__panel--left')
    const right = editor.locator('.swipe-picker__panel--right')
    const name = left.locator('[aria-current="true"]')
    const start = await name.boundingBox()
    const y = Math.round(start.y + start.height / 2)
    const x = Math.round(start.x + start.width / 2)
    const session = await context.newCDPSession(page)
    const touch = (type, points) => session.send('Input.dispatchTouchEvent', { type, touchPoints: points })
    await touch('touchStart', [{ x, y }])
    await expect(right).toHaveCount(0)
    await expect(right).toHaveClass(/is-preview/)
    const destination = await right.locator('[aria-current="true"]').boundingBox()
    await touch('touchMove', [{ x: Math.round(destination.x + destination.width / 2), y }])
    await expect(right).not.toHaveClass(/is-preview/)
    await expect(left).toHaveCount(0)
    await expect(left).toHaveClass(/is-preview/)
    await touch('touchMove', [{ x, y }])
    await expect(left).not.toHaveClass(/is-preview/)
    await expect(right).toHaveCount(0)
    await touch('touchEnd', [])
    await expect(editor.getByLabel('Automation type', { exact: true })).toHaveValue('build')
    await editor.getByRole('button', { name: 'Cancel swipe', exact: true }).tap()
    await expect(editor.getByLabel('Automation type', { exact: true })).toHaveValue('unit')
  } finally {
    await context.close()
  }
})

test('[E00293] secondary map gestures cancel active sell and repair modes', async({ browser }) => {
  const context = await browser.newContext({ ...devices['iPhone 13'], defaultBrowserType: undefined })
  const page = await context.newPage()
  try {
    await startGame(page)
    const canvas = page.locator('#gameCanvas')
    const bounds = await canvas.boundingBox()
    const x = Math.round(bounds.x + bounds.width * 0.65)
    const y = Math.round(bounds.y + bounds.height * 0.5)
    await page.evaluate(() => { window.gameState.sellMode = true })
    await page.mouse.click(x, y, { button: 'right' })
    await expect.poll(() => page.evaluate(() => window.gameState.sellMode)).toBe(false)

    await page.evaluate(() => { window.gameState.repairMode = true })
    const session = await context.newCDPSession(page)
    const timestamp = Date.now() / 1000
    await session.send('Input.dispatchTouchEvent', { type: 'touchStart', timestamp, touchPoints: [{ x, y, id: 1 }, { x: x + 25, y, id: 2 }] })
    await session.send('Input.dispatchTouchEvent', { type: 'touchEnd', timestamp: timestamp + 0.08, touchPoints: [] })
    await expect.poll(() => page.evaluate(() => window.gameState.repairMode)).toBe(false)
    await expect(page.locator('.notification')).toHaveText('Action mode canceled')
  } finally {
    await context.close()
  }
})
