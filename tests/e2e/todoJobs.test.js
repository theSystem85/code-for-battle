import { test, expect } from '@playwright/test'
import { waitForLoadingScreenHidden } from './helpers/loadingScreen.js'

test.use({ hasTouch: true })

// FEAT-3864dc2b77ce4d40af0c6ecce2860ff0 — the panel renders safe synthetic job
// metadata from an intercepted API. No hosted Redis, credentials or real
// feedback data is involved.
test('[E11100] shows shared live agent job reports in the TODO panel on mobile and desktop @slow', async({ page, baseURL }, testInfo) => {
  page.setDefaultTimeout(10000)
  await page.setViewportSize({ width: 390, height: 820 })
  await page.addInitScript(() => {
    localStorage.setItem('tutorial-settings', JSON.stringify({ showTutorial: false, speechEnabled: false }))
  })

  await page.route('**/*', route => {
    const url = new URL(route.request().url())
    return /^https?:$/.test(url.protocol) && url.origin !== new URL(baseURL).origin ? route.abort() : route.fallback()
  })
  await page.goto('/?seed=28&size=32&players=2')
  await waitForLoadingScreenHidden(page)

  // Read the real backlog once to anchor fresh/stale specs; only synthetic job
  // metadata is served through the intercepted API below.
  const backlog = (await page.evaluate(() => fetch('/_dev/todos').then(response => response.text())))
    .split('\n').filter(Boolean).map(line => JSON.parse(line))
  const unfinished = backlog
    .filter(record => !['IMPLEMENTED', 'CANCELLED'].includes(record.status))
    .sort((a, b) => (a.index ?? Infinity) - (b.index ?? Infinity))
  const [activeRecord, blockedRecord, plainRecord] = unfinished
  expect(activeRecord && blockedRecord && plainRecord).toBeTruthy()
  const jobs = {
    [activeRecord.id]: {
      version: 1,
      job: {
        state: 'ACTIVE', worktree: 'agent/demo-active-job', model: 'Demo Model One',
        commit: 'abc1234def5678', tests: 'All unit suites passed', remaining: 'Waiting for review assets.',
        openQuestions: 2, deploy: 'PENDING', spec: activeRecord.updatedAt, at: '2026-12-25T12:00:00.000Z'
      }
    },
    [blockedRecord.id]: {
      version: 1,
      job: { state: 'BLOCKED', spec: '2020-01-01T00:00:00.000Z', at: '2026-12-21T09:00:00.000Z' }
    }
  }
  await page.route('**/api/todo-state', async route => {
    const request = route.request()
    if (request.headers().authorization !== 'Bearer todo-job-token') {
      await route.fulfill({ status: 401, json: { error: 'A valid TODO access token is required.' } })
      return
    }
    if (request.method() === 'GET') {
      await route.fulfill({ json: { records: jobs, canWrite: true } })
      return
    }
    await route.fulfill({ status: 422, json: { error: 'Job writes are not part of this scenario.' } })
  })

  async function openTodos() {
    await page.locator('#releaseNotesModal[data-bound="true"]').waitFor({ state: 'attached', timeout: 60000 })
    await page.locator('#releaseNotesBtn').evaluate(button => button.click())
    const modal = page.getByRole('dialog', { name: 'Release notes' })
    await modal.getByRole('tab', { name: 'TODO' }).click()
    return modal.getByRole('tabpanel', { name: 'TODO' })
  }

  let panel = await openTodos()
  // Without a stored token the panel stays read-only and reports no job data.
  await expect(panel.getByText('To save answers, approvals, or QA, enter a TODO access token', { exact: false })).toBeVisible()
  await panel.getByLabel('Search TODOs').fill(activeRecord.id)
  await panel.getByRole('article').locator('summary').click()
  await expect(panel.getByText('No live agent job data.')).toBeVisible()

  // A wrong token is rejected by the existing authorization before anything is stored.
  await page.getByRole('button', { name: 'Close release notes' }).click()
  await page.locator('#helpBtn').evaluate(button => button.click())
  const settings = page.getByRole('dialog', { name: 'Settings' })
  await settings.getByRole('tab', { name: 'Runtime Config' }).click()
  const tokenInput = settings.getByLabel('TODO access token', { exact: true })
  const saveToken = settings.getByRole('button', { name: 'Save token' })
  await tokenInput.fill('wrong-token')
  await expect(saveToken).toBeEnabled()
  await saveToken.click()
  await expect(settings.getByText('A valid TODO access token is required.')).toBeVisible()
  await tokenInput.fill('todo-job-token')
  await saveToken.click()
  await expect(settings.getByText('TODO editing enabled on this device.')).toBeVisible()
  await settings.locator('.config-modal__close').click()

  // Mobile portrait: the active job report renders with its compact receipt.
  panel = await openTodos()
  const canonicalLabel = status => status.toLowerCase().replaceAll('_', ' ').replace(/^./, char => char.toUpperCase())
  await panel.getByLabel('Search TODOs').fill(activeRecord.id)
  const activeRow = panel.getByRole('article')
  await expect(activeRow).toHaveCount(1)
  // The entry is already expanded from the first section; the expanded set survives re-renders.
  await expect(activeRow.getByText('Live agent job')).toBeVisible()
  await expect(activeRow.getByText('Active', { exact: true })).toBeVisible()
  await expect(activeRow.getByText('Model: Demo Model One')).toBeVisible()
  await expect(activeRow.getByText('Worktree: agent/demo-active-job')).toBeVisible()
  await expect(activeRow.getByText('Tests: All unit suites passed')).toBeVisible()
  await expect(activeRow.getByText('Open questions: 2')).toBeVisible()
  await expect(activeRow.getByText('Dev deploy: Pending')).toBeVisible()
  await expect(activeRow.getByText('Remaining: Waiting for review assets.')).toBeVisible()
  await expect(activeRow.getByText('Agent report only; canonical status, approvals and QA are unaffected.')).toBeVisible()
  await expect(activeRow.locator('summary')).toContainText(canonicalLabel(activeRecord.status))

  await activeRow.locator('.todo-panel__job').scrollIntoViewIfNeeded()
  await page.screenshot({ path: testInfo.outputPath('todo-live-mobile-390.png'), animations: 'disabled' })

  // A stale partial report is clearly marked and invents no missing values.
  await panel.getByLabel('Search TODOs').fill(blockedRecord.id)
  const blockedRow = panel.getByRole('article')
  await expect(blockedRow).toHaveCount(1)
  await blockedRow.locator('summary').click()
  await expect(blockedRow.getByText('Blocked', { exact: true })).toBeVisible()
  await expect(blockedRow.getByText('Stale', { exact: true })).toBeVisible()
  await expect(blockedRow.getByText('Partial', { exact: true })).toBeVisible()
  await expect(blockedRow.getByText('The repository specification changed after this report.')).toBeVisible()

  // Records without a report stay identifiable as “no data”.
  await panel.getByLabel('Search TODOs').fill(plainRecord.id)
  await panel.getByRole('article').locator('summary').click()
  await expect(panel.getByText('No live agent job data.')).toBeVisible()

  // Desktop keeps the same information without reload or state loss.
  await page.setViewportSize({ width: 1280, height: 860 })
  await panel.getByLabel('Search TODOs').fill(activeRecord.id)
  const desktopRow = panel.getByRole('article')
  await expect(desktopRow).toHaveCount(1)
  await expect(desktopRow.getByText('Live agent job')).toBeVisible()
  await expect(desktopRow.getByText('Worktree: agent/demo-active-job')).toBeVisible()
  await expect(desktopRow.getByText('Dev deploy: Pending')).toBeVisible()

  await desktopRow.locator('.todo-panel__job').scrollIntoViewIfNeeded()
  await page.screenshot({ path: testInfo.outputPath('todo-live-desktop.png'), animations: 'disabled' })
  await page.getByRole('button', { name: 'Close release notes' }).click()
  expect(await page.evaluate(() => window.gameState.gameStarted && !window.gameInstance.gameLoop.battlefieldCovered)).toBe(true)
})
