import { expect, test } from '@playwright/test'

test('[E09923] reload notice shows only nonempty change categories on a narrow viewport', async({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.route('**/__reload-notice-fixture', route => route.fulfill({ contentType: 'text/html', body: '<html><body></body></html>' }))
  await page.goto('/__reload-notice-fixture')
  await page.evaluate(async() => {
    const { createUpdateNoticeUi } = await import('/src/pwa/liveUpdate.js')
    const ui = createUpdateNoticeUi(document)
    ui.showBreaking({ version: '1.0.1', commit: 'bbbbbbb' }, {
      multiplayer: false, onReload: () => {},
      digest: { fromVersion: '1.0.0', toVersion: '1.0.1', features: [], improvements: [], bugfixes: ['Corrected notice'] }
    })
  })
  const bubble = page.locator('#liveUpdateBubble')
  await expect(bubble.locator('.release-digest p')).toHaveText('1 bug fix')
  await expect(bubble.locator('h4')).toHaveText(['Bugfixes'])
  await expect(bubble.locator('li')).toHaveText(['Corrected notice'])
  await expect(bubble).not.toContainText('None in this update.')
  await expect(bubble.getByRole('button', { name: /Reload/ })).toBeVisible()
  await expect(bubble.getByRole('button', { name: 'Later' })).toBeVisible()
})
