// AIA in-game overlay: minimizable, unobtrusive bottom-left panel.
//
// Canonical TODO: FEAT-13b637dcecd34cd18c1e5dcdd363d411 (see specs/aia-player-assistant.md).
//
// The overlay stays open during the game, shows AIA status (including
// explicit locked/offline/no-model states), the bounded commentary history
// and the finite actionable suggestion buttons. Every option is a real
// <button> so keyboard and mobile navigation work without extra scripting.
// Layout lives in styles/aia.css and is positioned inside the game area so
// it never overlaps the sidebar, HUD chrome or touch controls.
//
// This module renders a view model supplied by the controller; it performs
// no game-state reads and no model calls itself.

import { runAiaAction, validateAiaAction } from './aiaActions.js'
import { updateAiaSettings } from './aiaSettings.js'
import { createEconomyReview } from '../ui/policies/economyReview.js'
import { draftProvider } from '../automation/economyDraft.js'

export const AIA_OVERLAY_ID = 'aiaOverlay'
export const AIA_CHIP_ID = 'aiaOverlayChip'
export const AIA_MAX_HISTORY_ENTRIES = 12

const STATUS_TEXT = {
  locked: 'Locked',
  offline: 'Offline',
  'no-model': 'No local model configured',
  paused: 'Paused',
  ready: 'Ready',
  unavailable: 'Unavailable in this session'
}

let lastView = null
let listenersAttached = false
// Single shared economy review instance (specs/economy-draft.md). The dialog
// is only appended to the document when the player explicitly opens it.
let economyReview = null

function ensureEconomyReview() {
  if (!economyReview) economyReview = createEconomyReview()
  return economyReview
}

/**
 * Cancel an open AIA economy draft dialog (recognition and any pending draft
 * request are aborted inside the dialog). No-op when nothing is open.
 * Called by the controller whenever AIA loses availability, hides, resets or
 * closes so no stale dialog or capture can outlive the assistant.
 */
export function dismissAiaEconomyDraft() {
  if (economyReview?.isOpen()) economyReview.dismiss()
}

function ensureOverlay() {
  let overlay = document.getElementById(AIA_OVERLAY_ID)
  if (overlay) return overlay

  overlay = document.createElement('div')
  overlay.id = AIA_OVERLAY_ID
  overlay.className = 'aia-overlay'
  overlay.dataset.testid = 'aia-overlay'
  overlay.setAttribute('role', 'region')
  overlay.setAttribute('aria-label', 'AIA assistant')

  const header = document.createElement('div')
  header.className = 'aia-overlay__header'

  const title = document.createElement('span')
  title.className = 'aia-overlay__title'
  title.textContent = '🤖 AIA Assistant'

  const minimizeButton = document.createElement('button')
  minimizeButton.type = 'button'
  minimizeButton.className = 'aia-overlay__minimize'
  minimizeButton.dataset.testid = 'aia-minimize'
  minimizeButton.textContent = '–'

  const closeButton = document.createElement('button')
  closeButton.type = 'button'
  closeButton.className = 'aia-overlay__close'
  closeButton.dataset.testid = 'aia-close'
  closeButton.setAttribute('aria-label', 'Hide AIA panel')
  closeButton.textContent = '×'

  header.append(title, minimizeButton, closeButton)

  const body = document.createElement('div')
  body.className = 'aia-overlay__body'

  const status = document.createElement('p')
  status.className = 'aia-overlay__status'
  status.dataset.testid = 'aia-status'
  status.setAttribute('aria-live', 'polite')

  const history = document.createElement('div')
  history.className = 'aia-overlay__history'
  history.dataset.testid = 'aia-history'

  const suggestions = document.createElement('div')
  suggestions.className = 'aia-overlay__suggestions'
  suggestions.dataset.testid = 'aia-suggestions'
  suggestions.setAttribute('role', 'group')
  suggestions.setAttribute('aria-label', 'AIA suggestions')

  const actions = document.createElement('div')
  actions.className = 'aia-overlay__actions'

  const askButton = document.createElement('button')
  askButton.type = 'button'
  askButton.className = 'aia-overlay__ask'
  askButton.dataset.testid = 'aia-ask-now'
  askButton.textContent = 'Ask AIA now'

  actions.appendChild(askButton)

  // Explicit, accessible Economy draft entry point. It reuses the existing
  // validated draft dialog (createEconomyReview) and its configured JEV
  // draft-model selection instead of a second draft implementation; the
  // Automation editor path keeps its own instance and stays unchanged.
  const economyEntry = ensureEconomyReview().launch
  economyEntry.classList.remove('policy-btn')
  economyEntry.classList.add('aia-overlay__ask')
  economyEntry.dataset.testid = 'aia-economy-draft'
  economyEntry.setAttribute('aria-label', 'Open economy draft assistant')
  actions.appendChild(economyEntry)

  const footnote = document.createElement('p')
  footnote.className = 'aia-overlay__footnote'
  footnote.dataset.testid = 'aia-footnote'
  footnote.textContent = 'AIA uses only your own economy and service facts. Nothing is sent until you build and power an AI Center and choose a local model.'

  body.append(status, history, suggestions, actions, footnote)
  overlay.append(header, body)
  document.body.appendChild(overlay)
  return overlay
}

function ensureChip() {
  let chip = document.getElementById(AIA_CHIP_ID)
  if (chip) return chip
  chip = document.createElement('button')
  chip.type = 'button'
  chip.id = AIA_CHIP_ID
  chip.className = 'aia-overlay__chip'
  chip.dataset.testid = 'aia-overlay-chip'
  chip.setAttribute('aria-label', 'Open AIA assistant panel')
  chip.textContent = '🤖 AIA'
  document.body.appendChild(chip)
  return chip
}

function attachListeners() {
  if (listenersAttached) return
  listenersAttached = true

  document.addEventListener('click', event => {
    const overlay = document.getElementById(AIA_OVERLAY_ID)
    const chip = document.getElementById(AIA_CHIP_ID)
    if (!overlay && !chip) return

    if (event.target.closest?.(`#${AIA_OVERLAY_ID} .aia-overlay__minimize`)) {
      const nextMinimized = !(lastView?.minimized === true)
      updateAiaSettings({ minimized: nextMinimized })
      if (lastView) renderAiaOverlay({ ...lastView, minimized: nextMinimized })
      return
    }
    if (event.target.closest?.(`#${AIA_OVERLAY_ID} .aia-overlay__close`)) {
      updateAiaSettings({ hidden: true })
      document.dispatchEvent(new CustomEvent('aiaSettingsChanged'))
      // Re-render through the view model so the reopen chip becomes visible.
      if (lastView) renderAiaOverlay({ ...lastView, hidden: true })
      else hideAiaOverlay()
      return
    }
    if (event.target.closest?.(`#${AIA_CHIP_ID}`)) {
      updateAiaSettings({ minimized: false, hidden: false })
      if (lastView) renderAiaOverlay({ ...lastView, minimized: false, hidden: false })
      return
    }

    // A minimized panel expands when its compact header is clicked.
    if (lastView?.minimized && event.target.closest?.(`#${AIA_OVERLAY_ID} .aia-overlay__header`)) {
      updateAiaSettings({ minimized: false })
      renderAiaOverlay({ ...lastView, minimized: false })
      return
    }

    const suggestion = event.target.closest?.('.aia-overlay__suggestion')
    if (suggestion && overlay?.contains(suggestion)) {
      const actionId = suggestion.dataset.aiaAction
      if (!actionId) return
      // Explicit player click: revalidate the current state before running.
      const validation = validateAiaAction(actionId)
      if (!validation.ok) {
        const status = overlay.querySelector('[data-testid="aia-status"]')
        if (status) status.textContent = validation.reason || 'This option is not available right now.'
        return
      }
      runAiaAction(actionId)
      return
    }

    if (event.target.closest?.(`#${AIA_OVERLAY_ID} .aia-overlay__ask`)) {
      document.dispatchEvent(new CustomEvent('aia-request-turn'))
    }
  })
}

function renderHistoryEntry(entry, isLatest) {
  const item = document.createElement('div')
  item.className = 'aia-overlay__entry'
  if (isLatest) item.dataset.testid = 'aia-latest-comment'
  const text = document.createElement('p')
  text.className = 'aia-overlay__entry-text'
  text.textContent = entry.text
  item.appendChild(text)
  return item
}

function renderSuggestions(suggestions) {
  const container = document.createElement('div')
  container.className = 'aia-overlay__suggestion-row'
  for (const suggestion of suggestions || []) {
    const button = document.createElement('button')
    button.type = 'button'
    button.className = 'aia-overlay__suggestion'
    button.dataset.testid = `aia-action-${suggestion.id}`
    button.dataset.aiaAction = suggestion.id
    button.textContent = suggestion.label
    container.appendChild(button)
  }
  return container
}

/**
 * Render (or update) the AIA overlay from a controller view model.
 *
 * @param {object} view
 * @param {boolean} view.visible render at all
 * @param {string} view.status one of STATUS_TEXT keys
 * @param {string|null} view.lockReason explicit locked/offline explanation
 * @param {Array} view.history bounded commentary entries
 * @param {boolean} view.busy a model request is in flight
 * @param {boolean} [view.minimized]
 * @param {boolean} [view.hidden]
 */
export function renderAiaOverlay(view) {
  lastView = view
  attachListeners()
  const overlay = ensureOverlay()
  const chip = ensureChip()

  if (!view.visible) {
    overlay.classList.add('aia-overlay--hidden')
    overlay.setAttribute('aria-hidden', 'true')
    chip.classList.add('aia-overlay__chip--hidden')
    return
  }

  const minimized = view.minimized === true
  const hidden = view.hidden === true
  overlay.classList.toggle('aia-overlay--hidden', hidden)
  overlay.classList.toggle('aia-overlay--minimized', minimized)
  overlay.setAttribute('aria-hidden', hidden ? 'true' : 'false')
  // The compact chip is the only affordance while the panel is fully hidden;
  // a minimized panel keeps its own compact header bar visible.
  chip.classList.toggle('aia-overlay__chip--hidden', !hidden)

  const minimizeButton = overlay.querySelector('.aia-overlay__minimize')
  if (minimizeButton) {
    minimizeButton.setAttribute('aria-expanded', minimized ? 'false' : 'true')
    minimizeButton.setAttribute('aria-label', minimized ? 'Expand AIA panel' : 'Minimize AIA panel')
    minimizeButton.textContent = minimized ? '+' : '–'
  }

  const status = overlay.querySelector('[data-testid="aia-status"]')
  if (status) {
    const label = STATUS_TEXT[view.status] || STATUS_TEXT.ready
    const detail = view.lockReason ? ` — ${view.lockReason}` : ''
    status.textContent = `${label}${detail}${view.busy ? ' — thinking…' : ''}`
    status.dataset.aiaStatus = view.status
  }

  const askButton = overlay.querySelector('[data-testid="aia-ask-now"]')
  if (askButton) {
    askButton.disabled = view.busy === true || !['ready'].includes(view.status)
  }

  // Clear, actionable draft-model status on the entry button. The dialog
  // re-checks the provider on every open and keeps its own send gating.
  const economyEntry = overlay.querySelector('[data-testid="aia-economy-draft"]')
  if (economyEntry) {
    const configured = Boolean(draftProvider())
    const available = !hidden && !minimized && ['ready', 'no-model'].includes(view.status)
    economyEntry.disabled = !available
    if (!available && view.status !== 'paused') dismissAiaEconomyDraft()
    economyEntry.dataset.draftModel = configured ? 'configured' : 'missing'
    economyEntry.title = configured
      ? 'Open the economy draft assistant'
      : 'No economy draft model configured. Open the assistant for setup guidance.'
  }

  const historyRoot = overlay.querySelector('[data-testid="aia-history"]')
  const suggestionsRoot = overlay.querySelector('[data-testid="aia-suggestions"]')
  if (historyRoot && suggestionsRoot) {
    historyRoot.textContent = ''
    suggestionsRoot.textContent = ''
    const entries = Array.isArray(view.history) ? view.history.slice(-AIA_MAX_HISTORY_ENTRIES) : []
    if (entries.length === 0) {
      const empty = document.createElement('p')
      empty.className = 'aia-overlay__empty'
      empty.textContent = view.status === 'ready'
        ? 'No commentary yet. Ask AIA or wait for the next check.'
        : 'AIA will comment here once it is available.'
      historyRoot.appendChild(empty)
    } else {
      // Newest first; suggestion buttons attach to the newest entry.
      for (let index = entries.length - 1; index >= 0; index -= 1) {
        const entry = entries[index]
        historyRoot.appendChild(renderHistoryEntry(entry, index === entries.length - 1))
        if (index === entries.length - 1 && Array.isArray(entry.suggestions) && entry.suggestions.length > 0) {
          suggestionsRoot.appendChild(renderSuggestions(entry.suggestions))
        }
      }
    }
  }
}

/** Hide the overlay without changing persisted settings (e.g. AIA disabled). */
export function hideAiaOverlay() {
  const overlay = document.getElementById(AIA_OVERLAY_ID)
  const chip = document.getElementById(AIA_CHIP_ID)
  if (overlay) {
    overlay.classList.add('aia-overlay--hidden')
    overlay.setAttribute('aria-hidden', 'true')
  }
  if (chip) chip.classList.add('aia-overlay__chip--hidden')
}

/** Remove overlay elements entirely (match reset / tests). */
export function destroyAiaOverlay() {
  dismissAiaEconomyDraft()
  economyReview = null
  document.getElementById(AIA_OVERLAY_ID)?.remove()
  document.getElementById(AIA_CHIP_ID)?.remove()
  lastView = null
}
