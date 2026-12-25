import { expect, test } from '@playwright/test'

test('[E10022] actual isolated browser ordinary hull parking, route and rally receipt', async({ page }) => {
  await page.route(/\.(?:mp3|wav|ogg)(?:\?|$)/i,route => route.abort())
  await page.goto('/docs/changes/2026-12-25-ordinary-shipyard-delivery-preview.html')
  await page.waitForFunction(() => !!window.__ordinaryDeliveryReceipt)
  const receipt = await page.evaluate(() => window.__ordinaryDeliveryReceipt)
  expect(receipt.initialSpots).toHaveLength(3)
  expect(receipt.legal).toBe(true)
  for (const distance of receipt.repeatGaps) expect(distance).toBeGreaterThanOrEqual(receipt.minGap)
  expect(receipt.explicit).toEqual({ status: 'preserve-rally' })
  expect(receipt.preservedCommands).toBe(true)
  expect(receipt.unchangedBeforeApply).toBe(true)
  expect(receipt.route.at(-1)).toMatchObject(receipt.plannedSpot)
  expect(receipt.moved).toBe(true)
  expect(receipt.finalLegal).toBe(true)
  expect(receipt.blocked).toEqual({ status: 'blocked' })
})
