import { expect, test } from '@playwright/test'
import { waitForLoadingScreenHidden } from './helpers/loadingScreen.js'

async function checkLayout({ browser, baseURL }, testInfo, viewport, mobile) {
  const context = await browser.newContext({ viewport, isMobile: mobile, hasTouch: mobile })
  try {
    const page = await context.newPage()
    await page.addInitScript(() => {
      localStorage.setItem('rts_tutorial_settings', JSON.stringify({ showTutorial: false, speechEnabled: false }))
      localStorage.setItem('rts_tutorial_progress', JSON.stringify({ completed: true, stepIndex: 0 }))
    })
    await page.goto(baseURL + '/?seed=11&size=64')
    await page.waitForFunction(() => window.gameInstance?.gameLoop)
    await waitForLoadingScreenHidden(page)
    await page.evaluate(async() => (await import('/src/ui/perks/perkTree.js')).openPerkTree('research'))
    await expect(page.getByRole('heading', { name: 'Research Perks' })).toBeVisible()
    await expect(page.locator('.research-perk-payloads .perk-node')).toHaveCount(4)
    await expect.poll(() => page.locator('.research-perk-payloads img').evaluateAll(imgs => imgs.every(img => img.complete && img.naturalWidth > 0))).toBe(true)
    const geometry = await page.locator('.perk-tree__canvas').evaluate(canvas => {
      const rect = canvas.getBoundingClientRect()
      const entries = [...canvas.querySelectorAll('.perk-node')].map(node => {
        const r = node.getBoundingClientRect()
        return { id: node.dataset.perkId, left: r.left - rect.left, right: r.right - rect.left, top: r.top - rect.top, bottom: r.bottom - rect.top }
      })
      const nodes = Object.fromEntries(entries.map(n => [n.id, n]))
      const children = entries.filter(n => n.id.startsWith('tc.orbit.'))
      const edges = [...canvas.querySelectorAll('.perk-tree__connectors path')]
      const hits = []
      for (const edge of edges) {
        for (let distance = 0; distance <= edge.getTotalLength(); distance += 2) {
          const pt = edge.getPointAtLength(distance)
          for (const n of entries) {
            if (pt.x > n.left + 1 && pt.x < n.right - 1 && pt.y > n.top + 1 && pt.y < n.bottom - 1) hits.push(n.id)
          }
        }
      }
      return {
        edges: edges.map(e => [e.dataset.parent, e.dataset.child]),
        hits, rows: [nodes['tc.foundation'].bottom < nodes['tc.autonomy'].top,
          nodes['tc.autonomy'].top === nodes['tc.orbit'].top,
          children.every(n => n.top > nodes['tc.orbit'].bottom && n.top === children[0].top)],
        badges: [...canvas.querySelectorAll('.research-perk-payloads img')].map(img => img.getAttribute('src'))
      }
    })
    expect(geometry.rows).toEqual([true, true, true])
    expect(geometry.edges).toEqual([
      ['tc.foundation', 'tc.autonomy'], ['tc.foundation', 'tc.orbit'],
      ...['solar', 'compute', 'observation', 'broadband'].map(id => ['tc.orbit', 'tc.orbit.' + id])
    ])
    expect(geometry.hits).toEqual([])
    expect(new Set(geometry.badges).size).toBe(4)
    expect(geometry.badges).toEqual(['solar_array', 'compute_station', 'earth_observation', 'broadband_relay'].map(name => '/images/sidebar/orbital_' + name + '_sidebar.webp'))
    await page.screenshot({ path: testInfo.outputPath('research-perk-layout.png') })
    if (mobile) {
      const canvas = page.locator('.perk-tree__canvas')
      const before = await canvas.evaluate(el => el.style.transform)
      await page.locator('.perk-tree__viewport').press('ArrowRight')
      expect(await canvas.evaluate(el => el.style.transform)).not.toBe(before)
    }
    await page.getByRole('button', { name: 'Close perk tree' }).click()
    await expect(page.locator('.perk-tree-overlay')).toHaveCount(0)
  } finally { await context.close() }
}

test('[E09991] research perk artwork and hierarchy remain distinct on desktop', async({ browser, baseURL }, testInfo) => {
  await checkLayout({ browser, baseURL }, testInfo, { width: 1440, height: 900 }, false)
})
test('[E09992] research perk artwork and hierarchy remain distinct on mobile', async({ browser, baseURL }, testInfo) => {
  await checkLayout({ browser, baseURL }, testInfo, { width: 390, height: 844 }, true)
})

test('[E09993] locked badges in both perk trees show muted artwork without a central glyph', async({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('rts_tutorial_settings', JSON.stringify({ showTutorial: false, speechEnabled: false }))
    localStorage.setItem('rts_tutorial_progress', JSON.stringify({ completed: true, stepIndex: 0 }))
  })
  await page.goto('/?seed=11&size=64')
  await page.waitForFunction(() => window.gameInstance?.gameLoop)
  await waitForLoadingScreenHidden(page)
  for (const tree of ['command', 'research']) {
    await page.evaluate(async(tree) => (await import('/src/ui/perks/perkTree.js')).openPerkTree(tree), tree)
    const locked = page.locator('.perk-node.is-locked, .perk-node.is-no-command-center')
    expect(await locked.count()).toBeGreaterThan(0)
    await expect(page.locator('.perk-node__lock')).toHaveCount(0)
    expect(await locked.evaluateAll(nodes => nodes.every(node => {
      const badge = node.querySelector('.perk-node__badge')
      const style = window.getComputedStyle(badge)
      return badge.querySelector('img') && !badge.textContent.includes('⌾') && style.filter.includes('grayscale') && Number(style.opacity) < 1
    }))).toBe(true)
    await page.getByRole('button', { name: 'Close perk tree' }).click()
  }
})
