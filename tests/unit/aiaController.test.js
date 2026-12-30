import { describe, it, expect, beforeEach, vi } from 'vitest'

import '../setup.js'
import { setOfflineSnapshot } from '../../src/pwa/offlineState.js'

const spies = vi.hoisted(() => ({
  renderAiaOverlay: vi.fn(),
  hideAiaOverlay: vi.fn(),
  dismissAiaEconomyDraft: vi.fn(),
  speakAiaCommentary: vi.fn(),
  resetAiaSpeechState: vi.fn()
}))

vi.mock('../../src/aia/aiaOverlay.js', () => ({
  renderAiaOverlay: spies.renderAiaOverlay,
  hideAiaOverlay: spies.hideAiaOverlay,
  dismissAiaEconomyDraft: spies.dismissAiaEconomyDraft,
  destroyAiaOverlay: vi.fn()
}))
vi.mock('../../src/aia/aiaSpeech.js', () => ({
  speakAiaCommentary: spies.speakAiaCommentary,
  resetAiaSpeechState: spies.resetAiaSpeechState,
  stopAiaSpeech: vi.fn()
}))
vi.mock('../../src/productionQueue.js', () => ({
  productionQueue: null
}))

const { updateAiaAssistant, requestAiaTurnNow, resetAiaControllerState, synchronizeAiaSessionView } = await import('../../src/aia/aiaController.js')
const { updateAiaSettings, resetAiaSettingsCache } = await import('../../src/aia/aiaSettings.js')
const { registerAiaGatewayTransport } = await import('../../src/aia/aiaAdapter.js')

function aiCenter(overrides = {}) {
  return {
    id: 'ai-center-1',
    type: 'aiCenter',
    owner: 'player1',
    x: 12,
    y: 12,
    width: 3,
    height: 3,
    health: 450,
    maxHealth: 450,
    constructionFinished: true,
    power: -130,
    ...overrides
  }
}

function localState(overrides = {}) {
  return {
    humanPlayer: 'player1',
    gameStarted: true,
    gamePaused: false,
    gameOver: false,
    localPlayerDefeated: false,
    mapEditMode: false,
    replayMode: false,
    isSpectator: false,
    simulationTime: 0,
    money: 9000,
    mapSeed: 'test-seed',
    buildings: [aiCenter()],
    units: [],
    factories: [],
    partyStates: [{
      partyId: 'player1',
      aiActive: false,
      owner: 'Human Player',
      localAutomationEnabled: false,
      llmControlled: false
    }],
    powerSupplyByOwner: { player1: 300 },
    playerTotalPowerProduction: 450,
    playerPowerConsumption: 200,
    ...overrides
  }
}

const fakeProductionQueue = { buildingItems: [], completedBuildings: [], currentBuilding: null }

function flushMicrotasks() {
  return new Promise(resolve => setTimeout(resolve, 0))
}

function lastView() {
  const calls = spies.renderAiaOverlay.mock.calls
  return calls.length ? calls[calls.length - 1][0] : null
}

describe('AIA controller gating and polling', () => {
  let gatewayCalls
  let resolveTurn
  let rejectTurn

  beforeEach(() => {
    // Importing the network module chain runs the PWA connectivity probe once,
    // which always fails in the headless environment; reset it to online.
    setOfflineSnapshot({ navigatorOnLine: true })
    resetAiaSettingsCache()
    resetAiaControllerState()
    spies.renderAiaOverlay.mockClear()
    spies.hideAiaOverlay.mockClear()
    spies.dismissAiaEconomyDraft.mockClear()
    spies.speakAiaCommentary.mockClear()
    gatewayCalls = []
    resolveTurn = null
    rejectTurn = null
    registerAiaGatewayTransport({
      id: 'fake-gateway',
      describe: () => ({ available: true, reason: null, provider: 'gateway', model: 'qwen2.5:7b', label: 'Qwen' }),
      request: (_turn, _options) => {
        gatewayCalls.push(_turn)
        return new Promise((resolve, reject) => {
          // Adapters resolve with raw model text; mirror that contract here.
          resolveTurn = text => resolve(JSON.stringify(text))
          rejectTurn = reject
        })
      }
    })
    updateAiaSettings({ enabled: true, modelKey: 'cfb-gateway:qwen', pollIntervalSeconds: 30, hidden: false, minimized: false })
  })

  it('[U11440] sends nothing while AIA is disabled (the default)', () => {
    updateAiaSettings({ enabled: false })
    updateAiaAssistant(localState(), 1000, { productionQueue: fakeProductionQueue })
    expect(gatewayCalls).toHaveLength(0)
    expect(spies.renderAiaOverlay).not.toHaveBeenCalled()
    expect(spies.hideAiaOverlay).toHaveBeenCalled()
  })

  it('[U11441] renders the locked state and never requests a model while locked', () => {
    const state = localState({ buildings: [] })
    updateAiaAssistant(state, 1000, { productionQueue: fakeProductionQueue })
    expect(gatewayCalls).toHaveLength(0)
    const view = lastView()
    expect(view.status).toBe('locked')
    expect(view.lockReason).toMatch(/AI Center/)
  })

  it('[U11442] requests one bounded turn once unlocked and renders local commentary', async() => {
    const state = localState()
    updateAiaAssistant(state, 1000, { productionQueue: fakeProductionQueue })
    expect(gatewayCalls).toHaveLength(1)
    // Only the sanitized aggregate context crosses the boundary.
    const sent = JSON.stringify(gatewayCalls[0])
    expect(sent).toContain('"money"')
    expect(sent).not.toContain('ai-center-1')
    expect(sent).not.toContain('"x"')

    expect(spies.renderAiaOverlay.mock.calls.some(call => call[0].busy === true)).toBe(true)

    resolveTurn({ topics: ['economy', 'next-step'], actions: ['queue-ore-refinery'], emphasis: 'neutral' })
    await flushMicrotasks()

    const view = lastView()
    expect(view.busy).toBe(false)
    expect(view.history).toHaveLength(1)
    expect(view.history[0].text).toMatch(/\$9,000/)
    expect(view.history[0].suggestions).toEqual([{ id: 'queue-ore-refinery', label: 'Queue an Ore Refinery' }])
    expect(spies.speakAiaCommentary).toHaveBeenCalledTimes(1)
    expect(spies.speakAiaCommentary.mock.calls[0][1].entryId).toBe(view.history[0].id)
  })

  it('[U11443] does not poll again before the bounded interval elapsed', async() => {
    const state = localState()
    updateAiaAssistant(state, 1000, { productionQueue: fakeProductionQueue })
    resolveTurn({ topics: ['economy'], actions: [], emphasis: 'neutral' })
    await flushMicrotasks()

    updateAiaAssistant(state, 1000 + 29000, { productionQueue: fakeProductionQueue })
    expect(gatewayCalls).toHaveLength(1)

    updateAiaAssistant(state, 1000 + 31000, { productionQueue: fakeProductionQueue })
    expect(gatewayCalls).toHaveLength(2)
  })

  it('[U11444] honours the requests-per-minute rate limit', async() => {
    updateAiaSettings({ maxRequestsPerMinute: 1 })
    const state = localState()
    expect(requestAiaTurnNow({ state, now: 1000, productionQueue: fakeProductionQueue })).toBe(true)
    resolveTurn({ topics: ['economy'], actions: [], emphasis: 'neutral' })
    await flushMicrotasks()

    // Second request within the same minute is rate limited.
    expect(requestAiaTurnNow({ state, now: 5000, productionQueue: fakeProductionQueue })).toBe(false)
    expect(gatewayCalls).toHaveLength(1)
  })

  it('[U11445] invalidates stale responses when AIA is disabled mid-flight', async() => {
    const state = localState()
    updateAiaAssistant(state, 1000, { productionQueue: fakeProductionQueue })
    expect(gatewayCalls).toHaveLength(1)

    updateAiaSettings({ enabled: false })
    updateAiaAssistant(state, 1200, { productionQueue: fakeProductionQueue })
    resolveTurn({ topics: ['economy'], actions: [], emphasis: 'neutral' })
    await flushMicrotasks()

    expect(spies.renderAiaOverlay.mock.calls.every(call => !call[0].history?.length)).toBe(true)
    expect(spies.speakAiaCommentary).not.toHaveBeenCalled()
  })

  it('[U11446] invalidates stale responses when the AI Center is destroyed mid-flight', async() => {
    const state = localState()
    updateAiaAssistant(state, 1000, { productionQueue: fakeProductionQueue })
    expect(gatewayCalls).toHaveLength(1)

    // Destruction relocks AIA on the next bounded evaluation.
    state.buildings[0].health = 0
    updateAiaAssistant(state, 2000, { productionQueue: fakeProductionQueue })
    expect(lastView().status).toBe('locked')

    resolveTurn({ topics: ['economy'], actions: [], emphasis: 'neutral' })
    await flushMicrotasks()
    expect(spies.speakAiaCommentary).not.toHaveBeenCalled()
  })

  it('[U99960] a paused frame cannot display or speak a pending stale turn even without simulation ticks', async() => {
    const state = localState()
    updateAiaAssistant(state, 1000, { productionQueue: fakeProductionQueue })
    state.gamePaused = true
    synchronizeAiaSessionView(state)
    expect(lastView().status).toBe('paused')
    resolveTurn({ topics: ['economy'], actions: [] })
    await flushMicrotasks()
    expect(lastView().history).toHaveLength(0)
    expect(spies.speakAiaCommentary).not.toHaveBeenCalled()
  })
  it('[U99961] closing the assistant panel stops model requests and discards a pending turn', async() => {
    const state = localState()
    updateAiaAssistant(state, 1000, { productionQueue: fakeProductionQueue })
    updateAiaSettings({ hidden: true })
    resolveTurn({ topics: ['economy'], actions: [] })
    await flushMicrotasks()
    updateAiaAssistant(state, 100000, { productionQueue: fakeProductionQueue })
    expect(gatewayCalls).toHaveLength(1)
    expect(lastView().history).toHaveLength(0)
    expect(spies.speakAiaCommentary).not.toHaveBeenCalled()
  })
  it('[U11447] never requests while paused, in replay, spectating or in multiplayer', () => {
    const sessions = {
      paused: localState({ gamePaused: true }),
      replay: localState({ replayMode: true }),
      spectator: localState({ isSpectator: true }),
      editor: localState({ mapEditMode: true }),
      multiplayer: localState({
        partyStates: [
          { partyId: 'player1', aiActive: false, owner: 'Human', localAutomationEnabled: false, llmControlled: false },
          { partyId: 'player2', aiActive: false, owner: 'Remote Human', lastConnectedAt: 5 }
        ]
      })
    }
    for (const [name, state] of Object.entries(sessions)) {
      resetAiaControllerState()
      updateAiaAssistant(state, 1000, { productionQueue: fakeProductionQueue })
      expect(gatewayCalls, name).toHaveLength(0)
    }
  })

  it('[U11448] falls back to local facts when the model fails', async() => {
    const state = localState()
    updateAiaAssistant(state, 1000, { productionQueue: fakeProductionQueue })
    rejectTurn(new Error('connection refused'))
    await flushMicrotasks()

    const view = lastView()
    expect(view.history).toHaveLength(1)
    expect(view.history[0].text).toMatch(/Model unavailable — local facts only/)
    expect(view.history[0].suggestions.length).toBeGreaterThan(0)
  })

  it('[U11449] relocks and hides the model work when the match ends', () => {
    const state = localState({ gameOver: true })
    updateAiaAssistant(state, 1000, { productionQueue: fakeProductionQueue })
    expect(gatewayCalls).toHaveLength(0)
    expect(spies.hideAiaOverlay).toHaveBeenCalled()
  })

  it('[U99986] cancels an open economy draft exactly when AIA loses availability, resets, hides or closes', () => {
    const state = localState()

    // Unlocking AIA must not cancel the player-driven draft dialog.
    updateAiaAssistant(state, 1000, { productionQueue: fakeProductionQueue })
    expect(lastView().status).toBe('ready')
    expect(spies.dismissAiaEconomyDraft).not.toHaveBeenCalled()

    // Pausing keeps the dialog alive; AIA only waits while paused.
    state.gamePaused = true
    synchronizeAiaSessionView(state)
    expect(lastView().status).toBe('paused')
    expect(spies.dismissAiaEconomyDraft).not.toHaveBeenCalled()
    state.gamePaused = false

    // Losing the AI Center re-locks AIA and cancels the draft dialog.
    state.buildings[0].health = 0
    updateAiaAssistant(state, 2000, { productionQueue: fakeProductionQueue })
    expect(lastView().status).toBe('locked')
    expect(spies.dismissAiaEconomyDraft).toHaveBeenCalledTimes(1)

    // A steady locked state does not repeat the cancel on later ticks.
    updateAiaAssistant(state, 3000, { productionQueue: fakeProductionQueue })
    expect(spies.dismissAiaEconomyDraft).toHaveBeenCalledTimes(1)

    // A fresh match resets AIA runtime state and cancels the dialog.
    state.gameInstanceId = 'match-2'
    updateAiaAssistant(state, 4000, { productionQueue: fakeProductionQueue })
    expect(spies.dismissAiaEconomyDraft).toHaveBeenCalledTimes(2)

    // Disabling AIA cancels it and hides the overlay.
    updateAiaSettings({ enabled: false })
    updateAiaAssistant(state, 5000, { productionQueue: fakeProductionQueue })
    expect(spies.dismissAiaEconomyDraft).toHaveBeenCalledTimes(3)
    expect(spies.hideAiaOverlay).toHaveBeenCalled()
  })
})
