import { test, expect } from '@playwright/test'

test.describe('Multiplayer sidebar defeated state', () => {
  // TEST-a1a34adbe75c49c59f3acb63884db8b9
  test('[E00076] disables a defeated party’s invite and shows Defeated on the button', async({ page }) => {
    await page.goto('/?players=2&tutorial=0')

    await page.waitForSelector('#multiplayerPartyList', { state: 'visible' })

    const player2Status = page.locator('[data-testid="multiplayer-party-status-player2"]')
    const player2Invite = page.getByTestId('multiplayer-invite-player2')

    await expect(player2Invite).toHaveText('Invite')
    await expect(player2Invite).toBeEnabled()

    await page.evaluate(() => {
      window.gameState.defeatedPlayers = new Set(['player2'])
    })

    await expect(player2Invite).toHaveText('Defeated')
    await expect(player2Invite).toBeDisabled()
    await expect(player2Status).toBeEmpty()
  })
})
