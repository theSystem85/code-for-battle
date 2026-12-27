import { expect, test } from '@playwright/test'

test.beforeEach(async({ page }) => {
  await page.route('**/ordinary-empty', (route) =>
    route.fulfill({ contentType: 'text/html', body: '<!doctype html><title>Supply fixture</title>' })
  )
  await page.goto('/ordinary-empty')
})
test('[E99551] single supply ship crosses free water after a manual order', async({ page }) => {
  const result = await page.evaluate(async() =>
    (await import('/tests/fixtures/ordinarySupplyRoute.js')).travel()
  )
  expect(result).toMatchObject({ x: 32, y: 20, dodges: 0 })
  const redirected = await page.evaluate(async() =>
    (await import('/tests/fixtures/ordinarySupplyRoute.js')).travel(6, 24, true)
  )
  expect(redirected).toMatchObject({ x: 6, y: 24, dodges: 0 })
})
test('[E99552] local shipyard delivers separately and holds a paid blocked order', async({ page }) => {
  const result = await page.evaluate(async() =>
    (await import('/tests/fixtures/ordinarySupplyQueue.js')).delivery()
  )
  expect(result).toEqual({ spaced: true, held: true, released: true, rally: { x: 14, y: 25 } })
})
