import { expect, test } from '@playwright/test'
import { prepareRegressionScenario } from './helpers/regressionScenario.js'

async function prepareInspection(page, { mobile = false } = {}) {
  await prepareRegressionScenario(page, 521, 64, 90000)
  const points = await page.evaluate(async({ mobile }) => {
    const { adjustPerkStars, applyPerkPurchase, exportPerkState } = await import('/src/perks/perkState.js')
    const { human, enemy, building } = window.__regression
    const state = window.gameState
    state.shadowOfWarEnabled = false
    const ai = state.partyStates.find(party => party.partyId === enemy)
    if (!ai?.aiActive || ai.owner !== 'AI') throw new Error('Expected the actual AI party metadata')
    state.perks.owners = {}
    const command = building('commandCenter', enemy, 20, 20)
    const research = building('technologyResearchCenter', enemy, mobile ? 20 : 26, mobile ? 26 : 20)
    adjustPerkStars(human, 3)
    adjustPerkStars(enemy, 15)
    if (!applyPerkPurchase(enemy, 'cc.base.start').ok) throw new Error('Fixture purchase failed')
    window.__inspectionLedgerSnapshot = exportPerkState()
    const point = b => {
      const rect = document.getElementById('gameCanvas').getBoundingClientRect()
      return { x: rect.left + (b.x + b.width / 2) * 32 - state.scrollOffset.x, y: rect.top + (b.y + b.height / 2) * 32 - state.scrollOffset.y }
    }
    return { command: point(command), research: point(research), enemy }
  }, { mobile })
  // The actual fixture's transient spawn toast must not obscure the captured dialog.
  await expect(page.locator('.notification')).toHaveCount(0, { timeout: 10000 })
  return points
}

async function radialPoint(page, label) {
  const item = page.getByRole('button', { name: label, exact: true })
  await expect(item).toBeVisible()
  await item.evaluate(async element => {
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))
    await Promise.all(element.getAnimations().map(animation => animation.finished))
  })
  const box = await item.boundingBox()
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 }
}

async function ledgerUnchanged(page) {
  return page.evaluate(async() => {
    const { exportPerkState } = await import('/src/perks/perkState.js')
    return JSON.stringify(exportPerkState()) === JSON.stringify(window.__inspectionLedgerSnapshot)
  })
}

test('[E13982] right-clicking AI centers opens the read-only existing perk trees only with Shadow of War off', async({ page }, info) => {
  test.setTimeout(120000)
  const points = await prepareInspection(page)
  const overlay = page.locator('.perk-tree-overlay')
  await page.mouse.click(points.command.x, points.command.y, { button: 'right' })
  let pos = await radialPoint(page, 'View AI Automation Perks')
  await page.mouse.click(pos.x, pos.y)
  await expect(overlay.getByRole('heading', { name: 'Automation Perks · AI' })).toBeVisible()
  await expect(overlay).toHaveAttribute('data-perk-inspection-owner', points.enemy)
  await expect(overlay.locator('[data-perk-id="cc.base.start"]')).toHaveClass(/is-owned/)
  await expect(overlay.locator('.perk-ledger')).toContainText('13 available')
  await expect(overlay.locator('.perk-tooltip__hold')).toHaveCount(0)
  await page.screenshot({ path: info.outputPath('ai-command-perks.png'), animations: 'disabled' })
  await overlay.getByRole('button', { name: 'Close perk tree' }).click()

  await page.mouse.click(points.research.x, points.research.y, { button: 'right' })
  pos = await radialPoint(page, 'View AI Research Perks')
  await page.mouse.click(pos.x, pos.y)
  await expect(overlay.getByRole('heading', { name: 'Research Perks · AI' })).toBeVisible()
  const foundation = overlay.locator('[data-perk-id="tc.foundation"]')
  await expect(foundation).toHaveClass(/is-available/)
  await expect(foundation).toHaveAttribute('aria-label', /read only/)
  const bounds = await foundation.locator('.perk-node__badge').boundingBox()
  await page.mouse.move(bounds.x + bounds.width / 2, bounds.y + bounds.height / 2)
  await page.mouse.down()
  await page.waitForTimeout(2200)
  await page.mouse.up()
  await expect(foundation).not.toHaveClass(/is-owned|is-holding/)
  await expect(overlay.locator('.perk-tooltip__hold')).toHaveCount(0)
  expect(await ledgerUnchanged(page)).toBe(true)
  await page.screenshot({ path: info.outputPath('ai-research-perks.png'), animations: 'disabled' })

  // Simulate the existing fog setting becoming effective while the overlay is open.
  await page.evaluate(() => { window.gameState.shadowOfWarEnabled = true })
  await expect(overlay).toHaveCount(0)
  await page.mouse.click(points.research.x, points.research.y, { button: 'right' })
  await expect(page.getByRole('button', { name: 'View AI Research Perks', exact: true })).toHaveCount(0)
  expect(await ledgerUnchanged(page)).toBe(true)
})

test.describe('Portrait touch AI inspection', () => {
  test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2, reducedMotion: 'reduce' })
  test('[E13983] touch-holding the AI research center opens its read-only tree and revokes access on ownership change', async({ page, context }, info) => {
    test.setTimeout(120000)
    const points = await prepareInspection(page, { mobile: true })
    const session = await context.newCDPSession(page)
    try {
      await session.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [points.research] })
      const pos = await radialPoint(page, 'View AI Research Perks')
      await session.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [pos] })
      await session.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
      const overlay = page.locator('.perk-tree-overlay')
      await expect(overlay.getByRole('heading', { name: 'Research Perks · AI' })).toBeVisible()
      await expect(overlay.locator('.perk-ledger')).toContainText('13 available')
      await expect(overlay.locator('.perk-tooltip__hold')).toHaveCount(0)
      await page.screenshot({ path: info.outputPath('ai-research-perks-mobile.png'), animations: 'disabled' })
      expect(await ledgerUnchanged(page)).toBe(true)
      await page.evaluate(enemy => {
        const party = window.gameState.partyStates.find(p => p.partyId === enemy)
        party.owner = 'Human'; party.aiActive = false
        document.dispatchEvent(new Event('partyOwnershipChanged'))
      }, points.enemy)
      await expect(overlay).toHaveCount(0)
      expect(await ledgerUnchanged(page)).toBe(true)
    } finally { await session.detach() }
  })
})
