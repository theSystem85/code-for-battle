import { getJevSettings, updateJevSettings, buildJevModelEntryKey, normalizeJevModelPool, JEV_SUPPORTED_MODES } from '../ai/jevSettings.js'
import { showNotification } from './notifications.js'
import { bindLocalModelFields } from './localModelSettingsFields.js'
import { gameState } from '../gameState.js'
import { buildOwnEconomySummary, previewOrdinaryEconomyDecision } from '../ai/localEconomyModel.js'
import { normalizeLocalEndpoint, isLocalModelId } from '../ai/localModelEndpoint.js'

function emitJevModelPoolChanged() {
  if (typeof document === 'undefined') return
  document.dispatchEvent(new CustomEvent('jevModelPoolChanged'))
}

function renderJevModelPool(settings) {
  const list = document.getElementById('jevPoolList')
  if (!list) return

  const pool = normalizeJevModelPool(settings.economicModelPool)
  const mapping = document.getElementById('jevDraftModel')
  if (mapping) {
    mapping.replaceChildren(new window.Option('Off · choose an economy model', ''),
      ...pool.filter(entry => entry.provider === settings.endpoint?.provider && !['jev-decision', 'cfb-gateway'].includes(entry.provider)).map(entry => new window.Option(entry.displayName, entry.key)))
    mapping.value = settings.draftModelKey || ''
    if (mapping.selectedIndex < 0) mapping.value = ''
    mapping.onchange = () => updateJevSettings({ draftModelKey: mapping.value })
  }
  if (pool.length === 0) {
    list.textContent = 'No JEV ordinary economy models configured yet.'
    return
  }

  list.innerHTML = ''
  pool.forEach(entry => {
    const row = document.createElement('div')
    row.className = 'config-modal__field config-modal__field--row'

    const modelLabel = document.createElement('span')
    modelLabel.textContent = `${entry.displayName} · ${entry.provider}`

    const modesLabel = document.createElement('span')
    modesLabel.textContent = entry.supportedModes.join(', ')
    modesLabel.style.opacity = '0.8'

    const removeButton = document.createElement('button')
    removeButton.type = 'button'
    removeButton.className = 'config-modal__button'
    removeButton.textContent = 'Remove'
    removeButton.addEventListener('click', () => {
      const current = getJevSettings()
      const nextPool = normalizeJevModelPool(current.economicModelPool).filter(item => item.key !== entry.key)
      updateJevSettings({ economicModelPool: nextPool, draftModelKey: current.draftModelKey === entry.key ? '' : current.draftModelKey })
      renderJevModelPool(getJevSettings())
      emitJevModelPoolChanged()
    })

    row.append(modelLabel, modesLabel, removeButton)
    list.appendChild(row)
  })
}

function bindJevEndpoint(settings) {
  bindLocalModelFields('jevEndpoint', settings.endpoint || {}, endpoint => {
    updateJevSettings({ endpoint })
    renderJevModelPool(getJevSettings())
  })
  const preview = document.getElementById('jevEndpointPreview')
  const status = document.getElementById('jevEndpointStatus')
  if (preview && status) preview.addEventListener('click', async() => {
    const provider = document.getElementById('jevEndpointProvider')?.value
    const baseUrl = document.getElementById('jevEndpointBaseUrl')?.value
    const model = document.getElementById('jevEndpointModel')?.value.trim()
    const endpoint = normalizeLocalEndpoint(provider, baseUrl)
    const summary = buildOwnEconomySummary(gameState, window.gameInstance?.units || [])
    if (!endpoint || !summary || (provider !== 'jev-decision' && !isLocalModelId(model))) {
      status.textContent = 'Select a valid private endpoint/model and start a normal local game first.'
      return
    }
    const match = gameState.gameInstanceId
    preview.disabled = true
    status.textContent = 'Requesting an ordinary own-economy recommendation…'
    try {
      const result = await previewOrdinaryEconomyDecision(endpoint, model, summary)
      if (gameState.gameInstanceId !== match || document.getElementById('jevEndpointProvider')?.value !== provider ||
          document.getElementById('jevEndpointBaseUrl')?.value !== baseUrl ||
          document.getElementById('jevEndpointModel')?.value.trim() !== model) return
      status.textContent = result ? `Model suggestion: ${result}. No orders issued.` : 'No valid recommendation returned. Ordinary game controls unchanged.'
    } catch { status.textContent = 'Decision unavailable. Check the local service, browser policy and authorization. No orders issued.' }
    finally { preview.disabled = false }
  })
}

function bindJevModelPool(settings) {
  const modelSelect = document.getElementById('jevEndpointModel')
  const displayNameInput = document.getElementById('jevPoolDisplayName')
  const addButton = document.getElementById('jevPoolAddButton')
  if (!modelSelect || !displayNameInput || !addButton) return

  addButton.addEventListener('click', () => {
    const provider = document.getElementById('jevEndpointProvider')?.value
    const endpoint = normalizeLocalEndpoint(provider, document.getElementById('jevEndpointBaseUrl')?.value)
    const model = modelSelect.value.trim()
    if (!endpoint || !isLocalModelId(model)) {
      showNotification('Enter a valid private endpoint and exact model ID before adding.')
      return
    }
    const displayName = displayNameInput.value.trim() || model
    const key = buildJevModelEntryKey(provider, model)
    const current = getJevSettings()
    const pool = [...normalizeJevModelPool(current.economicModelPool)]
    const nextEntry = {
      key,
      provider,
      model,
      displayName,
      supportedModes: [...JEV_SUPPORTED_MODES]
    }
    const existingIndex = pool.findIndex(entry => entry.key === key)
    if (existingIndex >= 0) {
      pool.splice(existingIndex, 1, nextEntry)
    } else {
      pool.push(nextEntry)
    }
    updateJevSettings({ endpoint: { ...endpoint, model }, economicModelPool: pool })
    renderJevModelPool(getJevSettings())
    emitJevModelPoolChanged()
    displayNameInput.value = ''
  })

  renderJevModelPool(settings)
}

export function initJevSettingsPanel() {
  const settings = getJevSettings()
  const pilot = document.getElementById('jevOwnEconomyPilot')
  if (pilot) {
    pilot.checked = settings.ownEconomyPilotEnabled === true
    pilot.addEventListener('change', () => updateJevSettings({ ownEconomyPilotEnabled: pilot.checked }))
  }
  bindJevEndpoint(settings)
  bindJevModelPool(settings)

  const modesNote = document.getElementById('jevSupportedModesNote')
  if (modesNote) {
    modesNote.textContent = `Identity modes (display only): ${JEV_SUPPORTED_MODES.join(', ')}. JEV use a typed choice test and ordinary economy preview. Chat models generate text. No automatic party orders.`
  }
}
