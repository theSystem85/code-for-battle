const ATTACHMENT = 'speed-parity-case-v1'

export function requestedSpeedParity(testInfo, contract) {
  const mode = process.env.CFB_SPEED_CASE_MODE
  if (!mode) return null
  if (!['normal', 'maximum'].includes(mode) || process.env.CFB_SPEED_CASE_CONTRACT !== contract ||
      !testInfo.title.includes(`[${contract}]`) || !testInfo.project.use.headless) {
    throw Error('Run the exact registered headless case via the speed audit')
  }
  return mode
}

// The scenario supplies a page-local reader returning { terminal, state }.
// Start and terminal are emitted from the simulation clock, and the first
// terminal tick freezes the audit run before a polling callback can overshoot.
export async function beginSpeedParity(page, mode) {
  if (!mode) return
  await page.evaluate(activeMode => {
    const gs = window.gameState
    const read = window.__cfbSpeedCaseRead
    if (!gs.gamePaused || typeof read !== 'function') throw Error('Audit needs a paused initialized case')
    const slider = document.getElementById('speedMultiplier')
    const maximum = Number(slider?.max)
    if (!(maximum > 1)) throw Error('Missing native speed slider maximum')
    const speed = activeMode === 'maximum' ? maximum : 1
    slider.value = String(speed)
    slider.dispatchEvent(new Event('input', { bubbles: true }))
    if (gs.speedMultiplier !== speed) throw Error('Native speed change not applied')
    const initial = read()
    if (initial.terminal) throw Error('Audit begins in terminal state')
    const start = performance.now()
    const simStart = gs.simulationTime
    let previous = simStart
    let accumulator = gs.simulationAccumulator
    let ticks = 0

    Object.defineProperty(gs, 'simulationAccumulator', {
      configurable: true, enumerable: true, get: () => accumulator,
      set(value) {
        accumulator = value
        if (gs.simulationTime === previous) return
        previous = gs.simulationTime
        ticks++
        const observed = read()
        if (!observed.terminal) return
        gs.gamePaused = true
        Object.defineProperty(gs, 'simulationAccumulator', { configurable: true, enumerable: true, writable: true, value: 0 })
        window.__cfbSpeedCaseEvidence = {
          mode: activeMode,
          speed,
          maximum,
          elapsedMs: performance.now() - start,
          completedTicks: ticks,
          initial: initial.state,
          terminal: observed.state
        }
      }
    })
  }, mode)
}

export async function attachSpeedParity(page, testInfo, contract, mode) {
  if (!mode) return
  const evidence = await page.evaluate(() => window.__cfbSpeedCaseEvidence || null)
  if (!evidence) throw Error('Case assertions are not terminal simulation evidence')
  await testInfo.attach(ATTACHMENT, {
    body: JSON.stringify({ schema: 1, contract, ...evidence }),
    contentType: 'application/json'
  })
}
