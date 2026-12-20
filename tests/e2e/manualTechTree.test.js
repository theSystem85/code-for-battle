import { expect, test } from '@playwright/test'

test('[E00323] renders the production prerequisites as one connected-node graph on desktop and phone', async({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('rts_tutorial_settings', JSON.stringify({ showTutorial: false, speechEnabled: false }))
    localStorage.setItem('rts_tutorial_progress', JSON.stringify({ completed: true }))
  })
  await page.goto('/?seed=41&size=64&players=2&oreFields=8')
  await page.locator('#loadingScreen').waitFor({ state: 'hidden', timeout: 90000 })

  const buttons = await page.locator('.production-button[data-unit-type], .production-button[data-building-type]').evaluateAll(elements =>
    elements.map(button => ({
      id: button.dataset.unitType || button.dataset.buildingType,
      kind: button.dataset.unitType ? 'unit' : 'building',
      artwork: '/' + button.querySelector('img').dataset.src
    })))
  expect(buttons.length).toBeGreaterThan(40)

  await page.locator('#userDocsBtn').click()
  const manual = page.frameLocator('#userDocsFrame')
  await manual.getByRole('link', { name: 'Tech Tree', exact: true }).click()
  const tree = manual.locator('#tech-tree')
  await expect(tree.getByRole('heading', { name: '4. Tech Tree' })).toBeVisible()
  const entities = tree.locator('[data-tech-unit], [data-tech-building]')
  await expect(entities).toHaveCount(buttons.length)
  expect(await entities.evaluateAll(elements =>
    elements.map(node => ({
      id: node.dataset.techUnit || node.dataset.techBuilding,
      kind: node.dataset.techUnit ? 'unit' : 'building',
      artwork: node.querySelector('img').getAttribute('src')
    })).sort((a, b) => a.id.localeCompare(b.id)))).toEqual(buttons.sort((a, b) => a.id.localeCompare(b.id)))

  const generated = JSON.parse(await manual.locator('#tech-graph-data').textContent())
  const ids = new Set(generated.nodes.map(n => n.id))
  expect(ids.size).toBe(generated.nodes.length)
  expect(generated.edges.every(e => ids.has(e.from) && ids.has(e.to))).toBe(true)
  expect(generated.edges.some(e => e.kind === 'alternative')).toBe(true)
  expect(generated.edges.some(e => e.kind === 'feedback' && e.to === 'constructionYard')).toBe(true)
  const reached = new Set(['constructionYard'])
  for (let i = 0; i < generated.nodes.length; i++) {
    for (const edge of generated.edges) if (reached.has(edge.from)) reached.add(edge.to)
  }
  for (const id of ['commandCenter', 'droneFactory', 'aiCenter', 'rocketLaunchBase', 'spaceshipFactory']) {
    await expect(tree.locator('[data-tech-building="' + id + '"]')).toHaveCount(1)
    expect(reached.has(id), id).toBe(true)
  }

  const canvas = tree.locator('.tech-graph__canvas')
  const viewport = tree.locator('.tech-graph__viewport')
  const paths = tree.locator('.tech-graph__edges path[data-edge-from][data-edge-to]')
  const root = tree.locator('[data-node-id="constructionYard"]')
  const refinery = tree.locator('[data-node-id="oreRefinery"]')
  const checkGeometry = async orientation => {
    await expect(canvas).toHaveAttribute('data-orientation', orientation)
    await expect.poll(async() => paths.count()).toBeGreaterThan(20)
    const path = paths.first()
    await expect.poll(() => path.evaluate(el => el.getTotalLength())).toBeGreaterThan(0)
    const parent = await root.boundingBox()
    const child = await refinery.boundingBox()
    expect(parent).not.toBeNull()
    expect(child).not.toBeNull()
    if (orientation === 'vertical') expect(child.y).toBeGreaterThan(parent.y)
    else expect(child.x).toBeGreaterThan(parent.x)
  }
  await checkGeometry('horizontal')
  await root.focus()
  await expect(root).toHaveAttribute('aria-pressed', 'true')
  await expect.poll(async() => canvas.locator('.tech-graph__edge.is-active').count()).toBeGreaterThan(0)
  await page.setViewportSize({ width: 390, height: 844 })
  await checkGeometry('vertical')
  const sizes = await viewport.evaluate(el => ({
    layout: document.documentElement.scrollWidth,
    viewport: document.documentElement.clientWidth,
    graphViewport: el.getBoundingClientRect().width,
    graphScrollWidth: el.scrollWidth
  }))
  expect(sizes.layout).toBeLessThanOrEqual(sizes.viewport)
  expect(sizes.graphViewport).toBeLessThanOrEqual(sizes.viewport)
  expect(sizes.graphScrollWidth).toBeGreaterThan(sizes.graphViewport)
  const drone = tree.locator('[data-tech-building="droneFactory"]')
  await drone.scrollIntoViewIfNeeded()
  await expect(drone).toBeInViewport()
  await expect.poll(() => drone.locator('img').evaluate(image => image.complete && image.naturalWidth > 0)).toBe(true)
})
