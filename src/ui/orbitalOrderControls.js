import { CIVILIAN_ORBITAL_PAYLOAD_TYPES, describeCivilianOrbitalHoldings, isCivilianOrbitalPayloadType, quoteNextCivilianOrbitalPrice } from '../game/civilianOrbitalPayloads.js'
import { countDedicatedOrbitalOrders, readDedicatedOrbitalView, sameOrbitalOrderDisplay, ownOrbitalReturnPending } from '../game/orbitalOrderView.js'
import { dispatchOrbitalPurchaseOrder } from '../network/gameCommandSync.js'
import { showNotification } from './notifications.js'
import { syncDedicatedReceiverCapacityDisplay } from './receiverCapacityDisplay.js'
import { ORBITAL_RETURN_REQUIREMENT } from '../game/orbitalReturnTiming.js'

const renderedViews = new WeakMap()
const renderedReturnStates = new WeakMap()
const pendingRequests = new WeakMap()
const explanations = { requirements: 'Orbital order prerequisites are not available.', 'queue-full': 'The orbital order lane is full.',
  'return-pending': ORBITAL_RETURN_REQUIREMENT, paused: 'Unpause the game before queuing another orbital order.', 'invalid-item': 'That orbital order has already changed.',
  'count-limit': 'Orbital order count limit reached.', 'refund-overflow': 'Orbital order refund cannot be applied.' }

export function chooseDedicatedOrbitalCommand(view, type, intent) {
  if (!view || !isCivilianOrbitalPayloadType(type) || !['increase', 'decrease', 'cancel'].includes(intent)) return null
  const active = view.active?.type === type ? view.active : null
  const queued = view.queue.findLast(item => item.type === type)
  if (intent === 'increase') return (active || queued) && view.paused ? { action: 'resume' } : { action: 'enqueue', type }
  if (intent === 'decrease' && active && !view.paused) return { action: 'pause' }
  const target = queued || active
  return target ? { action: 'cancel', itemSequence: target.sequence } : null
}

function pendingFor(state, view) {
  const previous = pendingRequests.get(state)
  if (!previous) return null
  if (!view || previous.command.matchId !== view.matchId || previous.command.owner !== view.owner ||
    previous.instance !== state.gameInstanceId || view.lastSequence >= previous.command.sequence ||
    state.multiplayerSession?.status !== 'connected') {
    pendingRequests.delete(state)
    if (view?.lastSequence === previous.command.sequence && view.lastOutcome && view.lastOutcome !== 'accepted') {
      showNotification(explanations[view.lastOutcome] || 'Orbital order was not accepted.')
    }
    return null
  }
  return previous
}

/** Existing production card gesture handler, only for the dedicated lane. */
export function requestDedicatedOrbitalOrder(state, type, intent, disabled = false) {
  const view = readDedicatedOrbitalView(state)
  const operation = chooseDedicatedOrbitalCommand(view, type, intent)
  if (!operation || state.replayMode || state.mapEditMode || state.isSpectator) return false
  if (operation.action === 'enqueue' && (disabled || state.gamePaused || ownOrbitalReturnPending(state))) return false
  const pending = pendingFor(state, view)
  if (pending) {
    // One in-flight guest command makes reconnect/gap handling explicit. A
    // repeated gesture retries exactly the same ID, never a new purchase.
    if (performance.now() - pending.sentAt >= 600 && pending.command.action === operation.action &&
      pending.command.type === operation.type && pending.command.itemSequence === operation.itemSequence) {
      pending.sentAt = performance.now()
      dispatchOrbitalPurchaseOrder(pending.command)
    }
    return false
  }
  const sequence = view.lastSequence + 1
  if (!Number.isSafeInteger(sequence)) return false
  const command = { owner: view.owner, matchId: view.matchId, sequence, ...operation }
  const result = dispatchOrbitalPurchaseOrder(command)
  if (result.code === 'requested') pendingRequests.set(state, { command, instance: state.gameInstanceId, sentAt: performance.now() })
  else if (result.code !== 'accepted') showNotification(explanations[result.code] || 'Orbital order was not accepted.')
  return result.code === 'accepted' || result.code === 'requested'
}

/** Lightweight card refresh: no work for other production lanes or idle view. */
export function syncDedicatedOrbitalButtons(controller, state, force = false) {
  if (!controller?.buildingButtons || !state) return
  const waiting = Boolean(ownOrbitalReturnPending(state))
  const previousWaiting = renderedReturnStates.get(controller)
  if (waiting !== previousWaiting) {
    renderedReturnStates.set(controller, waiting)
    // Only on a boolean edge, including a reconnect; the existing full
    // refresh retains every other prerequisite and cancellation gesture.
    if (!force && (waiting || previousWaiting === true)) {
      controller.updateBuildingButtonStates?.()
      return
    }
  }
  const view = readDedicatedOrbitalView(state)
  syncDedicatedReceiverCapacityDisplay(controller, state, view)
  const previous = renderedViews.get(controller)
  if (!force && sameOrbitalOrderDisplay(previous, view)) {
    renderedViews.set(controller, view)
    return
  }
  if (!view) {
    if (previous) {
      for (const type of CIVILIAN_ORBITAL_PAYLOAD_TYPES) {
        const button = controller.buildingButtons.get(type)
        if (!button?.dataset.orbitalOrderLane) continue
        delete button.dataset.orbitalOrderLane
        button.classList.remove('active', 'paused')
        const progress = button.querySelector('.production-progress')
        const batch = button.querySelector('.batch-counter')
        if (progress) progress.style.width = '0%'
        if (batch) batch.style.display = 'none'
      }
      state.pendingButtonUpdate = true
    }
    renderedViews.set(controller, null)
    pendingFor(state, null)
    return
  }
  renderedViews.set(controller, view)
  pendingFor(state, view)
  for (const type of CIVILIAN_ORBITAL_PAYLOAD_TYPES) {
    const button = controller.buildingButtons.get(type)
    if (!button) continue
    if (button.dataset.orbitalOrderLane !== 'true') button.dataset.orbitalOrderLane = 'true'
    const active = view.active?.type === type ? view.active : null
    const count = countDedicatedOrbitalOrders(view, type)
    const batch = button.querySelector('.batch-counter')
    if (batch) {
      const countText = String(count), display = count ? 'flex' : 'none'
      if (batch.textContent !== countText) batch.textContent = countText
      if (batch.style.display !== display) batch.style.display = display
    }
    button.classList.toggle('active', Boolean(active))
    button.classList.toggle('paused', Boolean(active) && view.paused)
    const progress = button.querySelector('.production-progress')
    // The browser normalizes long percentage strings. Use a stable 0.01%
    // precision so repeated subpixel progress doesn't write the same style.
    const width = active ? `${Math.round(active.elapsedMs / active.durationMs * 10000) / 100}%` : '0%'
    if (progress && progress.style.width !== width) progress.style.width = width
    const cost = button.querySelector('.building-cost')
    const price = quoteNextCivilianOrbitalPrice(state, type), priceText = `$${price}`
    if (cost && cost.textContent !== priceText) cost.textContent = priceText
    if (button.dataset.productionCost !== String(price)) button.dataset.productionCost = String(price)
    const power = button.querySelector('.building-power')
    const label = `${describeCivilianOrbitalHoldings(type, state)} · Orbital orders`
    if (power && power.textContent !== label) power.textContent = label
  }
  // The full existing button prerequisite refresh is needed at activation or
  // revocation only, not for every host simulation/progress update.
  if (!previous) state.pendingButtonUpdate = true
}
