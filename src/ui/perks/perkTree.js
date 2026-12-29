import '../../../styles/perks.css'
import { startPerkResearchAudio, stopPerkResearchAudio, completePerkResearchAudio } from '../../audio/perkResearchAudio.js'
import { isMultiplayerActive } from '../../pwa/liveUpdate.js'
import { gameState } from '../../gameState.js'
import { createPanSurface } from '../../input/panSurface.js'
import { RESEARCH_PERKS } from '../../perks/researchCatalog.js'
import { PERKS, getPerk } from '../../perks/perkCatalog.js'
import { canPurchasePerk, getPerkLedger, hasLivingCommandCenter, hasLivingResearchCenter, requestPerkPurchase, subscribePerks } from '../../perks/perkState.js'
import { attachAutomationViewport } from '../policies/automationViewport.js'
import { inspectableAiParty, inspectionPerkStatus, normalizePerkInspectionOwner, readAiPerkLedger } from './perkInspection.js'

let overlay = null
let activeTree = 'command'
let inspectionOwner = null
let inspectionFrame = null
let cleanupViewport = null
let cleanupPan = null
let connectorObserver = null
let unsubscribe = null
let pauseWasRunning = false
let openTooltip = null
let activeHold = null
let pendingCue = null

function clearPendingCue() {
  if (pendingCue) clearTimeout(pendingCue.timeout)
  pendingCue = null
}

function confirmPurchaseCue() {
  if (!pendingCue) return
  const { player, match, perkId } = pendingCue
  if (inspectionOwner || owner() !== player || gameState.gameInstanceId !== match || !overlay) { clearPendingCue(); return }
  if (!getPerkLedger(player).owned.includes(perkId)) return
  clearPendingCue()
  completePerkResearchAudio()
}
let renderedViewSignature = null

const HOLD_DURATION_MS = 2000
const HOLD_HINT = 'Hold for 2s to unlock!'

const owner = () => gameState.humanPlayer || 'player1'
const viewedOwner = () => inspectionOwner || owner()
const star = (gold = true) => `<svg class="perk-star${gold ? '' : ' is-dim'}" viewBox="0 0 24 24" aria-hidden="true"><path d="m12 2.5 2.8 5.7 6.3.9-4.6 4.4 1.1 6.2-5.6-3-5.6 3 1.1-6.2-4.6-4.4 6.3-.9z"/></svg>`
const reasonText = { noResearchCenter: 'Build a Technology Research Center to purchase.', noCommandCenter: 'Rebuild the Command Center to purchase.', missingPrerequisite: 'Complete the previous perk in this lane.', insufficientStars: 'Earn more stars with unit veterancy.', owned: 'Owned' }

// Host snapshots may replace the whole perk ledger even when its visible
// contents have not changed. Compare stable displayed values and the current
// match/permission context instead of object identity or snapshot cadence.
function readView() {
  const player = viewedOwner()
  const ledger = inspectionOwner ? readAiPerkLedger(inspectionOwner) : getPerkLedger(player)
  if (!ledger) return null
  const research = activeTree === 'research'
  const online = research ? hasLivingResearchCenter(player) : hasLivingCommandCenter(player)
  const party = gameState.partyStates?.find(item => normalizePerkInspectionOwner(item.partyId) === normalizePerkInspectionOwner(owner()))
  const session = gameState.multiplayerSession
  const signature = JSON.stringify([
    player, owner(), activeTree, inspectionOwner, online, ledger.earned, ledger.spent, ledger.available, ledger.owned,
    gameState.shadowOfWarEnabled, gameState.gameInstanceId, gameState.gameStarted, gameState.gameOver,
    gameState.gamePaused, gameState.mapEditMode, gameState.replayMode, gameState.isSpectator,
    gameState.localPlayerDefeated, gameState.hostPausedByRemote, party?.owner, party?.aiActive, party?.localAutomationEnabled,
    session?.isRemote, session?.localRole, session?.status
  ])
  return { ledger, research, online, signature }
}

function cancelHold() {
  if (!activeHold) return
  stopPerkResearchAudio()
  clearTimeout(activeHold.timer)
  activeHold.button.classList.remove('is-holding')
  activeHold = null
}

function attachPurchaseHold(button, perkId) {
  const start = input => {
    if (activeHold || inspectionOwner || !overlay?.contains(button)) return false
    const player = owner()
    const view = readView()
    if (!view || view.signature !== renderedViewSignature) { render(); return false }
    if (!canPurchasePerk(player, perkId).ok) return false

    clearPendingCue()
    startPerkResearchAudio()
    button.classList.add('is-holding')
    activeHold = {
      button,
      input,
      timer: setTimeout(() => {
        // Recheck even if a direct context change has not emitted a subscriber
        // notification yet. A stale hold must never submit a purchase.
        const current = readView()
        const unchanged = current?.signature === view.signature && renderedViewSignature === view.signature
        cancelHold()
        if (unchanged && !inspectionOwner && overlay?.contains(button) && owner() === player && canPurchasePerk(player, perkId).ok) {
          const cue = { player, match: gameState.gameInstanceId, perkId, timeout: setTimeout(clearPendingCue, 10000) }
          pendingCue = cue
          Promise.resolve(requestPerkPurchase(perkId)).then(result => {
            if (pendingCue !== cue) return
            if (!result.ok) clearPendingCue()
            else confirmPurchaseCue()
          }).catch(() => { if (pendingCue === cue) clearPendingCue() })
        }
        else render()
      }, HOLD_DURATION_MS)
    }
    return true
  }
  const isHolding = input => activeHold?.button === button && activeHold.input === input
  const endPointer = event => {
    if (isHolding(event.pointerId)) cancelHold()
  }
  button.addEventListener('pointerdown', event => {
    if (event.button !== 0 || !event.isPrimary || event.target.closest('.perk-tooltip')) return
    if (start(event.pointerId)) button.setPointerCapture?.(event.pointerId)
  })
  button.addEventListener('pointermove', event => {
    if (!isHolding(event.pointerId)) return
    const { left, right, top, bottom } = button.getBoundingClientRect()
    if (event.clientX < left || event.clientX > right || event.clientY < top || event.clientY > bottom) cancelHold()
  })
  for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) {
    button.addEventListener(type, endPointer)
  }
  const isPurchaseKey = event => event.target === button && (event.key === ' ' || event.key === 'Enter')
  button.addEventListener('keydown', event => {
    if (!isPurchaseKey(event)) return
    event.preventDefault()
    if (!event.repeat) start(event.key)
  })
  button.addEventListener('keyup', event => {
    if (!isPurchaseKey(event)) return
    event.preventDefault()
    if (isHolding(event.key)) {
      cancelHold()
      button.click()
    }
  })
  button.addEventListener('blur', () => {
    if (activeHold?.button === button) cancelHold()
  })
}

function unlockedItems(perk) {
  if (perk.blueprints?.length) return perk.blueprints.map(blueprint => blueprint.name).join(' · ')
  const items = [...perk.unlocks.conditions, ...perk.unlocks.effects]
  for (const option of perk.unlocks.options) items.push(`${option.param}: ${option.values.join(', ')}`)
  return items.length ? items.join(' · ') : perk.summary
}

function node(perk, ledger, online) {
  const readOnly = Boolean(inspectionOwner)
  const status = readOnly ? inspectionPerkStatus(perk, ledger, online) : canPurchasePerk(owner(), perk.id)
  const owned = ledger.owned.includes(perk.id)
  const state = owned ? 'owned' : status.ok ? 'available' : status.reason === 'insufficientStars' ? 'unaffordable' : ['noCommandCenter', 'noResearchCenter'].includes(status.reason) ? 'no-command-center' : 'locked'
  const button = document.createElement('button')
  button.type = 'button'
  button.className = `perk-node perk-node--${perk.lane} is-${state}`
  button.dataset.perkId = perk.id
  button.setAttribute('aria-label', `${perk.name}, ${owned ? 'owned' : `${perk.cost} stars, ${reasonText[status.reason] || (readOnly ? 'available to AI' : 'available')}`}${readOnly ? ', read only' : ''}`)
  const progressRing = status.ok && !readOnly ? '<svg class="perk-node__progress" viewBox="0 0 100 100" aria-hidden="true"><circle cx="50" cy="50" r="48" pathLength="100"/></svg>' : ''
  // BUG-651741e6cf9a4ac7830b29b1d741e0d2: locked artwork is muted, never covered by a glyph.
  button.innerHTML = `<span class="perk-node__badge"><img src="/${perk.badge}" alt="">${progressRing}</span><strong>${perk.name}</strong><span class="perk-node__cost">${perk.auto ? 'included' : Array.from({ length: perk.cost }, () => star(owned)).join('')}</span>`
  const tooltip = document.createElement('aside')
  tooltip.className = 'perk-tooltip'
  tooltip.innerHTML = `<button class="perk-tooltip__close" type="button" aria-label="Close tooltip">×</button><h3>${perk.name}</h3><p>${perk.summary}</p><p><b>How to use:</b> ${perk.howTo}</p><p><b>Unlocks:</b> ${unlockedItems(perk)}</p><p class="perk-tooltip__state">${owned ? 'Owned' : status.ok ? `${perk.cost}★ · ${readOnly ? 'available to AI' : 'ready to unlock'}` : reasonText[status.reason] || 'Locked'}</p>${owned || readOnly ? '' : `<p class="perk-tooltip__hold"><b>${HOLD_HINT}</b></p>`}<a href="/docs/user-documentation.html#${perk.manualAnchor}">Manual →</a>`
  button.appendChild(tooltip)
  if (status.ok && !readOnly) attachPurchaseHold(button, perk.id)
  const closeTooltip = () => {
    button.classList.remove('show-tooltip')
    if (openTooltip === button) openTooltip = null
  }
  tooltip.querySelector('.perk-tooltip__close').addEventListener('click', event => { event.stopPropagation(); closeTooltip() })
  button.addEventListener('click', event => {
    if (event.target.closest('.perk-tooltip')) return
    if (openTooltip && openTooltip !== button) openTooltip.classList.remove('show-tooltip')
    const opening = !owned || !button.classList.contains('show-tooltip')
    if (opening) { button.classList.add('show-tooltip'); openTooltip = button } else closeTooltip()
  })
  return button
}

const SVG_NS = 'http://www.w3.org/2000/svg'

function renderConnectors(canvas, ledger) {
  const lines = document.createElementNS(SVG_NS, 'svg')
  lines.classList.add('perk-tree__connectors')
  lines.setAttribute('aria-hidden', 'true')
  canvas.prepend(lines)

  const nodes = new Map([...canvas.querySelectorAll('.perk-node')].map(button => [button.dataset.perkId, button]))
  const edges = []
  for (const [id, child] of nodes) {
    const { all, any } = getPerk(id).requires
    for (const requirement of all || any || []) {
      const parent = nodes.get(requirement)
      if (!parent) continue
      const line = document.createElementNS(SVG_NS, 'path')
      if (ledger.owned.includes(requirement)) line.classList.add('is-lit')
      lines.appendChild(line)
      edges.push({ parent, child, line, merge: Boolean(any) })
    }
  }

  function layout() {
    const bounds = canvas.getBoundingClientRect()
    for (const { parent, child, line, merge } of edges) {
      const from = parent.getBoundingClientRect()
      const to = child.getBoundingClientRect()
      const x1 = from.left + from.width / 2 - bounds.left
      const y1 = from.bottom - bounds.top
      const x2 = to.left + to.width / 2 - bounds.left
      const y2 = to.top - bounds.top
      const elbow = (y1 + y2) / 2
      const path = merge
        ? `M${x1},${y1} V${y2 - 42} L${x2},${y2 - 4} V${y2}`
        : `M${x1},${y1} V${elbow} H${x2} V${y2}`
      line.setAttribute('d', path)
      line.dataset.parent = parent.dataset.perkId
      line.dataset.child = child.dataset.perkId
    }
  }
  layout()
  if (typeof window.ResizeObserver !== 'undefined') {
    connectorObserver = new window.ResizeObserver(layout)
    connectorObserver.observe(canvas)
    for (const button of nodes.values()) connectorObserver.observe(button)
  }
}

function render() {
  if (!overlay) return
  confirmPurchaseCue()
  const view = readView()
  // Check eligibility before taking the unchanged-view fast path.
  if (!view) { closePerkTree(); return }
  if (renderedViewSignature === view.signature) return
  cancelHold()
  openTooltip = null
  const { ledger, research, online } = view
  const canvas = overlay.querySelector('.perk-tree__canvas')
  connectorObserver?.disconnect()
  canvas.replaceChildren()
  if (activeTree === 'research') {
    const section = document.createElement('section')
    section.className = 'perk-branch perk-branch--research'
    const [start, ...branches] = RESEARCH_PERKS
    const foundation = document.createElement('div')
    foundation.className = 'perk-branch__start'
    foundation.appendChild(node(start, ledger, online))
    const lanes = document.createElement('div')
    lanes.className = 'research-perk-lanes'
    // BUG-331f7bf11bff4384b4dec82ad89a3a6f: separate first-level and orbital child tiers.
    const orbitChildren = branches.filter(perk => perk.requires.all.includes('tc.orbit'))
    for (const perk of branches.filter(perk => perk.requires.all.includes(start.id))) {
      lanes.appendChild(node(perk, ledger, online))
    }
    const payloads = document.createElement('div')
    payloads.className = 'research-perk-payloads'
    for (const perk of orbitChildren) payloads.appendChild(node(perk, ledger, online))
    section.style.setProperty('--research-payload-count', String(orbitChildren.length))
    section.append(foundation, lanes, payloads)
    canvas.appendChild(section)
  } else renderCommandTree(canvas, ledger, online)
  renderConnectors(canvas, ledger)
  overlay.querySelector('.perk-ledger').innerHTML = `${star()} <b>${ledger.available} available</b> · ${ledger.earned} earned · ${ledger.spent} used <small>${inspectionOwner ? 'AI stars earned through unit veterancy.' : 'Earn stars when units gain veterancy.'}</small>`
  const name = research ? 'Technology Research Center' : 'Command Center'
  overlay.querySelector('.perk-tree__cc-state').textContent = inspectionOwner ? `AI ${inspectionOwner} · Read only · ${name} ${online ? 'online' : 'offline'}` : online ? `${name} online` : `View only · rebuild the ${name} to purchase perks`
  renderedViewSignature = view.signature
}

function renderCommandTree(canvas, ledger, online) {
  for (const tree of ['base', 'prod', 'unit', 'def']) {
    const perks = PERKS.filter(perk => perk.tree === tree && perk.lane !== 'capstone')
    const column = document.createElement('section')
    column.className = `perk-branch perk-branch--${tree}`
    const start = perks.find(perk => perk.lane === 'start')
    column.innerHTML = `<h2>${{ base: 'Base build', prod: 'Unit build', unit: 'Unit control', def: 'Base defence' }[tree]}</h2><div class="perk-branch__start"></div><div class="perk-lanes"></div>`
    const foundation = column.querySelector('.perk-branch__start')
    foundation.appendChild(node(start, ledger, online))
    for (const perk of perks.filter(item => item.lane === 'early')) foundation.appendChild(node(perk, ledger, online))
    const lanes = column.querySelector('.perk-lanes')
    for (const type of ['if', 'do']) {
      const lanePerks = perks.filter(perk => perk.lane === type).sort((a, b) => a.order - b.order)
      const independent = lanePerks.filter(perk => perk.order > 1 && perk.requires.all?.includes(start.id))
      const sideLanes = independent.map(perk => {
        const chain = [perk]
        for (const successor of lanePerks) if (successor.requires.all?.includes(chain.at(-1).id)) chain.push(successor)
        return chain
      })
      const label = document.createElement('span')
      label.className = 'perk-lane__label'
      label.textContent = type.toUpperCase()
      label.style.gridColumnEnd = `span ${1 + independent.length}`
      lanes.appendChild(label)
      for (const chain of [lanePerks.filter(perk => !sideLanes.some(chain => chain.includes(perk))), ...sideLanes]) {
        const lane = document.createElement('div')
        lane.className = 'perk-lane'
        for (const perk of chain) lane.appendChild(node(perk, ledger, online))
        lanes.appendChild(lane)
      }
    }
    canvas.appendChild(column)
  }
  const capstone = getPerk('cc.def.capstone')
  const cap = document.createElement('section')
  cap.className = 'perk-capstone'
  cap.appendChild(node(capstone, ledger, online))
  canvas.appendChild(cap)
}

function focusPerk(perkId) {
  if (!perkId || !overlay) return
  const button = overlay.querySelector(`[data-perk-id="${perkId}"]`)
  if (!button) return
  const viewport = overlay.querySelector('.perk-tree__viewport')
  const box = button.getBoundingClientRect()
  const view = viewport.getBoundingClientRect()
  cleanupPan.panBy(box.left + box.width / 2 - view.left - view.width / 2, box.top + box.height / 2 - view.top - view.height / 2)
  if (openTooltip) openTooltip.classList.remove('show-tooltip')
  button.classList.add('show-tooltip')
  openTooltip = button
  button.focus({ preventScroll: true })
}

export function openPerkTree(tree = 'command', perkId = null) {
  return openTree(tree, perkId, null)
}

export function openAiPerkTree(tree, targetOwner) {
  if (!['command', 'research'].includes(tree) || !inspectableAiParty(targetOwner)) return null
  return openTree(tree, null, normalizePerkInspectionOwner(targetOwner))
}

// Watch eligibility only while the inspection dialog is open, including direct
// host snapshot updates that do not originate from a settings input event.
function watchInspection() {
  if (!inspectionOwner || !inspectableAiParty(inspectionOwner)) { closePerkTree(); return }
  inspectionFrame = window.requestAnimationFrame(watchInspection)
}

function openTree(tree, perkId, targetOwner) {
  if (overlay && activeTree === tree && inspectionOwner === targetOwner) { render(); focusPerk(perkId); return overlay }
  if (overlay) closePerkTree()
  activeTree = tree
  inspectionOwner = targetOwner
  const research = tree === 'research'
  overlay = document.createElement('div')
  overlay.className = 'perk-tree-overlay'
  overlay.style.setProperty('--perk-hold-duration', `${HOLD_DURATION_MS}ms`)
  overlay.innerHTML = '<main class="perk-tree" role="dialog" aria-modal="true" aria-labelledby="perkTreeTitle"><header><div><p>COMMAND CENTER</p><h1 id="perkTreeTitle">Automation Perks</h1><span class="perk-tree__cc-state"></span></div><button class="perk-tree__close" type="button" aria-label="Close perk tree">×</button></header><div class="perk-tree__viewport" tabindex="0"><div class="perk-tree__canvas"></div></div><footer class="perk-ledger"></footer></main>'
  if (research) {
    overlay.classList.add('research-perk-overlay')
    overlay.querySelector('header p').textContent = 'TECHNOLOGY RESEARCH CENTER'
    overlay.querySelector('#perkTreeTitle').textContent = 'Research Perks'
  }
  if (inspectionOwner) {
    overlay.dataset.perkInspectionOwner = inspectionOwner
    overlay.querySelector('#perkTreeTitle').textContent += ' · AI'
  }
  document.body.appendChild(overlay)
  cleanupViewport = attachAutomationViewport(overlay, overlay.querySelector('.perk-tree'))
  const viewport = overlay.querySelector('.perk-tree__viewport')
  const canvas = overlay.querySelector('.perk-tree__canvas')
  if (research) canvas.style.setProperty('--research-perk-count', String(1 + RESEARCH_PERKS.filter(perk => perk.requires.all.includes('tc.orbit')).length))
  const initialX = Math.max(0, (canvas.offsetWidth - viewport.clientWidth) / 2)
  cleanupPan = createPanSurface(viewport, { content: canvas, initialX, speed: 1.2, inertia: true })
  overlay.querySelector('.perk-tree__close').addEventListener('click', closePerkTree)
  overlay.addEventListener('keydown', event => { if (event.key === 'Escape') closePerkTree() })
  overlay.addEventListener('pointerup', event => {
    if (event.target === overlay) closePerkTree()
    else if (openTooltip && !event.target.closest('.perk-node')) {
      openTooltip.classList.remove('show-tooltip'); openTooltip = null
    }
  })
  overlay.addEventListener('selectstart', event => event.preventDefault())
  overlay.addEventListener('dragstart', event => event.preventDefault())
  window.addEventListener('blur', cancelPerkInteraction)
  window.addEventListener('pagehide', closePerkTree)
  document.addEventListener('visibilitychange', cancelHiddenHold)
  unsubscribe = subscribePerks(render)
  document.addEventListener('change', render)
  document.addEventListener('partyOwnershipChanged', render)
  document.addEventListener('multiplayerSessionChanged', render)
  pauseWasRunning = (research || inspectionOwner ? !isMultiplayerActive(gameState) : !gameState.multiplayerSession?.isRemote) && gameState.gamePaused === false
  if (pauseWasRunning) gameState.gamePaused = true
  render()
  if (inspectionOwner) watchInspection()
  viewport.focus()
  focusPerk(perkId)
  return overlay
}

function cancelPerkInteraction() {
  cancelHold()
  clearPendingCue()
  stopPerkResearchAudio()
}
function cancelHiddenHold() {
  if (document.hidden) cancelPerkInteraction()
}

export function closePerkTree() {
  if (!overlay) return
  if (inspectionFrame !== null) window.cancelAnimationFrame(inspectionFrame)
  inspectionFrame = null
  inspectionOwner = null
  renderedViewSignature = null
  document.removeEventListener('change', render)
  document.removeEventListener('partyOwnershipChanged', render)
  document.removeEventListener('multiplayerSessionChanged', render)
  unsubscribe?.(); unsubscribe = null
  connectorObserver?.disconnect(); connectorObserver = null
  cleanupPan?.destroy(); cleanupPan = null
  cleanupViewport?.(); cleanupViewport = null
  window.removeEventListener('blur', cancelPerkInteraction)
  window.removeEventListener('pagehide', closePerkTree)
  document.removeEventListener('visibilitychange', cancelHiddenHold)
  cancelPerkInteraction()
  openTooltip = null
  overlay.remove(); overlay = null
  if (pauseWasRunning) gameState.gamePaused = false
  pauseWasRunning = false
}

export function isPerkTreeOpen() { return Boolean(overlay) }
