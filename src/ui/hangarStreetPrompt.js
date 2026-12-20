import { buildingData } from '../data/buildingData.js'
import { canPlaceBuilding } from '../validation/buildingPlacement.js'
import { getHangarStreetPreview } from '../planning/hangarStreetPreview.js'
import { planHangarStreet } from '../planning/hangarStreet.js'
import { isReplayModeActive, isReplayInteractionLocked } from '../replaySystem.js'
import { isLocalPartyAutomationLocked } from '../network/multiplayerStore.js'
import { showNotification } from './notifications.js'

const rolloutWarning = 'Hangar-built F-22 Raptors and C-5 Galaxies need a paved route to the Airstrip. The C-5 also needs a clear, connected apron.'

export function offerHangarStreet(hangar, state, units, factories, queue) {
  if (hangar.type !== 'planeFactory' || isReplayModeActive() || isReplayInteractionLocked() || isLocalPartyAutomationLocked()) return
  const current = planHangarStreet(state, hangar)
  if (current.status === 'connected') return
  if (current.status !== 'buildable') {
    showNotification(`${current.status === 'no-airstrip' ? 'Build an Airstrip to connect this Hangar.' : 'No clear street route from this Hangar to an Airstrip.'} ${rolloutWarning}`, 8500)
    return
  }
  const preview = getHangarStreetPreview(state, hangar.x, hangar.y)
  const plan = preview?.status === 'buildable' ? preview : current
  const grid = state.mapGrid
  const prompt = document.createElement('dialog')
  prompt.setAttribute('aria-label', 'Connect the Hangar to the Airstrip')
  prompt.style.cssText = 'width:min(90vw,440px);padding:16px;background:#17242d;color:#e8f1fa;border:1px solid #526b80'
  const warning = document.createElement('p')
  warning.textContent = rolloutWarning
  const question = document.createElement('p')
  question.textContent = `Queue the street shown during placement? ${plan.tiles.length} tiles cost $${plan.tiles.length * buildingData.street.cost}.`
  const build = document.createElement('button')
  build.type = 'button'
  build.textContent = 'Queue connecting street'
  const manual = document.createElement('button')
  manual.type = 'button'
  manual.textContent = 'Build manually'
  manual.addEventListener('click', () => prompt.close())
  build.addEventListener('click', () => {
    prompt.close()
    if (state.mapGrid !== grid || !state.buildings.includes(hangar) || hangar.health <= 0) return
    if (state.gamePaused || isReplayInteractionLocked() || isLocalPartyAutomationLocked()) {
      showNotification('Resume play and take control of your base before queuing the street.')
      return
    }
    const button = document.querySelector('.production-button[data-building-type="street"]')
    if (!button) return
    const existing = state.blueprints || (state.blueprints = [])
    const latest = planHangarStreet(state, hangar)
    const previewPositions = new Set(plan.tiles.map(({ x, y }) => `${x},${y}`))
    if (latest.status === 'connected') return
    if (latest.status !== 'buildable' || latest.tiles.some(({ x, y }) => !previewPositions.has(`${x},${y}`))) {
      showNotification('The street route changed. Build the connection manually.')
      return
    }
    const blueprints = latest.tiles.filter(({ x, y }) => !existing.some(tile => tile.type === 'street' && tile.x === x && tile.y === y))
      .map(({ x, y }) => ({ type: 'street', x, y }))
    // Each queued tile extends the same build area as a manually planned street.
    const planned = [...state.buildings, ...existing.filter(tile => tile.type === 'street').map(tile => ({
      ...tile, owner: state.humanPlayer, width: 1, height: 1
    }))]
    for (const tile of blueprints) {
      if (!canPlaceBuilding('street', tile.x, tile.y, grid, units, planned, factories, state.humanPlayer)) {
        showNotification('The street route is blocked. Clear the route or connect the Hangar manually.')
        return
      }
      planned.push({ ...tile, owner: state.humanPlayer, width: 1, height: 1 })
    }
    existing.push(...blueprints)
    for (const tile of blueprints) queue.addItem('street', button, true, tile)
  })
  prompt.addEventListener('close', () => prompt.remove(), { once: true })
  prompt.append(warning, question, build, manual)
  document.body.append(prompt)
  prompt.showModal()
}
