/**
 * Projectiles live on the game loop, not on gameState.
 * Mirror that array so specs can read either place after the loop exists.
 */
export async function mirrorLiveBullets(page) {
  await page.addInitScript(() => {
    const sync = () => {
      const bullets = window.gameInstance?.gameLoop?.bullets
      if (!bullets) return
      if (window.gameState && window.gameState.bullets !== bullets) {
        window.gameState.bullets = bullets
      }
      if (window.gameInstance && window.gameInstance.bullets !== bullets) {
        window.gameInstance.bullets = bullets
      }
    }
    sync()
    setInterval(sync, 20)
  })
}
