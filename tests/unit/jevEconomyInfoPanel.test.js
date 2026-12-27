import { describe, it, expect, beforeEach, afterEach } from 'vitest'

import '../setup.js'
import { updateJevSettings } from '../../src/ai/jevSettings.js'
import { applyDisplayOnlyJevSelection } from '../../src/ui/jevPartyControllerPicker.js'
import {
  buildOwnJevEconomyView,
  findSelectedOwnConstructionYard,
  hideJevEconomyInfoPanel,
  isOwnJevEconomyParty,
  normalizeJevPartyOwner,
  resolveJevEconomyOwnerLabel,
  resolveOwnJevPartyId,
  setJevEconomyProductionSource,
  updateJevEconomyInfoForSelection,
  JEV_ECONOMY_FEED_STATE_UNAVAILABLE
} from '../../src/ui/jevEconomyInfoPanel.js'
import { gameState } from '../../src/gameState.js'

const JEV_POOL = [{
  key: 'ollama:llama3.2:3b',
  provider: 'ollama',
  model: 'llama3.2:3b',
  displayName: 'Llama 3.2 Ordinary'
}]

function makeParty(partyId, owner, extra = {}) {
  return { partyId, owner, aiActive: owner === 'AI', ...extra }
}

function ownYard(overrides = {}) {
  return {
    id: 'player1',
    type: 'constructionYard',
    owner: 'player1',
    selected: true,
    health: 100,
    x: 4,
    y: 4,
    width: 3,
    height: 3,
    ...overrides
  }
}

function baseState(overrides = {}) {
  return {
    humanPlayer: 'player1',
    gameStarted: true,
    gameOver: false,
    showEnemyResources: false,
    partyStates: [
      makeParty('player1', 'You'),
      makeParty('player2', 'AI')
    ],
    factories: [],
    buildings: [],
    ...overrides
  }
}

const emptyProduction = {
  currentBuilding: null,
  buildingItems: [],
  completedBuildings: []
}

describe('JEV ordinary economy info panel (own party, display only)', () => {
  beforeEach(() => {
    updateJevSettings({
      endpoint: { provider: 'ollama', baseUrl: 'http://localhost:11434' },
      economicModelPool: JEV_POOL
    })
    setJevEconomyProductionSource(null)
    hideJevEconomyInfoPanel()
  })

  afterEach(() => {
    document.getElementById('jevEconomyInfoPanel')?.remove()
    setJevEconomyProductionSource(null)
    hideJevEconomyInfoPanel()
  })

  it('[U99554] normalizes the legacy player alias and resolves the own party id', () => {
    expect(normalizeJevPartyOwner('player')).toBe('player1')
    expect(normalizeJevPartyOwner('player2')).toBe('player2')
    expect(resolveOwnJevPartyId({ humanPlayer: 'player' })).toBe('player1')
    expect(resolveOwnJevPartyId({})).toBeNull()
    expect(resolveOwnJevPartyId({ humanPlayer: 'player1', isSpectator: true })).toBeNull()
    expect(resolveOwnJevPartyId({ humanPlayer: 'player1', replayMode: true })).toBeNull()
    expect(resolveOwnJevPartyId({ humanPlayer: 'player1', mapEditMode: true })).toBeNull()
  })

  it('[U99555] gates the panel to the own party only', () => {
    const state = baseState()
    expect(isOwnJevEconomyParty(state, 'player1')).toBe(true)
    expect(isOwnJevEconomyParty(state, 'player')).toBe(true)
    expect(isOwnJevEconomyParty(state, 'player2')).toBe(false)
    expect(isOwnJevEconomyParty(state, null)).toBe(false)
  })

  it('[U99556] falls back to a readable owner label without inventing identities', () => {
    const state = baseState()
    expect(resolveJevEconomyOwnerLabel(state, 'player1')).toBe('You')
    expect(resolveJevEconomyOwnerLabel(baseState({ partyStates: [] }), 'player2')).toBe('Player 2')
  })

  it('[U99557] surfaces the configured JEV controller identity of the own party', () => {
    const state = baseState()
    const party = state.partyStates[0]
    applyDisplayOnlyJevSelection(party, 'ollama:llama3.2:3b')
    const view = buildOwnJevEconomyView(state, { production: emptyProduction })
    expect(view.controller.selected).toBe(true)
    expect(view.controller.identity).toContain('Llama 3.2 Ordinary')
    expect(view.controller.displayOnly).toBe(true)
  })

  it('[U99558] keeps a removed pool entry visible as its raw key fallback', () => {
    const state = baseState()
    applyDisplayOnlyJevSelection(state.partyStates[0], 'ollama:removed-model:9b')
    const view = buildOwnJevEconomyView(state, { production: emptyProduction })
    expect(view.controller.selected).toBe(true)
    expect(view.controller.identity).toBe('ollama:removed-model:9b')
  })

  it('[U99559] reports an explicit empty state when no JEV controller is selected', () => {
    const view = buildOwnJevEconomyView(baseState(), { production: emptyProduction })
    expect(view.controller.selected).toBe(false)
    expect(view.controller.identity).toBeNull()
    expect(view.notes.controllerEmpty).toMatch(/No JEV economy controller/)
  })

  it('[U99560] never fabricates JEV plan or history data', () => {
    const state = baseState()
    applyDisplayOnlyJevSelection(state.partyStates[0], 'ollama:llama3.2:3b')
    const view = buildOwnJevEconomyView(state, { production: emptyProduction })
    expect(view.plan.jevState).toBe(JEV_ECONOMY_FEED_STATE_UNAVAILABLE)
    expect(view.plan.jevNote).toMatch(/Unavailable/)
    expect(view.history.jevState).toBe(JEV_ECONOMY_FEED_STATE_UNAVAILABLE)
    expect(view.history.jevNote).toMatch(/Unavailable/)
    // The view model carries no JEV plan/history payload fields at all.
    expect(view.plan.jevEntries).toBeUndefined()
    expect(view.history.jevEntries).toBeUndefined()
  })

  it('[U99561] surfaces the own construction queue with counts and an empty state', () => {
    const production = {
      currentBuilding: { type: 'powerPlant' },
      buildingItems: [
        { type: 'oreRefinery' },
        { type: 'oreRefinery' },
        { type: 'gasStation' },
        { type: 'unrelatedFacility' },
        { type: 'hospital', owner: 'player2' }
      ],
      completedBuildings: [{ type: 'hospital' }]
    }
    const view = buildOwnJevEconomyView(baseState(), { production })
    expect(view.plan.own.empty).toBe(false)
    expect(view.plan.own.currentBuildingLabel).toBe('Power Plant')
    expect(view.plan.own.queuedBuildings).toEqual([
      { type: 'oreRefinery', label: 'Ore Refinery', count: 2 },
      { type: 'gasStation', label: 'Gas Station', count: 1 }
    ])
    expect(view.plan.own.readyToPlace).toEqual([
      { type: 'hospital', label: 'Hospital', count: 1 }
    ])
    expect(view.plan.own.source).toMatch(/local game data/)

    const emptyView = buildOwnJevEconomyView(baseState(), { production: emptyProduction })
    expect(emptyView.plan.own.empty).toBe(true)
    expect(emptyView.notes.ownQueueEmpty).toMatch(/empty/)
  })

  it('[U99562] reads own completion counts only from a matching scoped ledger', () => {
    const withLedger = baseState({
      scopedProductionLedger: { scope: 'ownOrdinaryEconomyServiceV1', owner: 'player1', unit: 2, building: 5 }
    })
    expect(buildOwnJevEconomyView(withLedger, { production: emptyProduction }).history.own)
      .toEqual({ building: 5, unit: 2 })

    const otherOwner = baseState({
      scopedProductionLedger: { scope: 'ownOrdinaryEconomyServiceV1', owner: 'player2', unit: 9, building: 9 }
    })
    expect(buildOwnJevEconomyView(otherOwner, { production: emptyProduction }).history.own).toBeNull()

    const wrongScope = baseState({ scopedProductionLedger: { scope: 'different', owner: 'player1', unit: 9, building: 9 } })
    expect(buildOwnJevEconomyView(wrongScope, { production: emptyProduction }).history.own).toBeNull()

    const noLedger = baseState()
    expect(buildOwnJevEconomyView(noLedger, { production: emptyProduction }).history.own).toBeNull()
    expect(buildOwnJevEconomyView(noLedger, { production: emptyProduction }).notes.ownHistoryEmpty)
      .toMatch(/No completion ledger/)
  })

  it('[U99563] finds only the own selected living construction yard', () => {
    const own = ownYard()
    const enemy = ownYard({ id: 'player2', owner: 'player2' })
    const dead = ownYard({ id: 'player3', owner: 'player3', health: 0 })
    const notSelected = ownYard({ id: 'player4', owner: 'player4', selected: false })
    const state = baseState({ factories: [enemy, dead, notSelected], buildings: [own] })
    expect(findSelectedOwnConstructionYard(state)).toBe(own)

    const enemyOnly = baseState({ factories: [enemy] })
    expect(findSelectedOwnConstructionYard(enemyOnly)).toBeNull()
  })

  it('[U99564] renders the panel for the own selected yard with labelled sections', () => {
    gameState.humanPlayer = 'player1'
    gameState.gameStarted = true
    gameState.gameOver = false
    gameState.showEnemyResources = false
    gameState.partyStates = [makeParty('player1', 'You'), makeParty('player2', 'AI')]
    gameState.buildings = []
    gameState.factories = [ownYard()]
    gameState.scrollOffset = { x: 0, y: 0 }
    applyDisplayOnlyJevSelection(gameState.partyStates[0], 'ollama:llama3.2:3b')
    setJevEconomyProductionSource(() => ({
      currentBuilding: { type: 'powerPlant' },
      buildingItems: [{ type: 'oreRefinery' }],
      completedBuildings: []
    }))

    updateJevEconomyInfoForSelection()

    const panel = document.getElementById('jevEconomyInfoPanel')
    expect(panel).toBeTruthy()
    expect(panel.getAttribute('aria-hidden')).toBe('false')
    expect(panel.classList.contains('money-tooltip--visible')).toBe(true)
    expect(panel.querySelector('[data-testid="jev-economy-controller-identity"]').textContent)
      .toContain('Llama 3.2 Ordinary')
    expect(panel.textContent).toContain('Display-only pilot')
    expect(panel.querySelector('[data-testid="jev-economy-jev-plan"]').textContent).toContain('Unavailable')
    expect(panel.querySelector('[data-testid="jev-economy-own-plan"]').textContent).toContain('Ore Refinery ×1')
    expect(panel.querySelector('[data-testid="jev-economy-own-plan"]').textContent).toContain('In progress: Power Plant')
    expect(panel.querySelector('[data-testid="jev-economy-jev-history"]').textContent).toContain('Unavailable')
    expect(panel.querySelector('[data-testid="jev-economy-own-history"]').textContent)
      .toContain('No completion ledger is active for this match.')
    expect(panel.querySelector('[data-testid="jev-economy-footnote"]').textContent).toContain('Own data only')

    hideJevEconomyInfoPanel()
    expect(panel.getAttribute('aria-hidden')).toBe('true')
    expect(panel.classList.contains('money-tooltip--visible')).toBe(false)
  })

  it('[U99565] stays hidden for other-party yards even with showEnemyResources enabled', () => {
    gameState.humanPlayer = 'player1'
    gameState.gameStarted = true
    gameState.gameOver = false
    gameState.showEnemyResources = true
    gameState.partyStates = [makeParty('player1', 'You'), makeParty('player2', 'AI')]
    gameState.buildings = []
    gameState.factories = [ownYard({ id: 'player2', owner: 'player2' })]
    gameState.scrollOffset = { x: 0, y: 0 }

    updateJevEconomyInfoForSelection()

    const panel = document.getElementById('jevEconomyInfoPanel')
    expect(panel === null || panel.getAttribute('aria-hidden') === 'true').toBe(true)
    expect(panel?.classList.contains('money-tooltip--visible') || false).toBe(false)
  })

  it('[U99566] hides the panel when nothing own is selected or the game is not running', () => {
    gameState.humanPlayer = 'player1'
    gameState.gameStarted = true
    gameState.gameOver = false
    gameState.partyStates = [makeParty('player1', 'You')]
    gameState.buildings = []
    gameState.factories = []
    gameState.scrollOffset = { x: 0, y: 0 }

    updateJevEconomyInfoForSelection()
    expect(document.getElementById('jevEconomyInfoPanel')?.getAttribute('aria-hidden')).not.toBe('false')

    gameState.factories = [ownYard()]
    updateJevEconomyInfoForSelection()
    expect(document.getElementById('jevEconomyInfoPanel').getAttribute('aria-hidden')).toBe('false')

    gameState.gameStarted = false
    updateJevEconomyInfoForSelection()
    expect(document.getElementById('jevEconomyInfoPanel').getAttribute('aria-hidden')).toBe('true')
  })

  it('[U99567] shows the controller empty state and queue empty state without a JEV selection', () => {
    gameState.humanPlayer = 'player1'
    gameState.gameStarted = true
    gameState.gameOver = false
    gameState.partyStates = [makeParty('player1', 'You')]
    gameState.buildings = []
    gameState.factories = [ownYard()]
    gameState.scrollOffset = { x: 0, y: 0 }
    setJevEconomyProductionSource(() => emptyProduction)

    updateJevEconomyInfoForSelection()

    const panel = document.getElementById('jevEconomyInfoPanel')
    const controller = panel.querySelector('[data-testid="jev-economy-controller-identity"]')
    expect(controller.textContent).toContain('No JEV economy controller')
    expect(controller.className).toContain('jev-economy-tooltip__value--empty')
    expect(panel.querySelector('[data-testid="jev-economy-own-plan"]').textContent)
      .toContain('Your ordinary construction queue is empty.')
  })
})
