// FEAT-e6a3c5c043fb65f9e0bc75478224f3d7 ammo tab, tooltips, truck transfer
import { gameState } from '../gameState.js'
import { AMMO_TYPE_IDS, ammoTntCost, getAmmoType } from '../game/ammoProduction/catalog.js'
import { canStartAmmoBatch, startAmmoBatch, totalOwnerSulfurTnt } from '../game/ammoProduction/economy.js'
import { ensureAmmoEconomy } from '../game/ammoProduction/simulation.js'
import { ensureTruckCargo, truckTooltipText } from '../game/ammoProduction/truck.js'
import { assignTruckTransfer } from '../game/ammoProduction/simulation.js'
import { recordReplayCommand } from '../replayCommandPrimitives.js'
import { broadcastGameCommand, isHost } from '../network/commandBroadcast.js'
import { COMMAND_TYPES } from '../network/commandTypes.js'
import { siloFillRatio } from '../game/ammoProduction/economy.js'
import { showNotification } from './notifications.js'

let tooltipEl = null

function ensureTooltip() {
  if (tooltipEl && tooltipEl.isConnected) return tooltipEl
  tooltipEl = document.createElement('div')
  tooltipEl.className = 'ammo-production-tooltip'
  tooltipEl.setAttribute('role', 'tooltip')
  tooltipEl.hidden = true
  document.body.append(tooltipEl)
  return tooltipEl
}

function showTooltip(text, x, y) {
  const tip = ensureTooltip()
  tip.textContent = text
  tip.hidden = false
  tip.style.left = `${Math.round(x + 12)}px`
  tip.style.top = `${Math.round(y + 12)}px`
}

function hideTooltip() {
  if (tooltipEl) tooltipEl.hidden = true
}

export function setupAmmoProductionUi() {
  const tab = document.querySelector('#productionTabs .tab-button[data-tab="ammo"]')
  const content = document.getElementById('ammoTabContent')
  if (!tab || !content || content.dataset.ammoReady === '1') return
  content.dataset.ammoReady = '1'

  content.querySelectorAll('[data-ammo-type]').forEach(button => {
    button.classList.add('unlocked')
    button.addEventListener('click', () => {
      const ammoType = button.getAttribute('data-ammo-type')
      requestAmmoBatch(ammoType)
    })
    button.addEventListener('mouseenter', event => {
      const ammoType = button.getAttribute('data-ammo-type')
      const entry = getAmmoType(ammoType)
      if (!entry) return
      showTooltip(
        `${entry.displayName}\nBatch: ${entry.batchSize} ${entry.unitNoun}s\nWeight: ${entry.weightKg} kg each\nPrice: $${entry.priceUsd}`,
        event.clientX,
        event.clientY
      )
    })
    button.addEventListener('mouseleave', hideTooltip)
  })

  document.addEventListener('mousemove', event => {
    const canvas = document.getElementById('gameCanvas')
    if (!canvas) return
    const rect = canvas.getBoundingClientRect()
    if (event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom) {
      return
    }
    const hover = findHoveredAmmoEntity(event, canvas)
    if (!hover) return
    showTooltip(hover, event.clientX, event.clientY)
  })

  let pressTimer = null
  document.getElementById('gameCanvas')?.addEventListener('touchstart', event => {
    const touch = event.touches[0]
    if (!touch) return
    pressTimer = window.setTimeout(() => {
      const canvas = document.getElementById('gameCanvas')
      const text = findHoveredAmmoEntity({ clientX: touch.clientX, clientY: touch.clientY }, canvas)
      if (text) showTooltip(text, touch.clientX, touch.clientY)
    }, 450)
  }, { passive: true })
  document.getElementById('gameCanvas')?.addEventListener('touchend', () => {
    window.clearTimeout(pressTimer)
  })
}

export function applyAmmoBatchCommand(ammoType, owner) {
  const factory = (gameState.buildings || []).find(building =>
    building.type === 'ammunitionFactory' && building.owner === owner && building.health > 0
  )
  const economy = ensureAmmoEconomy(gameState)
  return startAmmoBatch({
    economy,
    buildings: gameState.buildings,
    owner,
    ammoType,
    factory,
    now: gameState.simulationTime || 0
  })
}

export function requestAmmoBatch(ammoType) {
  const owner = gameState.humanPlayer || 'player1'
  if (gameState.multiplayerSession && !isHost()) {
    broadcastGameCommand(COMMAND_TYPES.AMMO_BATCH_START, { ammoType, owner }, owner)
    showNotification(`Requested ${getAmmoType(ammoType)?.displayName || 'ammunition'} batch.`, 1800)
    return { ok: true, pending: true }
  }
  const result = applyAmmoBatchCommand(ammoType, owner)
  if (!result.ok) {
    const messages = {
      'silo-not-filled': 'A filled sulfur silo is required before ammunition production can start.',
      'insufficient-sulfur': 'Not enough sulfur TNT-equivalents to start this batch.',
      'no-factory': 'Build an Ammunition Factory first.',
      'unknown-type': 'Unknown ammunition type.'
    }
    showNotification(messages[result.reason] || 'Cannot start ammunition batch.', 2500)
    return result
  }
  recordReplayCommand({ type: COMMAND_TYPES.AMMO_BATCH_START, ammoType, owner })
  showNotification(`Started ${getAmmoType(ammoType).displayName} batch.`, 1800)
  return result
}

export function ammoFabTooltip(building) {
  const owner = building.owner
  const sulfur = totalOwnerSulfurTnt(gameState.buildings, owner)
  return `${building.type === 'sulfurSilo' ? 'Sulfur Silo' : 'Ammunition Factory'}\nTotal TNT-equivalents: ${Math.round(sulfur)}`
}

function findHoveredAmmoEntity(event, canvas) {
  if (!canvas) return null
  const rect = canvas.getBoundingClientRect()
  const worldX = event.clientX - rect.left + (gameState.scrollOffset?.x || 0)
  const worldY = event.clientY - rect.top + (gameState.scrollOffset?.y || 0)
  const units = window.unitsRef || gameState.units || []
  for (const unit of units) {
    if (unit.type !== 'ammunitionTruck' || unit.health <= 0) continue
    if (Math.hypot(worldX - (unit.x + 16), worldY - (unit.y + 16)) <= 24) {
      ensureTruckCargo(unit)
      return truckTooltipText(unit)
    }
  }
  for (const building of gameState.buildings || []) {
    if (building.health <= 0) continue
    if (building.type !== 'ammunitionFactory' && building.type !== 'sulfurSilo') continue
    const left = building.x * 32
    const top = building.y * 32
    const right = left + building.width * 32
    const bottom = top + building.height * 32
    if (worldX >= left && worldX <= right && worldY >= top && worldY <= bottom) {
      if (building.type === 'sulfurSilo') {
        return `Sulfur Silo\nFill: ${Math.round(siloFillRatio(building) * 100)}%\nTotal TNT-equivalents: ${Math.round(totalOwnerSulfurTnt(gameState.buildings, building.owner))}`
      }
      return ammoFabTooltip(building)
    }
  }
  return null
}

export function tryAmmoTruckTransferClick(selectedUnits, targetUnit) {
  const trucks = (selectedUnits || []).filter(unit => unit.type === 'ammunitionTruck')
  if (trucks.length === 0 || !targetUnit || targetUnit.type !== 'ammunitionTruck') return false
  let assigned = false
  for (const truck of trucks) {
    if (assignTruckTransfer(truck, targetUnit)) assigned = true
  }
  return assigned
}

let lastAmmoTabSignature = ''

export function updateAmmoTabButtons() {
  const owner = gameState.humanPlayer || 'player1'
  let factory = null
  let filled = false
  let sulfur = 0
  for (const building of gameState.buildings || []) {
    if (!building || building.owner !== owner || building.health <= 0) continue
    if (building.type === 'ammunitionFactory' && !factory) factory = building
    if (building.type === 'sulfurSilo') {
      sulfur += Math.max(0, building.sulfurTnt || 0)
      if ((building.sulfurTnt || 0) >= (building.siloCapacityTnt || 4000)) filled = true
    }
  }
  const signature = `${Boolean(factory)}:${filled}:${Math.round(sulfur)}`
  if (signature === lastAmmoTabSignature) return
  lastAmmoTabSignature = signature
  const buttons = document.querySelectorAll('#ammoTabContent [data-ammo-type]')
  for (const button of buttons) {
    const ammoType = button.getAttribute('data-ammo-type')
    const check = canStartAmmoBatch({
      buildings: gameState.buildings,
      owner,
      ammoType,
      factory
    })
    button.classList.toggle('disabled', !check.ok)
    const cost = button.querySelector('.unit-cost')
    if (cost) cost.textContent = `${ammoTntCost(ammoType, getAmmoType(ammoType).batchSize)} TNT`
  }
}

export function ammoTypeButtonIds() {
  return AMMO_TYPE_IDS.slice()
}
