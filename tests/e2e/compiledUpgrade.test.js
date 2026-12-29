import { test, expect } from '@playwright/test'
import { createServer } from 'node:http'
import { createReadStream, existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import mime from 'mime-types'

const { CFB_BUILD_A, CFB_BUILD_B, CFB_BUILD_C, CFB_BUILD_D } = process.env
test.skip(!CFB_BUILD_A || !CFB_BUILD_B, 'Requires two compiled live-update builds')

test.beforeEach(async({ context }) => {
  await context.route(/^https?:\/\/(?!127\.0\.0\.1:)/, route => route.abort())
})

async function withDeploy(page, mode, run) {
  let rejectSnapshot = true
  let manifestReads = 0
  let root = CFB_BUILD_A
  const server = createServer((req, res) => {
    const path = new URL(req.url, 'http://localhost').pathname
    const file = resolve(root, '.' + (path === '/' ? '/index.html' : path))
    if (!file.startsWith(resolve(root) + '/') || !existsSync(file)) return res.writeHead(404).end()
    res.setHeader('content-type', mime.lookup(file) || 'application/octet-stream')
    res.setHeader('cache-control', 'no-store')
    if (path === '/build-info.json' && root !== CFB_BUILD_A) {
      const build = JSON.parse(readFileSync(file))
      build.update = { kind: ['slow', 'restart', 'paused', 'demo'].includes(mode) ? 'breaking' : 'safe' }
      if (mode === 'schema') build.stateSchemaVersion++
      if (mode === 'race' && ++manifestReads > 1) build.commit = 'cccccccc'
      return res.end(JSON.stringify(build))
    }
    if (mode === 'restart' && path === '/game-update-manifest.json' && rejectSnapshot) {
      rejectSnapshot = false
      const snapshot = JSON.parse(readFileSync(file))
      snapshot.assets.find(asset => asset.url === '/index.html').sha256 = '0'.repeat(64)
      return res.end(JSON.stringify(snapshot))
    }
    if (root === CFB_BUILD_B && path.startsWith('/assets/live-update-notice-')) {
      if (mode === 'interrupted') return res.destroy()
      if (mode === 'corrupt') return res.end('window.unverifiedExecuted = true')
    }
    const send = () => createReadStream(file).on('error', () => res.destroy()).pipe(res)
    if (root === CFB_BUILD_B && path.startsWith('/assets/live-update-notice-')) setTimeout(send, 900)
    else if (mode === 'slow' && root === CFB_BUILD_B && path === '/index.html') setTimeout(send, 9000)
    else send()
  })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  try {
    await page.addInitScript(() => localStorage.setItem('cfb-story-intro-v1', 'seen'))
    const tutorial = mode === 'mobile' ? '1' : '0'
    await page.goto(`http://127.0.0.1:${server.address().port}/?seed=23&size=64&players=1&tutorial=${tutorial}`)
    await page.waitForFunction(() => window.gameState?.gameStarted && navigator.serviceWorker.controller)
    await expect(page.locator('#loadingScreen')).toHaveClass(/loading-screen--hidden/)
    if (mode !== 'slow' && mode !== 'demo') await page.locator('#settingsSeamlessUpdates').evaluate(input => {
      input.checked = true
      input.dispatchEvent(new Event('change'))
    })
    if (mode === 'live' || mode === 'twice') await page.evaluate(() => {
      window.originalGame = window.gameState
      window.originalCanvas = document.querySelector('#gameCanvas')
      window.originalCamera = window.gameState.scrollOffset
      window.originalLoop = window.gameInstance.gameLoop
      window.originalQueue = window.originalLoop.productionQueue
      window.originalSelection = window.selectedUnitsRef
      window.interruptions = 0
      new window.MutationObserver(() => {
        if (document.querySelector('#gameUpdateFrame, #loadingScreen:not(.loading-screen--hidden)') || window.gameState.gamePaused) window.interruptions++
      }).observe(document.body, { childList: true, subtree: true, attributes: true })
      window.liveStart = Date.now()
      window.initialTime = window.gameState.gameTime
    })
    root = mode === 'rollback' ? CFB_BUILD_D : CFB_BUILD_B
    const commit = JSON.parse(readFileSync(resolve(root, 'build-info.json'))).commit
    await page.evaluate(() => {
      window.gameState.money = 1234567
      document.dispatchEvent(new Event('visibilitychange'))
    })
    await run(commit, async() => {
      root = CFB_BUILD_C
      await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))
      return JSON.parse(readFileSync(resolve(root, 'build-info.json'))).commit
    })
  } finally {
    server.close()
    server.closeAllConnections()
  }
}

test('[E99951] @slow Reload now survives a slow worker install and resumes on the requested compiled build', async({ page }) => {
  await withDeploy(page, 'slow', async commit => {
    await page.getByRole('button', { name: 'Reload now' }).click({ timeout: 30000 })
    const start = Date.now()
    const result = page.locator('.live-update-bubble').filter({ hasText: /Updated to|Update failed/ })
    await expect(result).toBeVisible({ timeout: 60000 })
    await expect(result).toContainText(commit)
    await page.waitForFunction(() => window.gameState?.gameStarted && !window.gameState.gamePaused)
    expect(await page.evaluate(() => window.gameState.money)).toBeGreaterThanOrEqual(1234567)
    console.log('Click to restored game (ms)', Date.now() - start)
  })
})

test('[E99952] @slow compiled notice and CSS swap together with continuous play', async({ page }) => {
  await withDeploy(page, 'live', async commit => {
    await expect(page.locator('#liveUpdateProgress')).toBeVisible()
    await page.waitForFunction(() => window.gameState.gameTime > window.initialTime)
    await expect(page.locator('#liveUpdateBubble')).toContainText('activated live')
    await expect(page.locator('#appVersion')).toContainText(commit)
    console.log('Live staging through notice (ms)', await page.evaluate(() => Date.now() - window.liveStart))
    expect(await page.evaluate(() => window.interruptions)).toBe(0)
    expect(await page.evaluate(() => ({
      sameGame: window.gameState === window.originalGame, paused: window.gameState.gamePaused,
      css: window.getComputedStyle(document.documentElement).getPropertyValue('--upgrade-probe').trim()
    }))).toEqual({ sameGame: true, paused: false, css: 'ready' })
  })
})

test('[E99953] @slow deploy changes during imports leave old styles and game running', async({ page }) => {
  await withDeploy(page, 'race', async commit => {
    await expect(page.locator('#liveUpdateBubble')).toContainText('deploy changed')
    await expect(page.locator('#appVersion')).not.toContainText(commit)
    await expect(page.locator('link[data-live-update]')).toHaveCount(0)
    expect(await page.evaluate(() => window.gameState.gamePaused)).toBe(false)
  })
})

test('[E99954] @slow invalid staged shell stays playable and retry restores the compiled game', async({ page }) => {
  await withDeploy(page, 'restart', async commit => {
    await page.getByRole('button', { name: 'Reload now' }).click({ timeout: 30000 })
    await expect(page.locator('#liveUpdateBubble')).toContainText('did not match the build', { timeout: 45000 })
    expect(await page.evaluate(() => window.gameState.gamePaused)).toBe(false)
    await page.evaluate(() => {
      window.gameState.money = 2345678
      const poll = setInterval(() => {
        if (!window.gameState.gamePaused) return
        sessionStorage.setItem('test-paused', String(Date.now()))
        clearInterval(poll)
      }, 10)
    })
    await page.addInitScript(() => {
      const poll = setInterval(() => {
        if (!window.gameState?.gameStarted || window.gameState.gamePaused || document.getElementById('gameUpdateFrame')) return
        window.restoredAt = Date.now()
        clearInterval(poll)
      }, 10)
    })
    await page.getByRole('button', { name: 'Try again' }).click()
    await expect(page.locator('#liveUpdateBubble')).toContainText('Updated to', { timeout: 45000 })
    await expect(page).toHaveURL(new RegExp('cfb-update=' + commit))
    await page.waitForFunction(() => window.restoredAt && window.gameState?.gameStarted && !window.gameState.gamePaused && !document.getElementById('gameUpdateFrame'))
    const restored = await page.evaluate(() => ({
      money: window.gameState.money,
      downtime: window.restoredAt - Number(sessionStorage.getItem('test-paused'))
    }))
    expect(restored.money).toBeGreaterThanOrEqual(2345678)
    expect(restored.downtime).toBeLessThan(45000)
    console.log('Pause to restored gameplay (ms)', restored.downtime)
  })
})

test('[E99955] @slow a paused game remains paused after the verified snapshot handoff', async({ page }) => {
  await withDeploy(page, 'paused', async commit => {
    await page.evaluate(() => { window.gameState.gamePaused = true })
    await page.getByRole('button', { name: 'Reload now' }).click({ timeout: 30000 })
    await expect(page.locator('#liveUpdateBubble')).toContainText('Updated to', { timeout: 60000 })
    await expect(page.locator('#liveUpdateBubble')).toContainText(commit)
    expect(await page.evaluate(() => window.gameState.gamePaused)).toBe(true)
    expect(await page.evaluate(() => window.gameState.money)).toBeGreaterThanOrEqual(1234567)
  })
})

test('[E98971] @slow consecutive compiled updates retain the running game and canvas', async({ page }) => {
  test.skip(!CFB_BUILD_C, 'Requires a third compatible build')
  await withDeploy(page, 'twice', async(commit, advance) => {
    await expect(page.locator('#appVersion')).toContainText(commit, { timeout: 30000 })
    const time = await page.evaluate(() => window.gameState.gameTime)
    const next = await advance()
    await expect(page.locator('#appVersion')).toContainText(next, { timeout: 30000 })
    await expect(page.locator('#liveUpdateBubble')).toContainText('activated again')
    await expect(page.locator('link[data-live-update]')).toHaveCount(1)
    expect(await page.evaluate(() => ({
      same: window.originalGame === window.gameState && window.originalCanvas === document.querySelector('#gameCanvas') &&
        window.originalCamera === window.gameState.scrollOffset && window.originalLoop === window.gameInstance.gameLoop &&
        Boolean(window.originalQueue) && window.originalQueue === window.gameInstance.gameLoop.productionQueue &&
        Array.isArray(window.originalSelection) && window.originalSelection === window.selectedUnitsRef,
      interruptions: window.interruptions,
      css: window.getComputedStyle(document.documentElement).getPropertyValue('--upgrade-probe').trim()
    }))).toEqual({ same: true, interruptions: 0, css: 'again' })
    expect(await page.evaluate(() => window.gameState.gameTime)).toBeGreaterThan(time)
  })
})

test('[E98972] @slow interrupted module download discards inactive styles and keeps playing', async({ page }) => {
  await withDeploy(page, 'interrupted', async commit => {
    await expect(page.getByRole('button', { name: 'Reload now' })).toBeVisible({ timeout: 30000 })
    await expect(page.locator('#appVersion')).not.toContainText(commit)
    await expect(page.locator('link[data-live-update]')).toHaveCount(0)
    const time = await page.evaluate(() => window.gameState.gameTime)
    await page.waitForFunction(previous => window.gameState.gameTime > previous, time)
  })
})

test('[E98973] @slow corrupt compiled module never executes or publishes the new version', async({ page }) => {
  await withDeploy(page, 'corrupt', async commit => {
    await expect(page.locator('#liveUpdateBubble')).toContainText('Could not verify', { timeout: 30000 })
    await expect(page.locator('#appVersion')).not.toContainText(commit)
    expect(await page.evaluate(() => window.unverifiedExecuted)).toBeUndefined()
    await expect(page.locator('link[data-live-update]')).toHaveCount(0)
  })
})

test('[E98974] @slow synthetic peer joining during download defers activation until disconnect', async({ page }) => {
  await withDeploy(page, 'peer', async commit => {
    await expect(page.locator('#liveUpdateProgress')).toBeVisible({ timeout: 30000 })
    await page.evaluate(() => {
      window.previousSession = window.gameState.multiplayerSession
      window.gameState.multiplayerSession = { status: 'connected', isRemote: true }
    })
    await expect(page.locator('#liveUpdateBubble')).toContainText('network match')
    await expect(page.locator('#appVersion')).not.toContainText(commit)
    await page.evaluate(() => {
      window.gameState.multiplayerSession = window.previousSession
      document.dispatchEvent(new Event('visibilitychange'))
    })
    await expect(page.locator('#appVersion')).toContainText(commit, { timeout: 30000 })
  })
})

test('[E98975] @slow compiled activation rejection restores the old registry and stylesheet', async({ page }) => {
  test.skip(!CFB_BUILD_D, 'Requires a compiled module with a rejecting hotAccept')
  await withDeploy(page, 'rollback', async commit => {
    await expect(page.locator('#liveUpdateBubble')).toContainText('Rejected test activation', { timeout: 30000 })
    await expect(page.locator('#appVersion')).not.toContainText(commit)
    await expect(page.locator('link[data-live-update]')).toHaveCount(0)
    expect(await page.evaluate(() => window.gameState.gamePaused)).toBe(false)
    expect(await page.evaluate(() => window.gameState.money)).toBeGreaterThanOrEqual(1234567)
  })
})

test('[E98976] @slow a future schema requires consent and leaves the running session untouched', async({ page }) => {
  await withDeploy(page, 'schema', async commit => {
    await expect(page.getByRole('button', { name: 'Reload now' })).toBeVisible({ timeout: 30000 })
    await expect(page.locator('#appVersion')).not.toContainText(commit)
    await expect(page.locator('link[data-live-update]')).toHaveCount(0)
    expect(await page.evaluate(() => window.gameState.gamePaused)).toBe(false)
    expect(await page.evaluate(() => window.gameState.money)).toBeGreaterThanOrEqual(1234567)
  })
})

test.describe('Dev demo builds', () => {
  test.skip(process.env.CFB_DEMO_BUILDS !== '1', 'Requires the release delta in specs/dev-feature-demos.md')
  const id = 'FEAT-e06bf7a335034e639f0ea5b506b49efe'
  test('[E99967] @slow Reload now offers a guided service fixture, restores play and links explicit QA', async({ page }) => {
    const writes = []
    const record = readFileSync('TODO/records/6.jsonl', 'utf8').split('\n').find(line => line.includes('"id":"' + id + '"'))
    await page.context().route('https://api.github.com/repos/**/git/ref/heads/dev', route => route.fulfill({ json: { object: { sha: 'a'.repeat(40) } } }))
    await page.context().route('https://raw.githubusercontent.com/**/TODO/records/*.jsonl', route =>
      route.fulfill({ body: route.request().url().endsWith('/6.jsonl') ? record : '' }))
    await page.context().route('**/api/todo-state', route => {
      if (route.request().headers().authorization !== 'Bearer synthetic') return route.fulfill({ status: 401 })
      if (route.request().method() === 'GET') return route.fulfill({ json: { records: {}, canWrite: true } })
      const input = route.request().postDataJSON()
      writes.push(input)
      return route.fulfill({ json: { feedback: { version: 1, qa: { ...input, at: new Date().toISOString() } } } })
    })
    await withDeploy(page, 'demo', async commit => {
      const offer = page.getByRole('button', { name: 'Demo new features now!' })
      await expect(offer).toHaveCount(0)
      await page.getByRole('button', { name: 'Reload now' }).click({ timeout: 30000 })
      await offer.click({ timeout: 60000 })
      const panel = page.locator('#featureDemos')
      await expect(panel).toContainText(commit)
      await panel.getByText('Close', { exact: true }).click()
      await panel.getByText('Resume demos').click()
      const start = panel.getByText(/^Start E09227/)
      page.once('dialog', dialog => dialog.dismiss())
      await start.click()
      expect(await page.evaluate(() => window.gameState.money)).toBeGreaterThanOrEqual(1234567)
      page.once('dialog', dialog => dialog.accept())
      await start.click()
      const tutorial = page.locator('#tutorialOverlay')
      await expect(tutorial).toContainText('Select a Single Unit', { timeout: 25000 })
      const next = tutorial.getByRole('button', { name: 'Continue' })
      await expect(next).toBeDisabled()
      // The recovery and named-save controls remain inaccessible in the normal UI.
      await expect(page.locator('#sidebar')).toHaveJSProperty('inert', true)
      const point = await page.evaluate(() => {
        const state = window.gameState
        const unit = state.units.find(unit => unit.id === 'bars-damaged')
        const rect = document.querySelector('#gameCanvas').getBoundingClientRect()
        return [rect.left + unit.x + 16 - state.scrollOffset.x, rect.top + unit.y + 16 - state.scrollOffset.y]
      })
      await page.mouse.click(...point)
      await next.click({ timeout: 5000 })
      await expect(tutorial).toContainText('Deselect Units')
      await page.keyboard.press('Escape')
      await next.click({ timeout: 5000 })
      await expect(panel).toContainText('Game restored', { timeout: 20000 })
      expect(await page.evaluate(() => window.gameState.money)).toBeGreaterThanOrEqual(1234567)
      await panel.getByText('Review TODO · ' + id).click()
      const done = page.locator('[data-todo-id="' + id + '"]').getByRole('button', { name: 'Mark done' })
      await expect(done).toBeDisabled()
      await page.evaluate(async() => {
        await new Promise(resolve => {
          const request = window.indexedDB.open('code-for-battle-todo-credentials', 1)
          request.onsuccess = () => {
            const tx = request.result.transaction('credentials', 'readwrite')
            tx.objectStore('credentials').put('synthetic', 'access-token')
            tx.oncomplete = () => { request.result.close(); resolve() }
          }
        })
      })
      await page.getByRole('button', { name: 'Refresh', exact: true }).click()
      await expect(done).toBeEnabled()
      expect(writes).toEqual([])
      await done.click()
      await expect.poll(() => writes).toEqual([expect.objectContaining({ action: 'qa', status: 'PASSED', revision: 1, id })])
    })
  })

  test('[E99968] @slow automatic activation offers once and Skip survives reload', async({ page }) => {
    await withDeploy(page, 'live', async commit => {
      const offer = page.getByText('Demo new features now!', { exact: true })
      await expect(offer).toBeVisible({ timeout: 30000 })
      await expect(page.locator('#tutorialOverlay')).not.toBeVisible()
      await expect(page.locator('#appVersion')).toContainText(commit)
      await page.locator('#featureDemos').getByText('Skip').click()
      await page.reload()
      await page.waitForFunction(() => window.gameState?.gameStarted)
      await expect(offer).toHaveCount(0)
    })
  })

  test.describe('touch', () => {
    test.use({ hasTouch: true, viewport: { width: 390, height: 844 } })
    test('[E99969] @slow mobile demo refuses a connected session and restores a paused game on early exit', async({ page }) => {
      await page.addInitScript(() => {
        localStorage.setItem('rts_tutorial_settings', JSON.stringify({ showTutorial: false, speechEnabled: false }))
      })
      await withDeploy(page, 'mobile', async() => {
        await page.getByText('Demo new features now!', { exact: true }).tap({ timeout: 30000 })
        const start = page.locator('#featureDemos').getByText(/^Start E09227/)
        const before = await page.evaluate(() => {
          window.gameState.gamePaused = true
          window.previousSession = window.gameState.multiplayerSession
          window.gameState.multiplayerSession = { status: 'connected', isRemote: true }
          return localStorage.getItem('rts_tutorial_progress')
        })
        await start.tap()
        await expect(page.locator('#featureDemos')).toContainText('single-player')
        await page.evaluate(() => { window.gameState.multiplayerSession = window.previousSession })
        page.once('dialog', dialog => dialog.accept())
        await start.tap()
        await page.getByRole('button', { name: 'Exit demo' }).tap({ timeout: 20000 })
        await expect(page.locator('#featureDemos')).toContainText('Game restored', { timeout: 20000 })
        expect(await page.evaluate(() => window.gameState.gamePaused)).toBe(true)
        expect(await page.evaluate(() => window.gameState.money)).toBeGreaterThanOrEqual(1234567)
        expect(await page.evaluate(() => localStorage.getItem('rts_tutorial_progress'))).toBe(before)
      })
    })
  })
})
