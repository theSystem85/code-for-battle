import { isResumableGuestActive, isResumableHostActive, leaveResumableGuest, reissueResumableHostSeat, resumableFeatureEnabled, resumableHostView, updateResumableHostStatus } from '../network/resumableGameRuntime.js'
import { renderResumableLobbyPanel } from './resumableLobbyPanel.js'
import {
  listPartyStates,
  generateInviteForParty,
  ensureInviteShortCode,
  getHostInviteStatus,
  setHostInviteStatus,
  observePartyOwnershipChange,
  updateHostPartyAlias,
  setHostPartyAutomationMode,
  isHost
} from '../network/multiplayerStore.js'
import { watchHostInvite, kickPlayer } from '../network/webrtcSession.js'
import { buildInviteUrl, describeInviteReachability, classifyInviteInput, parseInviteInput } from '../network/invites.js'
import { formatShortCode } from '../network/inviteCodes.js'
import { fetchInviteTokenForCode } from '../network/signalling.js'
import { uiText } from './uiText.js'
import { showHostNotification } from '../network/hostNotifications.js'
import { gameState } from '../gameState.js'
import { observeMultiplayerSession } from '../network/multiplayerSessionEvents.js'
import { createQRCodeCanvas } from './qrCode.js'
import {
  applyDisplayOnlyJevSelection,
  buildPartyControllerOptions,
  clearJevSelection,
  formatPartyControllerStatus,
  getPartyControllerSelectValue,
  isJevControllerValue,
  parseJevControllerValue,
  PARTY_CONTROLLER_VALUE
} from './jevPartyControllerPicker.js'
import { getStoredItem, removeStoredItem, setStoredItem } from '../storage/indexedDbStorage.js'
import { isEffectivelyOffline } from '../pwa/offlineState.js'
import { getOpenHostListing, setOpenHostListing, subscribeOpenHostListing } from '../network/openHostListing.js'
import { presenceSnapshotFromState } from '../network/presenceClient.js'
import { bindMultiplayerTurnTip, initMultiplayerPresenceUi, notifyPresenceChange } from './multiplayerPresenceUi.js'

const PARTY_LIST_ID = 'multiplayerPartyList'
const PLAYER_ALIAS_STORAGE_KEY = 'rts-player-alias'
const PARTY_DISPLAY_NAMES = {
  player1: 'Green',
  player2: 'Red',
  player3: 'Blue',
  player4: 'Yellow'
}

const HOST_CONTROL_BUTTONS = [
  { id: 'pauseBtn', label: 'Start/Pause' },
  { id: 'cheatMenuBtn', label: 'Cheat Console' }
]

let partyListContainer = null
let sessionObserverCleanup = null
let partyOwnershipCleanup = null
let reconnectTimerHandle = null
let lastDefeatedPlayersSignature = ''
let llmModelPoolListenerBound = false
let jevModelPoolListenerBound = false

/**
 * Get the stored player alias from IndexedDB
 * @returns {string} The stored alias or empty string
 */
export function getStoredPlayerAlias() {
  try {
    return getStoredItem(PLAYER_ALIAS_STORAGE_KEY) || ''
  } catch (e) {
    window.logger.warn('Failed to read player alias from IndexedDB:', e)
    return ''
  }
}

/**
 * Save the player alias to IndexedDB
 * @param {string} alias - The alias to save
 */
export function setStoredPlayerAlias(alias) {
  try {
    if (alias && alias.trim()) {
      setStoredItem(PLAYER_ALIAS_STORAGE_KEY, alias.trim())
    } else {
      removeStoredItem(PLAYER_ALIAS_STORAGE_KEY)
    }
  } catch (e) {
    window.logger.warn('Failed to save player alias to IndexedDB:', e)
  }
}

/**
 * Setup alias input synchronization
 */
function setupAliasInput() {
  const aliasInput = document.getElementById('playerAliasInput')
  const remoteAliasInput = document.getElementById('remoteAliasInput')

  if (!aliasInput) {
    return
  }

  // Load stored alias on init
  const storedAlias = getStoredPlayerAlias()
  if (storedAlias) {
    aliasInput.value = storedAlias
  }

  // Ensure the host alias is reflected in multiplayer party state immediately on load
  updateHostPartyAlias(aliasInput.value)

  // Save on change and sync to remote input
  aliasInput.addEventListener('input', (e) => {
    const value = e.target.value
    setStoredPlayerAlias(value)
    updateHostPartyAlias(value)

    // Sync to remote join modal input if exists
    if (remoteAliasInput) {
      remoteAliasInput.value = value
    }
  })

  // Also save on blur
  aliasInput.addEventListener('blur', (e) => {
    const value = e.target.value
    setStoredPlayerAlias(value)
    updateHostPartyAlias(value)
  })
}

function applyJoinInviteCopy(input) {
  const labelText = uiText('multiplayer.joinLabel')
  const label = input?.labels?.[0] || input?.nextElementSibling
  if (label) {
    label.textContent = labelText
  }
  if (!input) {
    return
  }
  input.placeholder = labelText
  input.setAttribute('aria-label', labelText)
  input.title = uiText('multiplayer.joinHint')
}

/**
 * Setup the join input. A full invite URL or the bare invite code both work.
 */
function setupJoinInviteLinkInput() {
  const input = document.getElementById('inviteLinkInput')
  const button = document.getElementById('joinInviteLinkBtn')
  const status = document.getElementById('joinInviteLinkStatus')

  if (!input || !button) {
    return
  }

  applyJoinInviteCopy(input)

  const showStatus = (message, isError = false, isSuccess = false) => {
    if (status) {
      status.textContent = message
      status.classList.toggle('error', isError)
      status.classList.toggle('success', isSuccess)
    }
  }

  const clearStatus = () => {
    if (status) {
      status.textContent = ''
      status.classList.remove('error', 'success')
    }
  }

  const handleJoin = async() => {
    if (isEffectivelyOffline()) {
      showStatus(uiText('offline.multiplayerDisabled'), true)
      return
    }
    const parsed = classifyInviteInput(input.value)
    if (!parsed) {
      showStatus(uiText('multiplayer.joinInvalid'), true)
      return
    }

    let token = parsed.kind === 'token' ? parsed.token : null
    if (parsed.kind === 'short') {
      showStatus(uiText('multiplayer.joinConnecting'), false, false)
      try {
        token = await fetchInviteTokenForCode(parsed.code)
      } catch (err) {
        window.logger.warn('Invite code lookup failed:', err)
        token = null
      }
      if (!token) {
        showStatus(uiText('multiplayer.joinNotFound'), true)
        return
      }
    }

    // Clear the input
    input.value = ''
    clearStatus()

    // Navigate to the URL with the invite token
    // This will trigger the remoteInviteLanding flow
    const baseUrl = window.location.origin + window.location.pathname
    const inviteUrl = `${baseUrl}?invite=${encodeURIComponent(token)}`

    showStatus(uiText('multiplayer.joinConnecting'), false, false)

    // Use location.href to navigate (this will reload the page with the invite token)
    window.location.href = inviteUrl
  }

  // Handle button click
  button.addEventListener('click', handleJoin)

  // Handle Enter key in input
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault()
      handleJoin()
    }
  })

  // Clear status when user starts typing
  input.addEventListener('input', () => {
    clearStatus()
  })
}

// QR Scanner state
let qrScannerModal = null
let qrScannerStream = null
let qrScannerAnimationId = null

/**
 * Check if the BarcodeDetector API supports QR codes
 * @returns {Promise<boolean>}
 */
async function isQrScannerSupported() {
  if (!('BarcodeDetector' in window)) {
    return false
  }

  try {
    const formats = await BarcodeDetector.getSupportedFormats()
    return formats.includes('qr_code')
  } catch {
    return false
  }
}

/**
 * Get or create the QR scanner modal element
 * @returns {HTMLElement}
 */
function getOrCreateQrScannerModal() {
  if (qrScannerModal && document.body.contains(qrScannerModal)) {
    return qrScannerModal
  }

  qrScannerModal = document.createElement('div')
  qrScannerModal.className = 'qr-scanner-modal'
  qrScannerModal.setAttribute('aria-hidden', 'true')
  qrScannerModal.setAttribute('role', 'dialog')
  qrScannerModal.setAttribute('aria-modal', 'true')
  qrScannerModal.setAttribute('aria-labelledby', 'qr-scanner-title')

  qrScannerModal.innerHTML = `
    <div class="qr-scanner-modal__backdrop"></div>
    <div class="qr-scanner-modal__dialog">
      <div class="qr-scanner-modal__header">
        <h3 id="qr-scanner-title" class="qr-scanner-modal__title">Scan QR Code</h3>
        <button type="button" class="qr-scanner-modal__close" aria-label="Close">&times;</button>
      </div>
      <div class="qr-scanner-modal__body">
        <div class="qr-scanner-modal__video-container">
          <video class="qr-scanner-modal__video" autoplay playsinline muted></video>
          <div class="qr-scanner-modal__overlay">
            <div class="qr-scanner-modal__frame"></div>
          </div>
        </div>
        <p class="qr-scanner-modal__status">Point your camera at a QR code</p>
      </div>
    </div>
  `

  // Add event listeners
  const backdrop = qrScannerModal.querySelector('.qr-scanner-modal__backdrop')
  const closeBtn = qrScannerModal.querySelector('.qr-scanner-modal__close')

  backdrop.addEventListener('click', stopQrScanner)
  closeBtn.addEventListener('click', stopQrScanner)

  // Close on Escape key
  qrScannerModal.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      stopQrScanner()
    }
  })

  document.body.appendChild(qrScannerModal)
  return qrScannerModal
}

/**
 * Update the QR scanner status message
 * @param {string} message
 * @param {boolean} isError
 * @param {boolean} isSuccess
 */
function updateQrScannerStatus(message, isError = false, isSuccess = false) {
  const modal = getOrCreateQrScannerModal()
  const status = modal.querySelector('.qr-scanner-modal__status')
  if (status) {
    status.textContent = message
    status.classList.toggle('error', isError)
    status.classList.toggle('success', isSuccess)
  }
}

/**
 * Start the QR scanner
 */
async function startQrScanner() {
  const modal = getOrCreateQrScannerModal()
  const video = modal.querySelector('.qr-scanner-modal__video')

  // Show modal
  modal.classList.add('visible')
  modal.setAttribute('aria-hidden', 'false')

  // Focus close button for accessibility
  const closeBtn = modal.querySelector('.qr-scanner-modal__close')
  closeBtn.focus()

  updateQrScannerStatus('Requesting camera access...')

  try {
    // Request camera access
    qrScannerStream = await navigator.mediaDevices.getUserMedia({
      video: {
        facingMode: 'environment', // Prefer back camera on mobile
        width: { ideal: 640 },
        height: { ideal: 640 }
      }
    })

    video.srcObject = qrScannerStream
    await video.play()

    updateQrScannerStatus('Point your camera at a QR code')

    // Create barcode detector
    const barcodeDetector = new BarcodeDetector({
      formats: ['qr_code']
    })

    // Start scanning loop
    const scanFrame = async() => {
      if (!qrScannerStream || video.readyState !== video.HAVE_ENOUGH_DATA) {
        qrScannerAnimationId = requestAnimationFrame(scanFrame)
        return
      }

      try {
        const barcodes = await barcodeDetector.detect(video)

        if (barcodes.length > 0) {
          const qrValue = barcodes[0].rawValue
          const token = parseInviteInput(qrValue)

          if (token) {
            updateQrScannerStatus('QR code detected! Connecting...', false, true)

            // Stop scanner and navigate
            stopQrScanner()

            // Navigate to the invite URL
            const baseUrl = window.location.origin + window.location.pathname
            const inviteUrl = `${baseUrl}?invite=${encodeURIComponent(token)}`
            window.location.href = inviteUrl
            return
          }
        }
      } catch (err) {
        // Detection failed, continue scanning
        window.logger.warn('QR detection error:', err)
      }

      qrScannerAnimationId = requestAnimationFrame(scanFrame)
    }

    qrScannerAnimationId = requestAnimationFrame(scanFrame)

  } catch (err) {
    window.logger.warn('Camera access failed:', err)

    if (err.name === 'NotAllowedError') {
      updateQrScannerStatus('Camera access denied. Please allow camera access.', true)
    } else if (err.name === 'NotFoundError') {
      updateQrScannerStatus('No camera found on this device.', true)
    } else {
      updateQrScannerStatus('Failed to access camera. Try again.', true)
    }
  }
}

/**
 * Stop the QR scanner and clean up
 */
function stopQrScanner() {
  // Stop animation loop
  if (qrScannerAnimationId) {
    cancelAnimationFrame(qrScannerAnimationId)
    qrScannerAnimationId = null
  }

  // Stop camera stream
  if (qrScannerStream) {
    qrScannerStream.getTracks().forEach(track => track.stop())
    qrScannerStream = null
  }

  // Hide modal
  if (qrScannerModal) {
    const video = qrScannerModal.querySelector('.qr-scanner-modal__video')
    if (video) {
      video.srcObject = null
    }
    qrScannerModal.classList.remove('visible')
    qrScannerModal.setAttribute('aria-hidden', 'true')
  }
}

/**
 * Setup the QR scanner button
 */
async function setupQrScanner() {
  const scanBtn = document.getElementById('scanQrBtn')

  if (!scanBtn) {
    return
  }

  // Check if QR scanning is supported
  const supported = await isQrScannerSupported()

  if (!supported) {
    // Hide button if not supported
    scanBtn.style.display = 'none'
    return
  }

  // Handle button click
  scanBtn.addEventListener('click', async() => {
    await startQrScanner()
  })
}

export function initSidebarMultiplayer() {
  if (resumableFeatureEnabled()) document.addEventListener('cfb-resumable-status', refreshSidebarMultiplayer)
  partyListContainer = document.getElementById(PARTY_LIST_ID)
  lastDefeatedPlayersSignature = getDefeatedPlayersSignature()
  refreshSidebarMultiplayer()
  setupHostControlWatcher()
  setupPartyOwnershipWatcher()
  setupAliasInput()
  setupJoinInviteLinkInput()
  setupQrScanner()
  setupOpenHostListing()
  initMultiplayerPresenceUi()
  if (!llmModelPoolListenerBound && typeof document !== 'undefined') {
    document.addEventListener('llmModelPoolChanged', () => {
      refreshSidebarMultiplayer()
    })
    llmModelPoolListenerBound = true
  }
  if (!jevModelPoolListenerBound && typeof document !== 'undefined') {
    document.addEventListener('jevModelPoolChanged', () => {
      refreshSidebarMultiplayer()
    })
    jevModelPoolListenerBound = true
  }
  // Note: Host polling is started only when user clicks "Invite" button (handleInviteClick)
  // This prevents unnecessary polling before a user actively shares an invite link

  if (!reconnectTimerHandle) {
    reconnectTimerHandle = setInterval(() => {
      const hasUnresponsive = listPartyStates().some(party => party.unresponsiveSince)
      const defeatedPlayersSignature = getDefeatedPlayersSignature()
      const defeatedPlayersChanged = defeatedPlayersSignature !== lastDefeatedPlayersSignature

      if (hasUnresponsive || defeatedPlayersChanged) {
        lastDefeatedPlayersSignature = defeatedPlayersSignature
        refreshSidebarMultiplayer()
      }
    }, 1000)
  }
}

function getDefeatedPlayersSignature() {
  if (!gameState.defeatedPlayers) {
    return ''
  }

  const defeatedPlayers = gameState.defeatedPlayers instanceof Set
    ? Array.from(gameState.defeatedPlayers)
    : Array.isArray(gameState.defeatedPlayers)
      ? gameState.defeatedPlayers
      : []

  return defeatedPlayers.slice().sort().join('|')
}

export function refreshSidebarMultiplayer() {
  if (!partyListContainer) {
    return
  }

  partyListContainer.innerHTML = ''
  const partyStates = listPartyStates()
  partyStates.forEach((partyState) => {
    partyListContainer.appendChild(createPartyRow(partyState))
  })
  if (resumableFeatureEnabled()) {
    const view = resumableHostView()
    if (view?.status) {
      const panel = document.createElement('div')
      renderResumableLobbyPanel(panel, { status: view.status, coordinator: view.coordinator, onUpdate: updateResumableHostStatus, onError: showHostNotification, confirmRelease: partyId => window.confirm(`Release the reserved seat ${partyId} and return it to AI control?`) })
      for (const seat of view.status.seats.filter(item => !item.released)) {
        const invite = view.invitations.find(item => item.partyId === seat.partyId)
        const button = document.createElement('button')
        button.type = 'button'
        button.textContent = `Copy ${seat.partyId} invitation`
        button.addEventListener('click', async() => {
          try {
            const url = invite?.url || new URL(`/?resume=${view.status.locator}&party=${seat.partyId}`, window.location.origin).href
            await tryCopyToClipboard(url)
            showHostNotification('Private invitation copied')
          } catch { showHostNotification('Could not copy invitation') }
        })
        const reissue = document.createElement('button')
        reissue.type = 'button'
        reissue.textContent = `Reissue ${seat.partyId}`
        reissue.disabled = view.status.state !== 'waiting'
        reissue.addEventListener('click', async() => {
          if (!window.confirm('Replace this seat’s current authorization with a new one-time invitation?')) return
          try { const replacement = await reissueResumableHostSeat(seat.partyId); await tryCopyToClipboard(replacement.url) } catch { showHostNotification('Private invitation could not be reissued') }
        })
        panel.append(button, reissue)
      }
      partyListContainer.append(panel)
    } else if (isResumableGuestActive()) {
      const leave = document.createElement('button')
      leave.type = 'button'
      leave.textContent = 'Leave saved match'
      leave.addEventListener('click', () => { if (window.confirm('Leave this saved match? Your seat remains reserved.')) void leaveResumableGuest().catch(() => showHostNotification('Could not leave the private session')) })
      partyListContainer.append(leave)
    }
  }
}

function setupPartyOwnershipWatcher() {
  if (partyOwnershipCleanup) {
    partyOwnershipCleanup()
  }
  partyOwnershipCleanup = observePartyOwnershipChange(() => {
    // Refresh the entire party list when any party ownership changes
    refreshSidebarMultiplayer()
  })
}

function setupHostControlWatcher() {
  if (sessionObserverCleanup) {
    sessionObserverCleanup()
  }
  updateHostControlAccessibility(gameState.multiplayerSession)
  sessionObserverCleanup = observeMultiplayerSession((event) => {
    updateHostControlAccessibility(event?.detail)
  })
}

function isLocalClientSession(session = {}) {
  return Boolean(session.isRemote && session.localRole === 'client')
}

function updateHostControlAccessibility(session) {
  HOST_CONTROL_BUTTONS.forEach(({ id, label }) => {
    const button = document.getElementById(id)
    if (!button) {
      return
    }

    if (!button.dataset.originalTitle) {
      button.dataset.originalTitle = button.title || ''
    }

    if (isLocalClientSession(session)) {
      button.disabled = true
      button.classList.add('multiplayer-locked')
      const fallbackTitle = button.dataset.originalTitle || label
      button.title = `${fallbackTitle || label} (host only)`
      button.setAttribute('aria-label', `${label} (host only)`)
      button.dataset.remoteLocked = 'true'
      if (!button.dataset.originalDisplay) {
        button.dataset.originalDisplay = button.style.display || ''
      }
      button.style.display = 'none'
    } else {
      button.disabled = false
      button.classList.remove('multiplayer-locked')
      button.title = button.dataset.originalTitle || label
      button.removeAttribute('aria-label')
      delete button.dataset.remoteLocked
      if (button.dataset.originalDisplay !== undefined) {
        button.style.display = button.dataset.originalDisplay
        delete button.dataset.originalDisplay
      } else {
        button.style.display = ''
      }
    }
  })
}

function getLocalPartyId() {
  return gameState.humanPlayer === 'player' ? 'player1' : gameState.humanPlayer
}

function createPartyRow(partyState) {
  const row = document.createElement('div')
  row.className = 'multiplayer-party-row'
  row.dataset.testid = `multiplayer-party-row-${partyState.partyId}`

  const info = document.createElement('div')
  info.className = 'multiplayer-party-info'

  const dot = document.createElement('span')
  dot.className = 'multiplayer-party-dot'
  dot.style.backgroundColor = partyState.color || '#999'
  dot.style.color = getPartyBadgeTextColor(partyState.color)
  dot.textContent = partyState.owner
  dot.title = getPartyDisplayName(partyState.partyId, partyState.color)
  dot.dataset.testid = `multiplayer-party-label-${partyState.partyId}`
  info.appendChild(dot)

  const controls = document.createElement('div')
  controls.className = 'multiplayer-party-controls'

  const status = document.createElement('span')
  status.className = 'multiplayer-party-status'
  status.setAttribute('aria-live', 'polite')
  status.dataset.testid = `multiplayer-party-status-${partyState.partyId}`

  const localPartyId = getLocalPartyId()
  const isLocalHostParty = partyState.partyId === localPartyId
  const isHumanConnected = !partyState.aiActive && !isLocalHostParty
  const canManageLocalHostParty = isLocalHostParty && isHost()

  if (isHumanConnected) {
    // Human player is connected - show empty status and kick button
    status.textContent = ''
    controls.appendChild(status)

    const kickButton = document.createElement('button')
    kickButton.type = 'button'
    kickButton.className = 'multiplayer-invite-button multiplayer-kick-button'
    kickButton.textContent = 'Kick'
    kickButton.dataset.testid = `multiplayer-kick-${partyState.partyId}`
    kickButton.addEventListener('click', () => handleKickClick(partyState, kickButton))
    controls.appendChild(kickButton)
  } else {
    updateStatusText(status, partyState)
    controls.appendChild(status)

    if (canManageLocalHostParty) {
      controls.appendChild(createPartyControlSelect(partyState, { includeManual: true }))
      appendJevControllerStatus(controls, partyState)
    } else {
      const isAiParty = partyState.aiActive !== false && partyState.partyId !== localPartyId
      if (isAiParty) {
        controls.appendChild(createPartyControlSelect(partyState, { includeManual: false }))
        appendJevControllerStatus(controls, partyState)
      }
    }

    if (!isLocalHostParty) {
      const inviteButton = document.createElement('button')
      inviteButton.type = 'button'
      inviteButton.className = 'multiplayer-invite-button'
      inviteButton.dataset.testid = `multiplayer-invite-${partyState.partyId}`
      updateInviteButtonState(inviteButton, partyState)
      inviteButton.addEventListener('click', () => handleInviteClick(partyState, inviteButton, status))

      controls.appendChild(inviteButton)
    }
  }

  row.append(info, controls)
  return row
}

function parseRgbChannels(color) {
  if (typeof color !== 'string') return null
  const value = color.trim().toLowerCase()
  const shortHex = /^#([0-9a-f]{3})$/i.exec(value)
  if (shortHex) {
    const [, hex] = shortHex
    return {
      r: parseInt(hex[0] + hex[0], 16),
      g: parseInt(hex[1] + hex[1], 16),
      b: parseInt(hex[2] + hex[2], 16)
    }
  }

  const fullHex = /^#([0-9a-f]{6})$/i.exec(value)
  if (fullHex) {
    const [, hex] = fullHex
    return {
      r: parseInt(hex.slice(0, 2), 16),
      g: parseInt(hex.slice(2, 4), 16),
      b: parseInt(hex.slice(4, 6), 16)
    }
  }

  const rgb = /^rgb\(\s*(\d{1,3})\s*[,\s]\s*(\d{1,3})\s*[,\s]\s*(\d{1,3})\s*\)$/i.exec(value)
  if (!rgb) return null
  return {
    r: Math.min(255, Number.parseInt(rgb[1], 10)),
    g: Math.min(255, Number.parseInt(rgb[2], 10)),
    b: Math.min(255, Number.parseInt(rgb[3], 10))
  }
}

function getPartyBadgeTextColor(color) {
  if (typeof color === 'string' && color.trim().toLowerCase().includes('yellow')) {
    return '#111'
  }
  const normalizedColor = typeof color === 'string' ? color.trim().toLowerCase() : ''
  if (normalizedColor.includes('green')) {
    return '#111'
  }
  if (normalizedColor === '#00ff00' || normalizedColor === '#0f0' || normalizedColor === 'rgb(0,255,0)') {
    return '#111'
  }
  const channels = parseRgbChannels(color)
  if (!channels) return '#fff'
  const brightness = (channels.r * 299 + channels.g * 587 + channels.b * 114) / 1000
  return brightness >= 160 ? '#111' : '#fff'
}


function appendJevControllerStatus(controls, partyState) {
  const jevStatus = document.createElement('span')
  jevStatus.className = 'multiplayer-party-jev-status'
  jevStatus.dataset.testid = `multiplayer-party-jev-status-${partyState.partyId}`
  const label = formatPartyControllerStatus(partyState)
  jevStatus.textContent = label
  jevStatus.hidden = !label
  if (label) {
    controls.appendChild(jevStatus)
  }
}

function createPartyControlSelect(partyState, { includeManual = false } = {}) {
  const select = document.createElement('select')
  select.className = 'multiplayer-llm-toggle'
  select.dataset.testid = `multiplayer-llm-select-${partyState.partyId}`

  buildPartyControllerOptions({ includeManual }).forEach(optionMeta => {
    const option = document.createElement('option')
    option.value = optionMeta.value
    option.textContent = optionMeta.label
    select.appendChild(option)
  })

  const selected = getPartyControllerSelectValue(partyState, { includeManual })
  select.value = Array.from(select.options).some(opt => opt.value === selected) ? selected : PARTY_CONTROLLER_VALUE.NATIVE

  select.addEventListener('change', () => {
    const ps = gameState.partyStates?.find(p => p.partyId === partyState.partyId)
    if (!ps) return

    if (includeManual && select.value === PARTY_CONTROLLER_VALUE.MANUAL) {
      clearJevSelection(ps)
      setHostPartyAutomationMode('manual')
      refreshSidebarMultiplayer()
      return
    }

    if (isJevControllerValue(select.value)) {
      const modelKey = parseJevControllerValue(select.value)
      applyDisplayOnlyJevSelection(ps, modelKey)
      if (ps.aiActive !== false) {
        ps.llmControlled = false
        ps.llmModelKey = null
      }
      refreshSidebarMultiplayer()
      return
    }

    clearJevSelection(ps)

    if (includeManual && select.value === PARTY_CONTROLLER_VALUE.NATIVE) {
      setHostPartyAutomationMode('local')
      refreshSidebarMultiplayer()
      return
    }

    if (includeManual) {
      setHostPartyAutomationMode('llm', select.value)
      refreshSidebarMultiplayer()
      return
    }

    if (select.value === PARTY_CONTROLLER_VALUE.NATIVE) {
      ps.llmControlled = false
      ps.llmModelKey = null
    } else {
      ps.llmControlled = true
      ps.llmModelKey = select.value
    }
    refreshSidebarMultiplayer()
  })

  return select
}

function getPartyDisplayName(partyId, color) {
  return PARTY_DISPLAY_NAMES[partyId] || color || 'Party'
}

function formatStatusText(statusKey, partyState) {
  const isDefeated = (gameState.defeatedPlayers instanceof Set && gameState.defeatedPlayers.has(partyState.partyId))
    || (Array.isArray(gameState.defeatedPlayers) && gameState.defeatedPlayers.includes(partyState.partyId))
  if (isDefeated) {
    return ''
  }

  if (partyState.unresponsiveSince) {
    const elapsedSeconds = Math.max(0, Math.floor((Date.now() - partyState.unresponsiveSince) / 1000))
    const minutes = Math.floor(elapsedSeconds / 60).toString().padStart(2, '0')
    const seconds = (elapsedSeconds % 60).toString().padStart(2, '0')
    return `Reconnecting ${minutes}:${seconds}`
  }

  switch (statusKey) {
    case 'error':
      return 'Invite failed'
    default: {
      return partyState.aiActive ? '' : 'Available'
    }
  }
}

function updateStatusText(element, partyState) {
  const currentStatus = getHostInviteStatus(partyState.partyId)
  const isDefeated = (gameState.defeatedPlayers instanceof Set && gameState.defeatedPlayers.has(partyState.partyId))
    || (Array.isArray(gameState.defeatedPlayers) && gameState.defeatedPlayers.includes(partyState.partyId))
  element.textContent = formatStatusText(currentStatus, partyState)
  element.classList.toggle('defeated', isDefeated)
  element.dataset.status = currentStatus
}

function formatInviteButtonText(statusKey, partyState) {
  const isDefeated = (gameState.defeatedPlayers instanceof Set && gameState.defeatedPlayers.has(partyState.partyId))
    || (Array.isArray(gameState.defeatedPlayers) && gameState.defeatedPlayers.includes(partyState.partyId))
  if (isDefeated) return 'Defeated'
  if (statusKey === 'generating') return 'Generating…'
  if (statusKey === 'copied') return 'Copied!'
  return 'Invite'
}

function updateInviteButtonState(button, partyState) {
  if (!button) return
  const currentStatus = getHostInviteStatus(partyState.partyId)
  button.textContent = formatInviteButtonText(currentStatus, partyState)
  const isDefeated = (gameState.defeatedPlayers instanceof Set && gameState.defeatedPlayers.has(partyState.partyId))
    || (Array.isArray(gameState.defeatedPlayers) && gameState.defeatedPlayers.includes(partyState.partyId))
  button.disabled = isDefeated || currentStatus === 'generating'
}

async function handleInviteClick(partyState, button, status) {
  if (isResumableHostActive()) { showHostNotification('Use the private saved-match invitation controls.'); return }
  // If invite already exists, show the QR modal immediately
  if (partyState.inviteToken) {
    if (!partyState.shortCode) {
      partyState.shortCode = await ensureInviteShortCode(partyState.partyId)
    }
    const inviteUrl = buildInviteUrl(partyState.inviteToken)
    watchHostInvite({ partyId: partyState.partyId, inviteToken: partyState.inviteToken })
    await tryCopyToClipboard(inviteUrl)
    showHostNotification('Invite link copied to clipboard')
    showQRCodeModal(partyState, inviteUrl)
    return
  }

  button.disabled = true
  button.textContent = 'Generating…'
  status.classList.remove('success')
  setHostInviteStatus(partyState.partyId, 'generating')
  updateStatusText(status, partyState)

  try {
    const { url } = await generateInviteForParty(partyState.partyId)
    watchHostInvite({ partyId: partyState.partyId, inviteToken: partyState.inviteToken })
    status.classList.add('success')
    await tryCopyToClipboard(url)
    showHostNotification('Invite link copied to clipboard')
    button.title = url
    setHostInviteStatus(partyState.partyId, 'copied')
    updateStatusText(status, partyState)
    updateInviteButtonState(button, partyState)
    // Show QR code modal after generating invite
    showQRCodeModal(partyState, url)
  } catch (error) {
    setHostInviteStatus(partyState.partyId, 'error')
    status.classList.remove('success')
    updateStatusText(status, partyState)
    showHostNotification(`Invite creation failed: ${error?.message || 'unknown error'}`)
  } finally {
    updateInviteButtonState(button, partyState)
    setTimeout(() => {
      setHostInviteStatus(partyState.partyId, 'idle')
      updateStatusText(status, partyState)
      updateInviteButtonState(button, partyState)
      status.classList.remove('success')
    }, 2500)
  }
}

function handleKickClick(partyState, button) {
  button.disabled = true
  button.textContent = 'Kicking…'

  // kickPlayer is now async
  kickPlayer(partyState.partyId).then(success => {
    if (!success) {
      showHostNotification(`Failed to kick player from ${partyState.partyId}`)
      button.disabled = false
      button.textContent = 'Kick'
    }
    // If successful, the ownership change event will refresh the sidebar
  }).catch(err => {
    window.logger.warn('Kick failed:', err)
    showHostNotification(`Failed to kick player from ${partyState.partyId}`)
    button.disabled = false
    button.textContent = 'Kick'
  })
}

async function tryCopyToClipboard(text) {
  if (navigator?.clipboard && typeof navigator.clipboard.writeText === 'function') {
    try {
      await navigator.clipboard.writeText(text)
      return true
    } catch (err) {
      window.logger.warn('Clipboard write failed:', err)
    }
  }
  return false
}

// Store reference to QR modal element
let qrModal = null

/**
 * Get or create the QR code modal element
 * @returns {HTMLElement} The modal element
 */
function getOrCreateQRModal() {
  if (qrModal && document.body.contains(qrModal)) {
    return qrModal
  }

  // Create modal structure
  qrModal = document.createElement('div')
  qrModal.className = 'multiplayer-qr-modal'
  qrModal.setAttribute('aria-hidden', 'true')
  qrModal.setAttribute('role', 'dialog')
  qrModal.setAttribute('aria-modal', 'true')
  qrModal.setAttribute('aria-labelledby', 'qr-modal-title')

  qrModal.innerHTML = `
    <div class="multiplayer-qr-modal__backdrop"></div>
    <div class="multiplayer-qr-modal__dialog">
      <div class="multiplayer-qr-modal__header">
        <h3 id="qr-modal-title" class="multiplayer-qr-modal__title">Invite Player</h3>
        <button type="button" class="multiplayer-qr-modal__close" aria-label="Close">&times;</button>
      </div>
      <div class="multiplayer-qr-modal__body">
        <div class="multiplayer-qr-modal__qr-container"></div>
        <p class="multiplayer-qr-modal__instruction"></p>
        <p class="multiplayer-qr-modal__warning" hidden></p>
        <div class="multiplayer-qr-modal__field">
          <p class="multiplayer-qr-modal__field-label multiplayer-qr-modal__link-label"></p>
          <div class="multiplayer-qr-modal__link-container">
            <input type="text" class="multiplayer-qr-modal__link-input" readonly>
            <button type="button" class="multiplayer-qr-modal__copy-btn">Copy</button>
          </div>
        </div>
        <div class="multiplayer-qr-modal__field">
          <p class="multiplayer-qr-modal__field-label multiplayer-qr-modal__code-label"></p>
          <div class="multiplayer-qr-modal__link-container">
            <input type="text" class="multiplayer-qr-modal__link-input multiplayer-qr-modal__code-input" readonly>
            <button type="button" class="multiplayer-qr-modal__copy-btn">Copy</button>
          </div>
        </div>
        <label class="multiplayer-open-host">
          <input type="checkbox" class="multiplayer-open-host__input">
          <span>
            <span class="multiplayer-open-host__text"></span>
            <span class="multiplayer-open-host__hint"></span>
          </span>
        </label>
        <p class="multiplayer-turn-note">
          <button type="button" class="multiplayer-turn-note__button multiplayer-qr-modal__turn"></button>
        </p>
      </div>
    </div>
  `

  // Add event listeners
  const backdrop = qrModal.querySelector('.multiplayer-qr-modal__backdrop')
  const closeBtn = qrModal.querySelector('.multiplayer-qr-modal__close')

  backdrop.addEventListener('click', hideQRCodeModal)
  closeBtn.addEventListener('click', hideQRCodeModal)
  const openHostInput = qrModal.querySelector('.multiplayer-open-host__input')
  openHostInput?.addEventListener('change', () => {
    const party = listPartyStates().find(entry => entry.partyId === qrModal.dataset.partyId)
    if (!openHostInput.checked || !party?.inviteToken || openHostInput.disabled) {
      setOpenHostListing({ enabled: false })
      notifyPresenceChange()
      return
    }
    setOpenHostListing({
      enabled: true,
      partyId: party.partyId,
      inviteToken: party.inviteToken
    })
    notifyPresenceChange()
  })
  bindMultiplayerTurnTip(qrModal.querySelector('.multiplayer-qr-modal__turn'))
  qrModal.querySelectorAll('.multiplayer-qr-modal__copy-btn').forEach((copyBtn) => {
    copyBtn.addEventListener('click', async() => {
      const field = copyBtn.parentElement?.querySelector('input')
      const success = await tryCopyToClipboard(field?.value || '')
      if (success) {
        copyBtn.textContent = uiText('multiplayer.copied')
        setTimeout(() => {
          copyBtn.textContent = uiText('multiplayer.copy')
        }, 2000)
      }
    })
  })

  // Close on Escape key
  qrModal.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      hideQRCodeModal()
    }
  })

  document.body.appendChild(qrModal)
  return qrModal
}

/**
 * Show QR code modal for a party's invite link
 * @param {Object} partyState - The party state object
 * @param {string} inviteUrl - The invite URL to display
 */
function showQRCodeModal(partyState, inviteUrl) {
  const modal = getOrCreateQRModal()

  // Update modal content
  const title = modal.querySelector('.multiplayer-qr-modal__title')
  const qrContainer = modal.querySelector('.multiplayer-qr-modal__qr-container')
  const linkInput = modal.querySelector('.multiplayer-qr-modal__link-input')
  const codeInput = modal.querySelector('.multiplayer-qr-modal__code-input')
  const warning = modal.querySelector('.multiplayer-qr-modal__warning')
  const instruction = modal.querySelector('.multiplayer-qr-modal__instruction')
  const linkLabel = modal.querySelector('.multiplayer-qr-modal__link-label')
  const codeLabel = modal.querySelector('.multiplayer-qr-modal__code-label')

  // Set title with party color
  const partyName = getPartyDisplayName(partyState.partyId, partyState.color)
  title.textContent = `Invite to ${partyName}`

  // Clear and regenerate QR code
  qrContainer.innerHTML = ''
  try {
    const qrCanvas = createQRCodeCanvas(inviteUrl, 180)
    qrCanvas.className = 'multiplayer-qr-modal__qr-canvas'
    qrContainer.appendChild(qrCanvas)
  } catch (err) {
    window.logger.warn('Failed to generate QR code:', err)
    qrContainer.innerHTML = '<p class="multiplayer-qr-modal__error">Failed to generate QR code</p>'
  }

  if (instruction) instruction.textContent = uiText('multiplayer.shareInstruction')
  if (linkLabel) linkLabel.textContent = uiText('multiplayer.inviteLink')
  if (codeLabel) codeLabel.textContent = uiText('multiplayer.inviteCode')
  if (linkInput) {
    linkInput.value = inviteUrl
    linkInput.setAttribute('aria-label', uiText('multiplayer.inviteLink'))
  }
  const inviteCode = formatShortCode(partyState.shortCode || '')
  const codeField = codeInput?.closest('.multiplayer-qr-modal__field')
  if (codeInput) {
    codeInput.value = inviteCode
    codeInput.setAttribute('aria-label', uiText('multiplayer.inviteCode'))
  }
  if (codeField) {
    codeField.hidden = !inviteCode
  }
  modal.dataset.partyId = partyState.partyId
  syncOpenHostToggle(partyState)
  modal.querySelectorAll('.multiplayer-qr-modal__copy-btn').forEach((copyBtn) => {
    copyBtn.textContent = uiText('multiplayer.copy')
  })
  const reachability = describeInviteReachability(inviteUrl)
  if (warning) {
    warning.textContent = reachability
    warning.hidden = !reachability
  }

  // Show modal
  modal.classList.add('visible')
  modal.setAttribute('aria-hidden', 'false')

  // Focus close button for accessibility
  const closeBtn = modal.querySelector('.multiplayer-qr-modal__close')
  closeBtn.focus()
}

function findFirstFreeParty() {
  const localPartyId = getLocalPartyId()
  return listPartyStates().find(party => (
    party.partyId !== localPartyId
    && party.aiActive !== false
    && (party.owner === 'AI' || !party.owner)
  )) || null
}

function syncOpenHostToggle(partyState) {
  if (!qrModal) return
  const input = qrModal.querySelector('.multiplayer-open-host__input')
  const text = qrModal.querySelector('.multiplayer-open-host__text')
  const hint = qrModal.querySelector('.multiplayer-open-host__hint')
  const turn = qrModal.querySelector('.multiplayer-qr-modal__turn')
  if (text) text.textContent = uiText('multiplayer.lookingForPlayers')
  if (hint) hint.textContent = uiText('multiplayer.lookingForPlayersHint')
  if (turn) turn.textContent = uiText('multiplayer.turnNote')
  const listing = getOpenHostListing()
  const snapshot = presenceSnapshotFromState(gameState, { listing, searching: false })
  if (!input) return
  input.checked = listing.enabled === true && listing.partyId === partyState?.partyId
  input.disabled = isEffectivelyOffline() || snapshot.matchLive === true || snapshot.gameOver === true
}

async function becomeOpenHost() {
  if (isResumableHostActive()) return
  if (isEffectivelyOffline()) return
  const party = findFirstFreeParty()
  const status = document.getElementById('quickMatchStatus')
  if (!party) {
    if (status) status.textContent = uiText('multiplayer.noFreeSlot')
    return
  }
  try {
    if (!party.inviteToken) {
      await generateInviteForParty(party.partyId)
    }
    if (!party.shortCode) {
      party.shortCode = await ensureInviteShortCode(party.partyId)
    }
    const inviteUrl = buildInviteUrl(party.inviteToken)
    watchHostInvite({ partyId: party.partyId, inviteToken: party.inviteToken })
    showQRCodeModal(party, inviteUrl)
    setOpenHostListing({
      enabled: true,
      partyId: party.partyId,
      inviteToken: party.inviteToken
    })
    syncOpenHostToggle(party)
    notifyPresenceChange()
  } catch (error) {
    if (status) status.textContent = uiText('multiplayer.quickMatchError')
    showHostNotification(`Invite creation failed: ${error?.message || 'unknown error'}`)
  }
}

function setupOpenHostListing() {
  document.addEventListener('cfb-become-open-host', () => {
    void becomeOpenHost()
  })
  subscribeOpenHostListing(() => {
    const party = listPartyStates().find(entry => entry.partyId === qrModal?.dataset.partyId)
    if (party) syncOpenHostToggle(party)
  })
}

/**
 * Hide QR code modal
 */
function hideQRCodeModal() {
  if (qrModal) {
    qrModal.classList.remove('visible')
    qrModal.setAttribute('aria-hidden', 'true')
  }
}
