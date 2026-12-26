import { getCivilianReceiverCapacity, readOwnerReceiverDisplaySnapshot } from '../game/civilianReceiver.js'

const renderedInputs = new WeakMap()

export function refreshReceiverCapacityDisplay(controller, state) {
  const card = controller?.buildingButtons?.get('civilianReceiverStation')
  if (!card) return
  const { available, installed, online } = getCivilianReceiverCapacity(state)
  const label = `Orbital: ${available}/${installed} units · ${online ? 'online' : 'offline'}`
  const power = card.querySelector('.building-power')
  if (power) power.textContent = label
  const capacity = card.querySelector('.civilian-receiver-capacity')
  if (capacity) {
    capacity.textContent = `${available}/${installed} u`
    capacity.dataset.online = String(online)
    capacity.setAttribute('aria-label', label)
  }
}

/** The active dedicated card path can change even while its order view is idle.
 * Only compare constant-size references/counts per frame; scan buildings and
 * touch DOM when the input changes or the ordinary building refresh runs. */
export function syncDedicatedReceiverCapacityDisplay(controller, state, view) {
  const previous = renderedInputs.get(controller)
  if (!view) {
    if (previous) {
      renderedInputs.delete(controller)
      refreshReceiverCapacityDisplay(controller, state)
    }
    return
  }
  const projection = readOwnerReceiverDisplaySnapshot(state, view)
  const role = state.multiplayerSession?.localRole
  const supported = !state.replayMode && !state.mapEditMode && !state.isSpectator
  if (previous?.supported === supported && previous?.role === role && previous?.owner === view.owner && previous.matchId === view.matchId &&
      previous.solar === view.counts.solar && previous.projection === projection) return
  renderedInputs.set(controller, { role, supported, owner: view.owner, matchId: view.matchId, solar: view.counts.solar, projection })
  refreshReceiverCapacityDisplay(controller, state)
}
