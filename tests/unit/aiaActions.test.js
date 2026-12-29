import { describe, it, expect, beforeEach, vi } from 'vitest'

import '../setup.js'
import { updateAiaSettings } from '../../src/aia/aiaSettings.js'
import { setOfflineSnapshot } from '../../src/pwa/offlineState.js'

const spies = vi.hoisted(() => ({
  focusCameraOnPoint: vi.fn(),
  openSettingsModal: vi.fn(),
  showNotification: vi.fn()
}))

vi.mock('../../src/ui/tutorialSystem/helpers.js', () => ({
  focusCameraOnPoint: spies.focusCameraOnPoint
}))
vi.mock('../../src/ui/settingsModal.js', () => ({
  openSettingsModal: spies.openSettingsModal
}))
vi.mock('../../src/ui/notifications.js', () => ({
  showNotification: spies.showNotification
}))

const { validateAiaAction, runAiaAction } = await import('../../src/aia/aiaActions.js')
const { TILE_SIZE } = await import('../../src/config.js')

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
    simulationTime: 1000,
    money: 10000,
    units: [],
    factories: [],
    mapGrid: [],
    partyStates: [{
      partyId: 'player1',
      aiActive: false,
      owner: 'Human Player',
      localAutomationEnabled: false,
      llmControlled: false
    }],
    powerSupplyByOwner: { player1: 300 },
    scrollOffset: { x: 0, y: 0 },
    ...overrides,
    buildings: [...(overrides.buildings || []), building('aiCenter')]
  }
}

function building(type, overrides = {}) {
  return {
    id: `${type}-${Math.random().toString(36).slice(2)}`,
    type,
    owner: 'player1',
    x: 20,
    y: 20,
    width: 3,
    height: 3,
    health: 100,
    maxHealth: 100,
    constructionFinished: true,
    ...overrides
  }
}

function serviceUnit(type, overrides = {}) {
  return {
    id: `${type}-${Math.random().toString(36).slice(2)}`,
    type,
    owner: 'player1',
    x: 30 * TILE_SIZE,
    y: 30 * TILE_SIZE,
    tileX: 30,
    tileY: 30,
    health: 100,
    maxHealth: 100,
    gas: 100,
    maxGas: 100,
    ...overrides
  }
}

function makeProductionButton(buildingType, { disabled = false } = {}) {
  const button = document.createElement('button')
  button.className = 'production-button'
  button.dataset.buildingType = buildingType
  if (disabled) button.classList.add('disabled')
  document.body.appendChild(button)
  return button
}

describe('AIA click-time actions', () => {
  beforeEach(() => {
    // Importing the network module chain runs the PWA connectivity probe once,
    // which always fails in the headless environment; reset it to online.
    setOfflineSnapshot({ navigatorOnLine: true })
    updateAiaSettings({ enabled: true })
    document.body.innerHTML = ''
    spies.focusCameraOnPoint.mockClear()
    spies.openSettingsModal.mockClear()
    spies.showNotification.mockClear()
  })

  it('[U11484] rejects unknown actions', () => {
    expect(validateAiaAction('launch-missiles')).toMatchObject({ ok: false })
    expect(runAiaAction('launch-missiles')).toMatchObject({ ok: false })
  })

  it('[U11485] queues a power plant only through the existing production button path', () => {
    const state = localState({ buildings: [building('constructionYard', { width: 4, height: 4 })] })
    const productionQueue = { buildingItems: [] }

    // No button in the DOM yet: the action must refuse.
    expect(validateAiaAction('queue-power-plant', { state, productionQueue })).toMatchObject({ ok: false })

    const button = makeProductionButton('powerPlant')
    button.addEventListener('production-button-activate', () => {
      productionQueue.buildingItems.push({ type: 'powerPlant' })
    })

    const validation = validateAiaAction('queue-power-plant', { state, productionQueue })
    expect(validation).toMatchObject({ ok: true })

    const result = runAiaAction('queue-power-plant', { state, productionQueue })
    expect(result.ok).toBe(true)
    expect(productionQueue.buildingItems).toEqual([{ type: 'powerPlant' }])
    expect(spies.showNotification).toHaveBeenCalledWith('AIA: Queued a Power Plant.')
  })

  it('[U11407] refuses to queue without funds or while paused', () => {
    const productionQueue = { buildingItems: [] }
    makeProductionButton('oreRefinery')

    const poor = localState({ money: 10 })
    expect(validateAiaAction('queue-ore-refinery', { state: poor, productionQueue })).toMatchObject({ ok: false })

    makeProductionButton('powerPlant')
    const paused = localState({ gamePaused: true, money: 50000 })
    expect(validateAiaAction('queue-power-plant', { state: paused, productionQueue })).toMatchObject({ ok: false })
  })

  it('[U11408] focuses an existing own gas station via the existing camera focus helper', () => {
    const station = building('gasStation', { x: 40, y: 41 })
    const state = localState({ buildings: [station], scrollOffset: { x: 0, y: 0 } })
    Object.defineProperty(window, 'innerWidth', { value: 1280, configurable: true })
    Object.defineProperty(window, 'innerHeight', { value: 720, configurable: true })

    expect(validateAiaAction('focus-gas-station', { state })).toMatchObject({ ok: true })
    const result = runAiaAction('focus-gas-station', { state })
    expect(result.ok).toBe(true)
    expect(station.selected).toBe(true)
    expect(spies.focusCameraOnPoint).toHaveBeenCalledWith({
      x: (station.x + station.width / 2) * TILE_SIZE,
      y: (station.y + station.height / 2) * TILE_SIZE
    })
  })

  it('[U11409] refuses focus links when no own building of that type exists', () => {
    const state = localState({ buildings: [building('hospital', { owner: 'player2' })] })
    expect(validateAiaAction('focus-hospital', { state })).toMatchObject({ ok: false })
  })

  it('[U11410] focuses the most urgent own service vehicle with the existing unit focus handler', () => {
    const healthy = serviceUnit('harvester')
    const damaged = serviceUnit('ambulance', { health: 30 })
    const state = localState({ units: [healthy, damaged] })

    expect(validateAiaAction('focus-service-vehicle', { state, units: state.units })).toMatchObject({ ok: true })
    const result = runAiaAction('focus-service-vehicle', { state, units: state.units })
    expect(result.ok).toBe(true)
    expect(spies.focusCameraOnPoint).toHaveBeenCalledWith({ x: damaged.x, y: damaged.y })
  })

  it('[U11411] requests workshop repair through the existing ordinary service path', () => {
    const workshop = building('vehicleWorkshop')
    const ambulance = serviceUnit('ambulance', { health: 40 })
    const state = localState({ buildings: [workshop], units: [ambulance] })

    expect(validateAiaAction('request-repair', { state, units: state.units })).toMatchObject({ ok: true })
    const result = runAiaAction('request-repair', { state, units: state.units })
    expect(result.ok).toBe(true)
    expect(ambulance.ordinaryWorkshopService).toBeTruthy()
    expect(ambulance.targetWorkshop).toBe(workshop)
  })

  it('[U11412] refuses repair without an operational workshop or damaged vehicles', () => {
    const state = localState({ buildings: [], units: [] })
    expect(validateAiaAction('request-repair', { state, units: [] })).toMatchObject({ ok: false })

    const workshop = building('vehicleWorkshop', { powerDisconnected: true })
    const healthy = serviceUnit('harvester')
    expect(validateAiaAction('request-repair', {
      state: localState({ buildings: [workshop] }),
      units: [healthy]
    })).toMatchObject({ ok: false })
  })

  it('[U11413] requests refuel through the existing gas station handler', () => {
    const station = building('gasStation')
    const harvester = serviceUnit('harvester', { gas: 10 })
    const state = localState({ buildings: [station], units: [harvester] })
    const commandHandler = { handleGasStationRefillCommand: vi.fn(() => true) }

    expect(validateAiaAction('request-refuel', { state, units: state.units, commandHandler })).toMatchObject({ ok: true })
    const result = runAiaAction('request-refuel', { state, units: state.units, commandHandler })
    expect(result.ok).toBe(true)
    expect(commandHandler.handleGasStationRefillCommand).toHaveBeenCalledWith([harvester], station, state.mapGrid)
  })

  it('[U11414] refuses refuel when no vehicle is low on fuel', () => {
    const station = building('gasStation')
    const full = serviceUnit('harvester', { gas: 100, maxGas: 100 })
    expect(validateAiaAction('request-refuel', {
      state: localState({ buildings: [station] }),
      units: [full]
    })).toMatchObject({ ok: false })
  })

  it('[U11415] opens the settings modal for the own-settings action', () => {
    const state = localState()
    const result = runAiaAction('open-settings', { state })
    expect(result.ok).toBe(true)
    expect(spies.openSettingsModal).toHaveBeenCalledWith('runtime')
  })

  it('[U11416] blocks all actions in replay, spectator and multiplayer sessions', () => {
    const base = localState({ buildings: [building('gasStation')] })
    const replay = localState({ ...base, replayMode: true })
    const spectator = localState({ ...base, isSpectator: true })
    const multiplayer = localState({
      ...base,
      partyStates: [
        { partyId: 'player1', aiActive: false, owner: 'Human', localAutomationEnabled: false, llmControlled: false },
        { partyId: 'player2', aiActive: false, owner: 'Remote Human', lastConnectedAt: 123 }
      ]
    })
    for (const state of [replay, spectator, multiplayer]) {
      expect(validateAiaAction('request-refuel', { state, units: [] })).toMatchObject({ ok: false })
      expect(validateAiaAction('queue-power-plant', { state, productionQueue: { buildingItems: [] } })).toMatchObject({ ok: false })
    }
  })
})
