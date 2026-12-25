import { expect, test } from '@playwright/test'

test('[E09924] perk artwork has no decorative border in both trees on desktop and mobile', async({ page }) => {
  await page.route('**/__perk-badge-fixture', route => route.fulfill({ contentType: 'text/html', body: '<html><head><link rel="stylesheet" href="/styles/perks.css"></head><body></body></html>' }))
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 844 })
    await page.goto('/__perk-badge-fixture')
    for (const [tree, id] of [['command', 'cc.base.start'], ['research', 'tc.foundation']]) {
      await page.evaluate(async({ tree }) => {
        const { gameState } = await import('/src/gameState.js')
        const { grantPerkStars, resetPerkState } = await import('/src/perks/perkState.js')
        const { openPerkTree } = await import('/src/ui/perks/perkTree.js')
        gameState.humanPlayer = 'player1'; gameState.gamePaused = true
        gameState.buildings = [{ type: 'commandCenter', owner: 'player1', health: 100 }, { type: 'technologyResearchCenter', owner: 'player1', health: 100 }]
        resetPerkState(); grantPerkStars({ owner: 'player1' }, 10)
        openPerkTree(tree)
      }, { tree })
      const badge = page.locator(`[data-perk-id="${id}"] .perk-node__badge`)
      await expect(badge).toHaveCSS('border-top-width', '0px')
      await expect(badge).toHaveCSS('animation-name', 'none')
      await expect(badge.locator('img')).toHaveAttribute('src', `/images/perks/${id}.webp`)
      await expect.poll(() => badge.locator('img').evaluate(img => img.complete && img.naturalWidth > 0)).toBe(true)
      await expect(badge.locator('.perk-node__progress')).toHaveCount(1)
      await page.getByRole('button', { name: 'Close perk tree' }).click()
    }
  }
})
