import { test, expect } from '@playwright/test'
import { waitForLoadingScreenHidden } from './helpers/loadingScreen.js'

test.use({ hasTouch: true })

test('[E00290] browses archived TODOs and current playtest plans without losing modal or game state', async({ page, context }) => {
  await page.setViewportSize({ width: 412, height: 820 })
  await context.grantPermissions(['clipboard-read', 'clipboard-write'])
  await page.addInitScript(() => {
    localStorage.setItem('tutorial-settings', JSON.stringify({ showTutorial: false, speechEnabled: false }))
  })
  let requests = 0
  page.on('request', request => {
    if (request.url().endsWith('/_dev/todos')) requests++
  })
  await page.goto('/?seed=28&size=32&players=2')
  await waitForLoadingScreenHidden(page)
  const previousFrame = await page.evaluate(() => window.gameState.frameCount)
  await page.locator('#releaseNotesBtn').evaluate(button => button.click())
  const modal = page.getByRole('dialog', { name: 'Release notes' })
  await expect(modal.getByRole('tab', { name: 'Index' })).toHaveAttribute('aria-selected', 'true')
  expect(requests).toBe(0)
  await modal.getByRole('tab', { name: 'TODO' }).tap()
  const panel = modal.getByRole('tabpanel', { name: 'TODO' })
  await expect(panel.getByText('$to-do-list Save this improvement to the backlog:', { exact: false })).toBeVisible()
  await expect(panel.getByText(/^Needs clarification \d+$/)).toBeVisible()
  await page.waitForFunction(previous => window.gameInstance.gameLoop.battlefieldCovered &&
    window.gameState.frameCount > previous && !window.gameState.gamePaused, previousFrame)
  await panel.getByRole('button', { name: 'Awaiting QA' }).tap()
  const todoId = 'FEAT-77361c9a334540aebba139bd2302efb5'
  const todoTitle = 'Repository TODO management and in-game manual QA'
  const row = panel.getByRole('article').filter({ has: page.getByText(todoTitle, { exact: true }) })
  const copy = row.getByRole('button', { name: `Copy implementation prompt for ${todoId}` })
  const preview = row.getByRole('tooltip', { includeHidden: true })
  const feedback = row.locator('.todo-panel__copy-feedback')
  await expect(copy).toBeEmpty()
  await expect(row.getByText(todoId, { exact: true })).toHaveCount(0)
  await expect(preview).toBeHidden()
  await copy.scrollIntoViewIfNeeded()
  const copyBounds = await copy.boundingBox()
  const summaryBounds = await row.locator('summary').boundingBox()
  expect(copyBounds.x + copyBounds.width).toBeLessThan(summaryBounds.x + 1)
  expect(copyBounds.y).toBeLessThan(summaryBounds.y + summaryBounds.height)
  await copy.hover()
  await expect(preview).toBeVisible()
  await expect(preview).toContainText(`Implement TODO ${todoId}`)
  await page.mouse.move(0, 0)
  await expect(preview).toBeHidden()

  const touch = await context.newCDPSession(page)
  await page.evaluate(() => navigator.clipboard.writeText('before hold'))
  await touch.send('Input.dispatchTouchEvent', {
    type: 'touchStart',
    touchPoints: [{ x: copyBounds.x + copyBounds.width / 2, y: copyBounds.y + copyBounds.height / 2 }]
  })
  await expect(preview).toBeVisible()
  await touch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
  await expect(preview).toBeHidden()
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe('before hold')
  await expect(feedback).toBeHidden()
  await touch.detach()

  await page.clock.install()
  await copy.tap()
  await expect(feedback).toHaveText('Implementation prompt copied')
  await expect(preview).toBeHidden()
  const prompt = await page.evaluate(() => navigator.clipboard.readText())
  expect(prompt).toContain(`Implement TODO ${todoId}`)
  expect(prompt).toContain(`node scripts/todo.mjs get ${todoId}`)
  expect(prompt).toContain('AGENTS.md')
  await expect(row.locator('details')).not.toHaveAttribute('open', '')
  await page.clock.fastForward(2000)
  await expect(feedback).toBeHidden()
  await page.evaluate(() => {
    Object.defineProperty(navigator.clipboard, 'writeText', {
      value: () => Promise.reject(new Error('Clipboard permission denied'))
    })
    document.execCommand = () => false
  })
  await copy.tap()
  await expect(feedback).toHaveText('Could not copy the implementation prompt')
  await panel.getByText(todoTitle, { exact: true }).tap()
  await expect(panel.getByText('Manual test plan · 3 min')).toBeVisible()
  await expect(panel.getByText('Local build · deployed availability unknown', { exact: false })).toBeVisible()

  await panel.getByRole('combobox', { name: 'View', exact: true }).selectOption('Completed')
  await expect(panel.locator('summary')).toHaveCount(35)
  await panel.getByRole('button', { name: 'Next' }).tap()
  await expect(panel.getByText(/^2 \/ /)).toBeVisible()
  await panel.getByLabel('Search TODOs').fill('B-010')
  await panel.getByText('Production building spawn progress bar', { exact: true }).tap()
  await expect(panel.getByText('Archived completion.', { exact: false })).toBeVisible()
  await modal.getByRole('button', { name: 'Close release notes' }).tap()

  await page.setViewportSize({ width: 820, height: 412 })
  await page.locator('#releaseNotesBtn').evaluate(button => button.click())
  await expect(panel.getByLabel('Search TODOs')).toHaveValue('B-010')
  await expect(panel.getByText('Archived completion.', { exact: false })).toBeVisible()
  const archivedRow = panel.getByRole('article').filter({ hasText: 'Production building spawn progress bar' })
  await archivedRow.getByRole('button', { name: /copy implementation prompt/i }).hover()
  const landscapePreview = archivedRow.getByRole('tooltip')
  await expect(landscapePreview).toBeInViewport({ ratio: 1 })
  expect(await landscapePreview.evaluate(tooltip => tooltip.scrollHeight)).toBeLessThanOrEqual(
    await landscapePreview.evaluate(tooltip => tooltip.clientHeight)
  )
  await page.route('**/_dev/todos', route => route.fulfill({ body: '<broken>' }))
  await panel.getByRole('button', { name: 'Refresh' }).tap()
  await expect(panel.locator('.todo-panel__status')).toContainText('Showing the last loaded data')
  await expect(panel.getByText('Archived completion.', { exact: false })).toBeVisible()
  await modal.getByRole('tab', { name: 'Index' }).tap()
  await modal.getByRole('tabpanel', { name: 'Index' }).getByRole('link').first().tap()
  await expect(modal.getByRole('tab', { name: 'Releases' })).toHaveAttribute('aria-selected', 'true')
  const reference = modal.getByRole('button', { name: 'FEAT-77361c9a334540aebba139bd2302efb5' })
  await reference.tap()
  await expect(panel.getByLabel('Search TODOs')).toHaveValue('FEAT-77361c9a334540aebba139bd2302efb5')
  await expect(panel.getByText('Manual test plan · 3 min')).toBeVisible()
  await modal.getByRole('button', { name: 'Close release notes' }).tap()
  expect(await page.evaluate(() => window.gameState.gameStarted && !window.gameInstance.gameLoop.battlefieldCovered)).toBe(true)
})

test('[E00305] persists TODO access and steps through requirements, approval and manual QA @slow', async({ page }) => {
  page.setDefaultTimeout(10000)
  await page.setViewportSize({ width: 412, height: 820 })
  await page.addInitScript(() => {
    localStorage.setItem('tutorial-settings', JSON.stringify({ showTutorial: false, speechEnabled: false }))
  })
  const results = {}
  let writes = 0
  await page.route('**/api/todo-state', async route => {
    const request = route.request()
    if (request.headers().authorization !== 'Bearer todo-test-token') {
      await route.fulfill({ status: 401, json: { error: 'A valid TODO access token is required.' } })
      return
    }
    if (request.method() === 'GET') {
      await route.fulfill({ json: { records: results, canWrite: true } })
      return
    }
    const input = request.postDataJSON()
    const previous = results[input.id]
    const feedback = { ...previous, version: (previous?.version ?? 0) + 1 }
    if (input.action === 'answer') {
      feedback.requirements = {
        spec: input.spec,
        answers: { ...previous?.requirements?.answers, [input.question]: input.value },
        approved: false
      }
    } else if (input.action === 'approve') {
      feedback.requirements.approved = true
    } else {
      feedback.qa = { revision: input.revision, status: input.status, notes: input.notes, at: '2026-12-05T00:00:00.000Z' }
    }
    results[input.id] = feedback
    writes++
    await route.fulfill({ json: { feedback } })
  })

  async function openTodos() {
    await page.locator('#releaseNotesModal[data-bound="true"]').waitFor({ state: 'attached', timeout: 60000 })
    await page.locator('#releaseNotesBtn').evaluate(button => button.click())
    const modal = page.getByRole('dialog', { name: 'Release notes' })
    await modal.getByRole('tab', { name: 'TODO' }).click()
    return modal.getByRole('tabpanel', { name: 'TODO' })
  }

  await page.goto('/?seed=28&size=32&players=2')
  await waitForLoadingScreenHidden(page)
  let panel = await openTodos()
  await expect(panel.getByRole('combobox', { name: 'View', exact: true })).toHaveValue('Not implemented')
  await expect(panel.getByRole('button', { name: 'Answer open questions' })).toBeDisabled()
  await panel.getByLabel('Search TODOs').fill('#2')
  await expect(panel.getByRole('article')).toHaveCount(1)
  await expect(panel.getByText('#2', { exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Close release notes' }).click()

  await page.locator('#helpBtn').evaluate(button => button.click())
  const settings = page.getByRole('dialog', { name: 'Settings' })
  const runtime = settings.getByRole('tab', { name: 'Runtime Config' })
  await runtime.click()
  await expect(runtime).toHaveAttribute('aria-selected', 'true')
  const tokenInput = settings.getByLabel('TODO access token', { exact: true })
  const saveToken = settings.getByRole('button', { name: 'Save token' })
  await expect(saveToken).toBeDisabled()
  await tokenInput.fill('todo-test-token')
  await expect(saveToken).toBeEnabled()
  await saveToken.click()
  await expect(settings.getByText('TODO editing enabled on this device.')).toBeVisible()
  await expect(tokenInput).toHaveValue('todo-test-token')
  await expect(tokenInput).toHaveAttribute('type', 'password')
  await expect(saveToken).toBeDisabled()
  await settings.getByRole('button', { name: 'Show TODO access token' }).click()
  await expect(tokenInput).toHaveAttribute('type', 'text')
  await settings.getByRole('button', { name: 'Hide TODO access token' }).click()
  await expect(tokenInput).toHaveAttribute('type', 'password')
  await tokenInput.fill('changed-token')
  await expect(saveToken).toBeEnabled()
  await tokenInput.fill('todo-test-token')
  await expect(saveToken).toBeDisabled()
  await settings.locator('.config-modal__close').click()

  panel = await openTodos()
  const questionLauncher = panel.getByRole('button', { name: 'Answer open questions' })
  await expect(questionLauncher).toBeEnabled()
  await questionLauncher.click()
  const questionDialog = page.getByRole('dialog', { name: /^#1 ·/ })
  await expect(questionDialog).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(questionDialog).toBeHidden()
  await expect(panel).toBeVisible()

  const attack = panel.getByRole('article').filter({ hasText: 'Add a sound for when party A attacks party B' })
  await attack.locator('summary').click()
  await attack.getByRole('button', { name: 'Review answers' }).click()
  const form = page.locator('.todo-panel__question-dialog')
  await form.getByLabel('What should count as the first attack?').selectOption('First hit that deals damage')
  await form.getByRole('button', { name: 'Save and continue' }).click()
  await form.getByLabel('Who should hear the alert?').selectOption('The human player if attacked')
  await form.getByRole('button', { name: 'Save and continue' }).click()
  await expect(form.getByRole('heading', { name: 'Review complete' })).toBeVisible()
  await form.getByRole('button', { name: 'Close', exact: true }).click()
  await expect(attack.getByText('Answer: First hit that deals damage')).toBeVisible()
  await attack.getByRole('button', { name: 'Mark ready for implementation' }).click()
  await expect(attack.getByRole('button', { name: 'Withdraw approval' })).toBeEnabled()

  await page.reload()
  await waitForLoadingScreenHidden(page)
  await page.locator('#helpBtn').evaluate(button => button.click())
  await settings.getByRole('tab', { name: 'Runtime Config' }).click()
  await expect(tokenInput).toHaveValue('todo-test-token')
  await expect(tokenInput).toHaveAttribute('type', 'password')
  await expect(saveToken).toBeDisabled()
  await settings.locator('.config-modal__close').click()
  panel = await openTodos()
  await panel.getByLabel('Search TODOs').fill('#2')
  await panel.locator('article summary').click()
  await expect(panel.getByText('Answer: The human player if attacked')).toBeVisible()
  await expect(panel.getByRole('button', { name: 'Withdraw approval' })).toBeEnabled()

  await panel.getByLabel('Search TODOs').fill('FEAT-77361c9a334540aebba139bd2302efb5')
  await panel.getByRole('button', { name: 'Awaiting QA' }).click()
  await panel.locator('article summary').click()
  await panel.getByLabel('Playtest notes or steps to reproduce').fill('Open this tab and rotate the phone.')
  await panel.getByRole('button', { name: 'Report bug' }).click()
  await expect(panel.getByText('No matching TODOs.')).toBeVisible()
  await panel.getByRole('combobox', { name: 'View', exact: true }).selectOption('Failed QA')
  await expect(panel.getByLabel('Playtest notes or steps to reproduce')).toHaveValue('Open this tab and rotate the phone.')
  await panel.getByRole('button', { name: 'Mark done' }).click()
  await expect(panel.getByText('No matching TODOs.')).toBeVisible()
  expect(writes).toBe(5)
})
