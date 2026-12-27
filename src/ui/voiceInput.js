import { gameState } from '../gameState.js'
import { focusLatestOwnNotification } from './notificationHistory.js'
import { commands, defaults, compileMappings } from '../voice/commandRegistry.js'
import { language } from '../voice/englishCommands.js'
import './voiceInput.css'
import { selectVisibleOwnVoiceType } from '../inputHandler.js'
import { isMultiplayerActive } from '../pwa/liveUpdate.js'
import { isOrdinaryLocalGameScope } from '../game/scopedProductionLedger.js'
import { runOrdinaryServiceAction } from '../voice/ordinaryServiceActions.js'

const storageKey = 'cfb-voice-input-v1'
let recognition = null
let active = false
let status = 'Muted'
let mappings = defaults()
try {
  const saved = JSON.parse(localStorage.getItem(storageKey) || '{}')
  for (const key of Object.keys(mappings)) if (typeof saved[key] === 'string') mappings[key] = saved[key]
} catch { /* Defaults remain available without storage. */ }
const persist = () => { try { localStorage.setItem(storageKey, JSON.stringify(mappings)) } catch { /* private mode */ } }
const available = () => window.SpeechRecognition || window.webkitSpeechRecognition
let badge
let panelStatus
let toggle
let enabled
function report(text) {
  status = text
  if (badge) { badge.textContent = text; badge.hidden = !active && text === 'Muted' }
  if (panelStatus) panelStatus.textContent = text
  if (toggle) toggle.textContent = active ? 'Stop listening' : 'Start listening'
  if (enabled) enabled.checked = active
}
function stop(text = 'Muted') {
  active = false
  const prior = recognition
  recognition = null
  if (prior) { prior.onend = null; prior.onresult = null; prior.onerror = null; prior.onstart = null; prior.abort() }
  report(text)
}
function playable() {
  return gameState.gameStarted && !gameState.gameOver && !gameState.replayMode && !gameState.mapEditMode && !document.hidden
}
function execute(match) {
  if (!playable()) return 'Command unavailable'
  const { command, quantity } = match
  const id = command.id
  const local = !isMultiplayerActive(gameState) && isOrdinaryLocalGameScope(gameState)
  if (command.cheatCode) {
    // Voice cannot type arbitrary text: only the fixed, own-party money codes.
    // The existing dialog applies and validates the ordinary cheat submission.
    const input = document.getElementById('cheat-input')
    const submit = document.getElementById('cheat-submit')
    if (!local || !input || !submit || submit.disabled) return 'Open the local cheat console first'
    input.value = command.cheatCode
    input.dispatchEvent(new Event('input', { bubbles: true }))
    submit.click()
    return command.label
  }
  if (document.body.classList.contains('config-modal-open')) return 'Close settings to use a command'
  if (id === 'open-cheats') {
    if (!local) return 'Cheats unavailable outside local play'
    const button = document.getElementById('cheatMenuBtn')
    if (!button || button.disabled) return 'Cheat console unavailable'
    button.click()
    return command.label
  }
  if (id === 'save') {
    const button = document.getElementById('saveGameBtn')
    if (!button || button.disabled) return 'Save unavailable'
    button.click()
    return 'Save requested'
  }
  if (id.startsWith('return-') || id.startsWith('request-') || id === 'cancel-workshop-service') {
    return runOrdinaryServiceAction(id, gameState, window.debugGetSelectedUnits?.(), window.gameInstance?.units, window.unitCommandsHandler)
  }
  if (id === 'pause' || id === 'resume') {
    if (gameState.gamePaused !== (id === 'pause')) document.getElementById('pauseBtn')?.click()
    return command.label
  }
  if (id === 'focus') return focusLatestOwnNotification(gameState) ? command.label : 'No current own notification to focus'
  if (id === 'research') {
    const chip = document.getElementById('perkStarChip')
    if (!chip || chip.hidden) return 'Research unavailable'
    if (chip.getAttribute('aria-expanded') !== 'true') chip.click()
    const research = document.querySelector('[data-perk-tree="research"]')
    if (!research || research.hidden) return 'Research unavailable'
    research.click()
    return command.label
  }
  if (id === 'map') {
    document.getElementById('mapSettingsBtn')?.click()
    return command.label
  }
  if (command.selectionType) {
    if (gameState.localPlayerDefeated || gameState.isSpectator) return 'Selection unavailable'
    const count = selectVisibleOwnVoiceType(command.selectionType, command.allVisible)
    return count ? 'Selected ' + count + ' visible own unit' + (count === 1 ? '' : 's') : 'No visible matching own units'
  }
  if (id.startsWith('group-')) {
    if (gameState.gamePaused || /INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName)) return 'Group selection unavailable'
    const key = id.slice(-1)
    document.dispatchEvent(new window.KeyboardEvent('keydown', { key, code: 'Digit' + key, bubbles: true }))
    return command.label
  }
  if (gameState.gamePaused) return 'Production unavailable while paused'
  const button = document.querySelector('.production-button[data-' + command.kind + '-type="' + command.type + '"]')
  if (!button || button.classList.contains('disabled') || button.disabled || button.hidden || button.style.display === 'none') return 'Production unavailable'
  if (id.startsWith('build-')) {
    let count = 0
    for (let i = 0; i < quantity; i++) {
      if (button.classList.contains('ready-for-placement') || gameState.buildingPlacementMode) break
      button.dispatchEvent(new CustomEvent('production-button-activate', { detail: { clientY: button.getBoundingClientRect().top + 1 } }))
      count++
    }
    return count ? 'Requested ' + count + ': ' + command.label : 'Place the ready building manually first'
  }
  // Existing context-menu path maintains queue counters, pause and refunds.
  for (let i = 0; i < 80; i++) {
    const counter = button.querySelector('.batch-counter')
    if (!(counter && counter.style.display !== 'none' && Number(counter.textContent) > 0) && !button.classList.contains('ready-for-placement')) break
    button.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }))
  }
  return command.label
}
function begin() {
  const Recognition = available()
  if (!Recognition) { report('Speech recognition unavailable in this browser'); return }
  if (!playable()) { report('Start a game before listening'); return }
  const grammar = compileMappings(mappings)
  if (grammar.errors.length) { report(grammar.errors[0]); return }
  active = true
  const session = new Recognition()
  recognition = session
  session.lang = language
  session.continuous = true
  session.interimResults = false
  session.onstart = () => { if (recognition === session) report('Listening · English') }
  session.onresult = event => {
    if (!active || recognition !== session) return
    if (!playable()) { stop(); return }
    for (let i = event.resultIndex; i < event.results.length; i++) {
      if (!event.results[i].isFinal) continue
      const text = event.results[i][0].transcript
      const match = grammar.match(text)
      report('Listening · ' + (match ? execute(match) : 'Command not recognised'))
    }
  }
  session.onerror = event => stop('Speech recognition stopped: ' + event.error)
  session.onend = () => {
    if (active && recognition === session && playable()) {
      try { session.start() } catch { stop('Listening ended; restart manually') }
    } else stop()
  }
  try { report('Starting microphone…'); session.start() } catch { stop('Microphone could not start') }
}
export function mountVoiceInput(panel) {
  if (panel.querySelector('.voice-input')) return
  const section = document.createElement('section')
  section.className = 'voice-input'
  section.innerHTML = '<h3>Voice Input</h3><p>English only. Uses your browser speech service; microphone permission is required and audio may be processed by that service. Listening is off by default and stops when the game loses visibility.</p><label><input type="checkbox" class="voice-enabled"> Enable voice input</label> <button type="button" class="voice-toggle">Start listening</button><p class="voice-status" role="status"></p><p>Use semicolons for alternatives and {number} for quantity (1–20). Edit any phrase or test typed input without executing it. Local-only cheat commands accept only the listed fixed money codes.</p><div class="voice-grid"><strong>Action</strong><strong>Spoken command</strong></div><p class="voice-errors" role="alert"></p><button type="button" class="voice-reset">Reset to defaults</button><label class="voice-test-label">Test phrase <input class="voice-test" type="text"></label><p class="voice-test-result" role="status"></p>'
  panel.append(section)
  panelStatus = section.querySelector('.voice-status')
  toggle = section.querySelector('.voice-toggle')
  enabled = section.querySelector('.voice-enabled')
  const grid = section.querySelector('.voice-grid')
  const inputs = new Map()
  const refresh = () => {
    section.querySelector('.voice-errors').textContent = compileMappings(mappings).errors.join('; ')
    persist()
  }
  for (const command of commands) {
    const label = document.createElement('label')
    label.textContent = command.label
    const input = document.createElement('input')
    input.id = 'voice-' + command.id
    label.htmlFor = input.id
    input.value = mappings[command.id]
    input.maxLength = 200
    input.addEventListener('input', () => { stop(); mappings[command.id] = input.value; refresh() })
    inputs.set(command.id, input)
    grid.append(label, input)
  }
  toggle.addEventListener('click', () => active ? stop() : begin())
  enabled.addEventListener('change', () => enabled.checked ? begin() : stop())
  section.querySelector('.voice-reset').onclick = () => { stop(); mappings = defaults(); for (const [id, input] of inputs) input.value = mappings[id]; refresh() }
  section.querySelector('.voice-test').addEventListener('input', event => {
    const grammar = compileMappings(mappings)
    const match = grammar.errors.length ? null : grammar.match(event.target.value)
    section.querySelector('.voice-test-result').textContent = match ? match.command.label + (match.command.id.startsWith('build-') ? ' × ' + match.quantity : '') : 'No unambiguous command'
  })
  badge = document.createElement('button')
  badge.type = 'button'
  badge.className = 'voice-badge'
  badge.title = 'Stop voice input'
  badge.onclick = () => stop()
  document.body.append(badge)
  document.addEventListener('visibilitychange', () => { if (document.hidden) stop() })
  window.addEventListener('pagehide', () => stop())
  window.addEventListener('blur', () => stop())
  window.setInterval(() => { if (active && !playable()) stop() }, 1000)
  report(status)
  refresh()
}
