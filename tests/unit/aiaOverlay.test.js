import { describe, it, expect, beforeEach, beforeAll, vi } from 'vitest'

import '../setup.js'

const spies = vi.hoisted(() => ({
  runAiaAction: vi.fn(() => ({ ok: true, message: 'done' })),
  validateAiaAction: vi.fn(() => ({ ok: true, reason: null })),
  updateAiaSettings: vi.fn(() => ({}))
}))

vi.mock('../../src/aia/aiaActions.js', () => ({
  runAiaAction: spies.runAiaAction,
  validateAiaAction: spies.validateAiaAction
}))
vi.mock('../../src/aia/aiaSettings.js', () => ({
  updateAiaSettings: spies.updateAiaSettings
}))

const { renderAiaOverlay, hideAiaOverlay, destroyAiaOverlay, dismissAiaEconomyDraft, AIA_OVERLAY_ID, AIA_CHIP_ID } = await import('../../src/aia/aiaOverlay.js')
const { updateJevSettings } = await import('../../src/ai/jevSettings.js')

function baseView(overrides = {}) {
  return {
    visible: true,
    status: 'ready',
    lockReason: null,
    history: [],
    busy: false,
    minimized: false,
    hidden: false,
    ...overrides
  }
}

describe('AIA overlay', () => {
  beforeEach(() => {
    document.body.innerHTML = ''
    spies.runAiaAction.mockClear()
    spies.validateAiaAction.mockClear()
    spies.updateAiaSettings.mockClear()
  })

  beforeAll(() => {
    // jsdom exposes HTMLDialogElement without modal semantics; add the small
    // slice the shared economy review dialog relies on (open flag + close).
    const proto = window.HTMLDialogElement.prototype
    if (typeof proto.showModal !== 'function') {
      proto.showModal = function() { this.open = true }
      proto.close = function() { this.open = false }
    }
  })

  it('[U11450] renders status, empty state and footnote for a ready session', () => {
    renderAiaOverlay(baseView())
    const overlay = document.getElementById(AIA_OVERLAY_ID)
    expect(overlay).toBeTruthy()
    expect(overlay.getAttribute('aria-hidden')).toBe('false')
    const status = overlay.querySelector('[data-testid="aia-status"]')
    expect(status.textContent).toBe('Ready')
    expect(overlay.querySelector('[data-testid="aia-history"]')).toBeTruthy()
    expect(overlay.querySelector('[data-testid="aia-footnote"]').textContent).toMatch(/own economy/)
  })

  it('[U11451] shows an explicit locked state with the reason', () => {
    renderAiaOverlay(baseView({ status: 'locked', lockReason: 'AIA unlocks once you own a completed, powered AI Center.' }))
    const status = document.querySelector('[data-testid="aia-status"]')
    expect(status.dataset.aiaStatus).toBe('locked')
    expect(status.textContent).toMatch(/Locked — AIA unlocks once you own/)
  })

  it('[U11452] shows an explicit offline state', () => {
    renderAiaOverlay(baseView({ status: 'offline', lockReason: 'AIA is offline until the connection returns.' }))
    const status = document.querySelector('[data-testid="aia-status"]')
    expect(status.dataset.aiaStatus).toBe('offline')
    expect(status.textContent).toMatch(/Offline/)
  })

  it('[U11453] renders history entries newest first with suggestion buttons', () => {
    renderAiaOverlay(baseView({
      history: [
        { id: 'e1', text: 'Older commentary.', suggestions: [] },
        { id: 'e2', text: 'Newest commentary.', suggestions: [{ id: 'queue-ore-refinery', label: 'Queue an Ore Refinery' }] }
      ]
    }))
    const latest = document.querySelector('[data-testid="aia-latest-comment"]')
    expect(latest.textContent).toContain('Newest commentary.')
    const entries = document.querySelectorAll('.aia-overlay__entry-text')
    expect(entries[0].textContent).toContain('Newest')
    expect(entries[1].textContent).toContain('Older')
    const suggestion = document.querySelector('[data-testid="aia-action-queue-ore-refinery"]')
    expect(suggestion).toBeTruthy()
    expect(suggestion.tagName).toBe('BUTTON')
  })

  it('[U11454] minimizes to a compact panel and expands again', () => {
    renderAiaOverlay(baseView())
    const overlay = document.getElementById(AIA_OVERLAY_ID)
    overlay.querySelector('[data-testid="aia-minimize"]').click()
    expect(spies.updateAiaSettings).toHaveBeenCalledWith({ minimized: true })
    expect(overlay.classList.contains('aia-overlay--minimized')).toBe(true)

    // Clicking the compact header expands the panel again.
    overlay.querySelector('.aia-overlay__header').dispatchEvent(new MouseEvent('click', { bubbles: true }))
    expect(spies.updateAiaSettings).toHaveBeenCalledWith({ minimized: false })
    expect(overlay.classList.contains('aia-overlay--minimized')).toBe(false)
  })

  it('[U11455] hides to the reopen chip and restores on chip click', () => {
    renderAiaOverlay(baseView())
    document.querySelector('[data-testid="aia-close"]').click()
    expect(spies.updateAiaSettings).toHaveBeenCalledWith({ hidden: true })
    const overlay = document.getElementById(AIA_OVERLAY_ID)
    expect(overlay.classList.contains('aia-overlay--hidden')).toBe(true)
    const chip = document.getElementById(AIA_CHIP_ID)
    expect(chip.classList.contains('aia-overlay__chip--hidden')).toBe(false)

    chip.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    expect(spies.updateAiaSettings).toHaveBeenCalledWith({ minimized: false, hidden: false })
    expect(overlay.classList.contains('aia-overlay--hidden')).toBe(false)
  })

  it('[U11456] runs a suggestion only after an explicit click and revalidates first', () => {
    renderAiaOverlay(baseView({
      history: [{ id: 'e1', text: 'Comment.', suggestions: [{ id: 'focus-gas-station', label: 'Focus own Gas Station' }] }]
    }))
    expect(spies.runAiaAction).not.toHaveBeenCalled()
    document.querySelector('[data-testid="aia-action-focus-gas-station"]').click()
    expect(spies.validateAiaAction).toHaveBeenCalledWith('focus-gas-station')
    expect(spies.runAiaAction).toHaveBeenCalledWith('focus-gas-station')
  })

  it('[U11457] surfaces a revalidation failure in the status line instead of running', () => {
    spies.validateAiaAction.mockReturnValueOnce({ ok: false, reason: 'Not enough funds for a Power Plant ($2000).' })
    renderAiaOverlay(baseView({
      history: [{ id: 'e1', text: 'Comment.', suggestions: [{ id: 'queue-power-plant', label: 'Queue a Power Plant' }] }]
    }))
    document.querySelector('[data-testid="aia-action-queue-power-plant"]').click()
    expect(spies.runAiaAction).not.toHaveBeenCalled()
    expect(document.querySelector('[data-testid="aia-status"]').textContent).toMatch(/Not enough funds/)
  })

  it('[U11458] dispatches the manual ask request through the document event', () => {
    const events = []
    const listener = event => events.push(event.type)
    document.addEventListener('aia-request-turn', listener)
    renderAiaOverlay(baseView())
    document.querySelector('[data-testid="aia-ask-now"]').click()
    expect(events).toContain('aia-request-turn')
    document.removeEventListener('aia-request-turn', listener)
  })

  it('[U11459] disables the ask button while busy or not ready', () => {
    renderAiaOverlay(baseView({ busy: true }))
    expect(document.querySelector('[data-testid="aia-ask-now"]').disabled).toBe(true)
    renderAiaOverlay(baseView({ status: 'locked' }))
    expect(document.querySelector('[data-testid="aia-ask-now"]').disabled).toBe(true)
    renderAiaOverlay(baseView())
    expect(document.querySelector('[data-testid="aia-ask-now"]').disabled).toBe(false)
  })

  it('[U11460] hides and destroys cleanly', () => {
    renderAiaOverlay(baseView())
    hideAiaOverlay()
    expect(document.getElementById(AIA_OVERLAY_ID).classList.contains('aia-overlay--hidden')).toBe(true)
    destroyAiaOverlay()
    expect(document.getElementById(AIA_OVERLAY_ID)).toBeNull()
    expect(document.getElementById(AIA_CHIP_ID)).toBeNull()
  })

  it('[U99987] renders an explicit accessible Economy draft entry beside Ask AIA now', () => {
    renderAiaOverlay(baseView({ busy: true, status: 'ready' }))
    const entry = document.querySelector('[data-testid="aia-economy-draft"]')
    expect(entry).toBeTruthy()
    expect(entry.tagName).toBe('BUTTON')
    expect(entry.textContent).toBe('Economy draft')
    expect(entry.getAttribute('aria-label')).toBe('Open economy draft assistant')
    // The draft is player-driven: it stays usable while AIA is busy.
    expect(entry.disabled).toBe(false)
    const actions = document.querySelector('.aia-overlay__actions')
    expect(actions.querySelectorAll('button')).toHaveLength(2)
    expect(actions.querySelector('[data-testid="aia-ask-now"]')).toBeTruthy()
  })

  it('[U99992] refuses the AIA economy entry while locked, offline or unavailable', () => {
    for (const status of ['locked', 'offline', 'unavailable', 'paused']) {
      renderAiaOverlay(baseView({ status }))
      const entry = document.querySelector('[data-testid="aia-economy-draft"]')
      expect(entry.disabled).toBe(true)
      entry.click()
      expect(document.querySelector('dialog.economy-review')).toBeNull()
    }
  })

  it('[U99988] opens the single shared economy review dialog and refuses duplicates', () => {
    renderAiaOverlay(baseView())
    const entry = document.querySelector('[data-testid="aia-economy-draft"]')
    entry.click()
    const panels = document.querySelectorAll('dialog.economy-review')
    expect(panels).toHaveLength(1)
    expect(panels[0].open).toBe(true)
    expect(panels[0].querySelector('h3')?.textContent).toBe('My economy · draft assistant')
    // A repeated explicit open never stacks a second dialog.
    entry.click()
    expect(document.querySelectorAll('dialog.economy-review')).toHaveLength(1)
    dismissAiaEconomyDraft()
    expect(document.querySelector('dialog.economy-review')).toBeNull()
  })

  it('[U99989] surfaces actionable missing draft model status on the entry and in the dialog', () => {
    renderAiaOverlay(baseView())
    const entry = document.querySelector('[data-testid="aia-economy-draft"]')
    // No draft model is configured in the default fixture.
    expect(entry.dataset.draftModel).toBe('missing')
    expect(entry.title).toMatch(/No economy draft model configured/)
    entry.click()
    const panel = document.querySelector('dialog.economy-review')
    expect(panel.textContent).toContain('Choose an automation editor mapping model in LLM settings')
    const send = [...panel.querySelectorAll('button')].find(button => button.textContent === 'Send for draft')
    expect(send.disabled).toBe(true)
    dismissAiaEconomyDraft()
  })

  it('[U99990] shows configured draft model status once a draft model is selected', () => {
    updateJevSettings({
      endpoint: { provider: 'ollama', baseUrl: 'http://localhost:11434' },
      economicModelPool: [{ provider: 'ollama', model: 'fixture-draft' }],
      draftModelKey: 'ollama:fixture-draft'
    })
    renderAiaOverlay(baseView())
    const entry = document.querySelector('[data-testid="aia-economy-draft"]')
    expect(entry.dataset.draftModel).toBe('configured')
    entry.click()
    const panel = document.querySelector('dialog.economy-review')
    expect(panel.textContent).toContain('http://localhost:11434')
    expect(panel.textContent).toContain('fixture-draft')
    const send = [...panel.querySelectorAll('button')].find(button => button.textContent === 'Send for draft')
    // Provider configured, but nothing typed yet: send stays gated on input.
    expect(send.disabled).toBe(true)
    dismissAiaEconomyDraft()
    updateJevSettings({ draftModelKey: '' })
  })

  it('[U99991] dismissAiaEconomyDraft cancels an open dialog and destroyAiaOverlay clears it', () => {
    renderAiaOverlay(baseView())
    document.querySelector('[data-testid="aia-economy-draft"]').click()
    expect(document.querySelector('dialog.economy-review').open).toBe(true)
    dismissAiaEconomyDraft()
    expect(document.querySelector('dialog.economy-review')).toBeNull()
    // Dismissing again without an open dialog is a safe no-op.
    expect(() => dismissAiaEconomyDraft()).not.toThrow()
    // A full overlay reset (match reset / tests) cancels any open dialog too.
    renderAiaOverlay(baseView())
    document.querySelector('[data-testid="aia-economy-draft"]').click()
    expect(document.querySelector('dialog.economy-review').open).toBe(true)
    destroyAiaOverlay()
    expect(document.querySelector('dialog.economy-review')).toBeNull()
    expect(document.getElementById(AIA_OVERLAY_ID)).toBeNull()
  })
})
