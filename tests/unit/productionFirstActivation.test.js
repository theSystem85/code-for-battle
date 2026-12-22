import { beforeEach, describe, expect, it, vi } from 'vitest'
import { setupUnitButtons, setupBuildingButtons } from '../../src/ui/productionControllerButtonSetup.js'
import { getUnitProductionCount, getBuildingProductionCount } from '../../src/ui/productionControllerQueue.js'
import { isUpperHalfClick } from '../../src/ui/productionControllerInteractions.js'
import { productionQueue } from '../../src/productionQueue.js'
import { gameState } from '../../src/gameState.js'

vi.mock('../../src/ui/productionHoverCard.js', () => ({ setupProductionHoverCard: vi.fn() }))
vi.mock('../../src/ui/productionTooltip.js', () => ({ attachProductionTooltipHandlers: vi.fn() }))
vi.mock('../../src/ui/unitDragPreview.js', () => ({ initUnitDragPreview: vi.fn() }))
vi.mock('../../src/ui/notifications.js', () => ({ showNotification: vi.fn() }))
vi.mock('../../src/productionQueue.js', () => {
  const lane = { unitItems: [], setStackPaused: vi.fn(() => false) }
  const buildingItems = []
  return { productionQueue: {
    getUnitLane: () => lane,
    buildingItems,
    setStackPaused: vi.fn(() => false),
    addItem: vi.fn((type, button, isBuilding) => (isBuilding ? buildingItems : lane.unitItems).push({ type, button }))
  } }
})

function click(button, y, touch = false) {
  button.dispatchEvent(touch
    ? new CustomEvent('production-button-activate', { detail: { clientY: y } })
    : new MouseEvent('click', { clientY: y }))
}

describe('empty production stack activation', () => {
  let controller, harvester, plant, lane
  beforeEach(() => {
    document.body.innerHTML = '<button class="production-button" data-unit-type="harvester"></button><button class="production-button" data-building-type="powerPlant"></button>'
    harvester = document.querySelector('[data-unit-type]')
    plant = document.querySelector('[data-building-type]')
    for (const button of [harvester, plant]) button.getBoundingClientRect = () => ({ top: 0, height: 100 })
    lane = productionQueue.getUnitLane('harvester')
    lane.unitItems.length = 0
    productionQueue.buildingItems.length = 0
    productionQueue.addItem.mockClear()
    Object.assign(gameState, {
      gamePaused: false, mapEditMode: false, buildingPlacementMode: false, humanPlayer: 'player1',
      availableUnitTypes: new Set(['harvester']), newUnitTypes: new Set(),
      availableBuildingTypes: new Set(['powerPlant']), newBuildingTypes: new Set(),
      buildings: [{ type: 'vehicleFactory', owner: 'player1' }, { type: 'oreRefinery', owner: 'player1' }]
    })
    controller = {
      unitButtons: new Map(), buildingButtons: new Map(), vehicleUnitTypes: [],
      attachMobileDragHandlers: vi.fn(), showStackDirectionIndicator: vi.fn(),
      isUpperHalfClick: (event, button) => isUpperHalfClick(null, event, button),
      getUnitProductionCount: button => getUnitProductionCount(null, button),
      getBuildingProductionCount: button => getBuildingProductionCount(null, button),
      removeQueuedUnit: vi.fn(() => lane.unitItems.pop()),
      removeQueuedBuilding: vi.fn(() => productionQueue.buildingItems.pop())
    }
    setupUnitButtons(controller)
    setupBuildingButtons(controller)
  })

  it('[U09570] queues with either mouse half when empty, then adjusts an existing harvester stack', () => {
    click(harvester, 80)
    expect(lane.unitItems).toHaveLength(1)
    expect(controller.showStackDirectionIndicator).toHaveBeenLastCalledWith(harvester, 'increase')
    click(harvester, 20)
    expect(lane.unitItems).toHaveLength(2)
    click(harvester, 80)
    expect(lane.unitItems).toHaveLength(1)
    click(harvester, 80)
    expect(lane.unitItems).toHaveLength(0)
    click(harvester, 20)
    expect(lane.unitItems).toHaveLength(1)
  })

  it('[U09571] treats touch release coordinates identically for harvester and power plant', () => {
    for (const [button, items] of [[harvester, lane.unitItems], [plant, productionQueue.buildingItems]]) {
      click(button, 80, true)
      expect(items).toHaveLength(1)
      click(button, 80, true)
      expect(items).toHaveLength(0)
      click(button, 20, true)
      expect(items).toHaveLength(1)
    }
  })

  it('[U09572] preserves pause, disabled-button and prerequisite validation on an empty stack', () => {
    gameState.gamePaused = true
    click(harvester, 80)
    expect(lane.unitItems).toHaveLength(0)
    gameState.gamePaused = false
    harvester.classList.add('disabled')
    click(harvester, 80, true)
    expect(lane.unitItems).toHaveLength(0)
    harvester.classList.remove('disabled')
    gameState.buildings = []
    click(harvester, 80)
    expect(lane.unitItems).toHaveLength(0)
    expect(harvester.classList.contains('disabled')).toBe(true)
  })
})
