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

test('[E00295] Swipe to Code edits Buttons fields, spins values, and re-enters at ELSE', async({ page }) => {
  await startGame(page)
  const editor = await newAutomation(page, 'unitBuild')
  await editor.getByRole('button', { name: '+ rule', exact: true }).click()
  const launch = editor.getByRole('button', { name: 'Swipe to Code (experimental)' })
  const picker = editor.getByRole('group', { name: 'Swipe to Code', exact: true })

  const blur = () => editor.evaluate(node => {
    const backdrop = window.getComputedStyle(node, '::after')
    return { filter: backdrop.backdropFilter, duration: backdrop.transitionDuration }
  })
  expect(await blur()).toEqual({ filter: 'none', duration: '1s' })
  await launch.click()
  await expect(picker.getByRole('region', { name: 'State 1 · action' })).toBeVisible()
  await expect.poll(blur).toEqual({ filter: 'blur(5px)', duration: '1s' })
  await expect(picker.locator('.swipe-picker__panel [title]')).toHaveCount(0)
  await picker.getByRole('button', { name: 'Back', exact: true }).click()
  await expect(picker.getByRole('region', { name: 'Template', exact: true })).toBeVisible()
  await expect(picker.getByRole('button', { name: 'Blank automation' })).toHaveAttribute('aria-current', 'true')
  await picker.getByRole('button', { name: 'Back', exact: true }).click()
  await expect(picker.getByRole('region', { name: 'Execution', exact: true })).toBeVisible()
  await expect(picker.getByRole('button', { name: /^Continuous/ })).toHaveAttribute('aria-current', 'true')
  await picker.getByRole('button', { name: 'Exit', exact: true }).click()
  await expect(picker).toHaveCount(0)
  await launch.click()
  await picker.getByRole('button', { name: 'Start at field…' }).click()
  await expect.poll(blur).toEqual({ filter: 'none', duration: '1s' })
  await editor.getByLabel('State 1 action', { exact: true }).click()
  await picker.getByRole('button', { name: 'Build units', exact: true }).click()
  await expect(editor.getByLabel('State 1 action', { exact: true })).toHaveValue('buildUnits')
  await picker.getByRole('button', { name: 'Tank V1', exact: true }).click()
  await picker.getByRole('button', { name: '▲ Increase', exact: true }).click()
  await picker.getByRole('button', { name: '2', exact: true }).click()
  await expect(editor.getByLabel('State 1 units', { exact: true })).toHaveValue('2')
  await picker.getByRole('button', { name: 'Done', exact: true }).click()

  await editor.getByLabel('Condition not', { exact: true }).focus()
  await launch.click()
  const expression = picker.getByRole('region', { name: 'State 1 · IF expression' })
  await expect(expression.getByRole('button', { name: 'if', exact: true })).toBeVisible()
  await expression.getByRole('button', { name: 'if not', exact: true }).click()
  await expect(editor.getByLabel('Condition not', { exact: true })).toBeChecked()
  await expect(picker.getByRole('region', { name: /Condition block type/ })).toBeVisible()
  await picker.getByRole('button', { name: 'Cancel swipe', exact: true }).click()
  await expect(editor.getByLabel('Condition not', { exact: true })).not.toBeChecked()

  await editor.getByLabel('State 1 unit', { exact: true }).selectOption('harvester')
  await editor.getByLabel('Condition block type', { exact: true }).selectOption('unitCount')
  await editor.getByLabel('Condition operator', { exact: true }).selectOption('<=')
  await editor.getByLabel('Condition value', { exact: true }).fill('4')
  await editor.getByLabel('Condition value', { exact: true }).press('Tab')
  await editor.getByLabel('Condition of type', { exact: true }).selectOption('harvester')

  await launch.click()
  await picker.getByRole('button', { name: 'Start at field…' }).click()
  await editor.getByRole('button', { name: 'Add ELSE', exact: true }).click()
  await picker.getByRole('button', { name: 'Add ELSE', exact: true }).click()
  await picker.getByRole('button', { name: 'Create a new state', exact: true }).click()
  await expect(editor.getByLabel('State 2 name', { exact: true })).toHaveValue('State 2')
  await picker.getByRole('button', { name: 'Done', exact: true }).click()

  await editor.getByLabel('State 2 action', { exact: true }).selectOption('buildUnits')
  await editor.getByLabel('State 2 wait until produced', { exact: true }).check()
  await editor.getByLabel('Target state', { exact: true }).selectOption({ label: 'State 2' })
  const summary = editor.getByRole('region', { name: 'Automation summary' })
  await expect(summary).toContainText('number of harvesters <= 4, then go to state 2 to build')
  await expect(summary).toContainText('wait for completion')
  await expect(summary).toContainText('Else,')
  await summary.getByRole('button', { name: '<=', exact: true }).click()
  await expect(picker.getByRole('region', { name: /Condition operator/ })).toBeVisible()
  await picker.getByRole('button', { name: 'Cancel swipe', exact: true }).click()
  await summary.getByRole('button', { name: '2', exact: true }).first().click()
  await expect(picker.getByRole('region', { name: 'State 1 · units' })).toBeVisible()
  await picker.getByRole('button', { name: 'Cancel swipe', exact: true }).click()

  await editor.getByRole('button', { name: '+ Add state', exact: true }).focus()
  await launch.click()
  const nextStep = picker.getByRole('region', { name: 'State 2 · Next step' })
  await nextStep.getByRole('button', { name: 'Add IF rule', exact: true }).click()
  await expect(picker.getByRole('region', { name: 'State 2 · IF expression' })).toBeVisible()
  await picker.getByRole('button', { name: 'Back', exact: true }).click()
  await nextStep.getByRole('button', { name: 'Add state', exact: true }).click()
  await expect(picker.getByRole('region', { name: 'State 3 · action' })).toBeVisible()
  await picker.getByRole('button', { name: 'Back', exact: true }).click()
  await nextStep.getByRole('button', { name: 'Finish', exact: true }).click()
  await expect(picker).toHaveCount(0)

  await editor.getByLabel('State 2 name', { exact: true }).fill('Reserve production')
  await editor.getByLabel('State 2 name', { exact: true }).press('Tab')
  await editor.getByRole('button', { name: 'Automation text view', exact: true }).click()
  const source = editor.getByLabel('CFBL automation source')
  const accepted = await source.inputValue()
  expect(accepted).toContain('state 2 "Reserve production" {')
  expect(accepted).toContain('else goto 2;')
  expect(accepted).toContain('quantity=2')
  await launch.click()
  await picker.getByRole('button', { name: 'Back', exact: true }).click()
  await picker.getByRole('button', { name: 'Back', exact: true }).click()
  await picker.getByRole('button', { name: /One-time/ }).click()
  await expect(source).toHaveValue(/run once;/)
  await picker.getByRole('button', { name: 'Cancel swipe', exact: true }).click()
  await expect(source).toHaveValue(accepted)
})

test('[E00296] Swipe to Code keeps the mobile stick below the lists and ignores a list swipe', async({ browser }) => {
  const context = await browser.newContext({ ...devices['iPhone 13'], defaultBrowserType: undefined })
  const page = await context.newPage()
  try {
    await startGame(page)
    const editor = await newAutomation(page)
    await editor.getByRole('button', { name: 'Swipe to Code (experimental)' }).tap()
    const left = editor.locator('.swipe-picker__panel--left')
    const right = editor.locator('.swipe-picker__panel--right')
    const stick = editor.getByRole('group', { name: /^Swipe finger stick/ })
    const finger = editor.locator('.swipe-picker__finger')
    const back = right.getByRole('button', { name: 'Back', exact: true })
    const stickBox = await stick.boundingBox()
    const rightBox = await right.boundingBox()
    const backBox = await back.boundingBox()
    const viewport = page.viewportSize()
    expect(rightBox.x + rightBox.width).toBeCloseTo(stickBox.x + stickBox.width, 0)
    expect(stickBox.y - rightBox.y - rightBox.height).toBeGreaterThanOrEqual(12)
    expect(rightBox.height).toBeLessThanOrEqual(viewport.height / 2)
    expect(rightBox.width).toBeLessThanOrEqual(viewport.width / 2)
    await expect(right).toHaveAttribute('aria-label', 'State 1 · action')
    await expect(finger).not.toHaveClass(/is-visible/)
    const current = panel => panel.locator('[aria-current="true"]')
    await expect(current(right)).toHaveText('Nothing (wait)')

    const session = await context.newCDPSession(page)
    const touch = (type, x, y) => session.send('Input.dispatchTouchEvent', {
      type, touchPoints: type === 'touchEnd' ? [] : [{ x: Math.round(x), y: Math.round(y) }]
    })
    const choice = await current(right).boundingBox()
    await touch('touchStart', choice.x + choice.width / 2, choice.y + choice.height / 2)
    await touch('touchMove', choice.x - 20, choice.y + choice.height / 2)
    await touch('touchEnd')
    await expect(left).toHaveCount(0)
    await expect(current(right)).toHaveText('Nothing (wait)')
    await expect(finger).not.toHaveClass(/is-visible/)
    expect(await back.boundingBox()).toEqual(backBox)
    await editor.getByRole('button', { name: 'Cancel swipe', exact: true }).tap()
    await expect(editor.getByLabel('State 1 action', { exact: true })).toHaveValue('')
  } finally {
    await context.close()
  }
})

test('[E00298] Swipe to Code stick moves a virtual finger to highlight and swipe', async({ browser }) => {
  const context = await browser.newContext({ ...devices['iPhone 13'], defaultBrowserType: undefined })
  const page = await context.newPage()
  try {
    await startGame(page)
    const editor = await newAutomation(page)
    await editor.getByRole('button', { name: 'Swipe to Code (experimental)' }).tap()
    const left = editor.locator('.swipe-picker__panel--left')
    const right = editor.locator('.swipe-picker__panel--right')
    const stick = editor.getByRole('group', { name: /^Swipe finger stick/ })
    const finger = editor.locator('.swipe-picker__finger')
    const stickBox = await stick.boundingBox()
    const session = await context.newCDPSession(page)
    const touch = (type, x, y) => session.send('Input.dispatchTouchEvent', {
      type, touchPoints: type === 'touchEnd' ? [] : [{ x: Math.round(x), y: Math.round(y) }]
    })
    const x = stickBox.x + stickBox.width / 2
    const y = stickBox.y + stickBox.height / 2
    const radius = stickBox.height / 2
    const fingerCenter = async() => {
      const box = await finger.boundingBox()
      return { x: box.x + box.width / 2, y: box.y + box.height / 2 }
    }
    const labelUnderFinger = () => finger.evaluate(node => {
      const rect = node.getBoundingClientRect()
      const bank = node.closest('.swipe-picker').querySelector('.swipe-picker__bank')
      const previous = bank.style.pointerEvents
      bank.style.pointerEvents = 'auto'
      const hit = document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2)
      bank.style.pointerEvents = previous
      return hit?.closest('[data-row]')?.textContent || ''
    })

    await touch('touchStart', x, y)
    await expect(finger).toHaveClass(/is-visible/)
    await expect(finger).toHaveClass(/is-pressed/)
    const look = await finger.evaluate(node => {
      const style = window.getComputedStyle(node)
      return { width: style.width, radius: style.borderRadius, border: style.borderTopWidth }
    })
    expect(look).toEqual({ width: '40px', radius: '50%', border: '2px' })
    const parked = await fingerCenter()
    await touch('touchMove', x, y + stickBox.height * 0.08)
    await page.waitForTimeout(250)
    const held = await fingerCenter()
    expect(Math.hypot(held.x - parked.x, held.y - parked.y)).toBeLessThan(2)

    await touch('touchMove', x, y + radius)
    const before = await labelUnderFinger()
    await expect.poll(async() => {
      const center = await fingerCenter()
      return center.y - parked.y > 28 && (await labelUnderFinger()) !== before
    }).toBe(true)
    await expect(right.locator('[aria-current="true"]')).toHaveText(await labelUnderFinger())

    const rows = await right.locator('.swipe-picker__rows').boundingBox()
    const targetY = rows.y + rows.height / 2
    const steerDeadline = Date.now() + 4000
    while (Date.now() < steerDeadline) {
      const center = await fingerCenter()
      const delta = center.y - targetY
      if (Math.abs(delta) < 6) break
      const offset = Math.max(-0.7, Math.min(0.7, -delta / 70))
      await touch('touchMove', x, y + offset * radius)
      await page.waitForTimeout(40)
    }
    await touch('touchMove', x, y)
    await expect(left).toHaveClass(/is-preview/, { timeout: 2000 })
    await expect(left.locator('[aria-current="true"]')).toHaveCount(0)
    await expect(right.locator('[aria-current="true"]')).toHaveCount(1)
    await touch('touchMove', x - radius, y)
    await expect.poll(async() => left.evaluate(node => node.classList.contains('is-preview'))).toBe(false)
    await expect(right).toHaveCount(0)
    await expect(left.locator('[aria-current="true"]')).toHaveCount(1)
    await touch('touchEnd')
    await expect(finger).not.toHaveClass(/is-pressed/)
    const picker = editor.getByRole('group', { name: 'Swipe to Code', exact: true })
    await editor.getByRole('button', { name: 'Cancel swipe', exact: true }).click()
    await expect(picker).toHaveCount(0)
    await expect(editor.getByLabel('State 1 action', { exact: true })).toHaveValue('')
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
