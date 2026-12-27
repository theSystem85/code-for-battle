import { getJevSettings, updateJevSettings, buildJevModelEntryKey, normalizeJevModelPool, JEV_SUPPORTED_MODES } from '../ai/jevSettings.js'
import { showNotification } from './notifications.js'

const DEFAULT_JEV_ENDPOINT_BASE = 'http://localhost:11434'

const JEV_OLLAMA_MODEL_PRESETS = [
  { value: 'llama3.2:3b', label: 'llama3.2:3b' },
  { value: 'llama3.2:1b', label: 'llama3.2:1b' },
  { value: 'qwen2.5:7b', label: 'qwen2.5:7b' }
]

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
      ...pool.filter(entry => entry.provider === 'ollama').map(entry => new window.Option(entry.displayName, entry.key)))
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
  const providerSelect = document.getElementById('jevEndpointProvider')
  const baseUrlInput = document.getElementById('jevEndpointBaseUrl')
  if (!providerSelect || !baseUrlInput) return

  providerSelect.value = settings.endpoint?.provider || 'ollama'
  baseUrlInput.value = settings.endpoint?.baseUrl || 'http://localhost:11434'

  const persist = () => {
    updateJevSettings({
      endpoint: {
        provider: providerSelect.value || 'ollama',
        baseUrl: baseUrlInput.value.trim() || DEFAULT_JEV_ENDPOINT_BASE
      }
    })
  }

  providerSelect.addEventListener('change', persist)
  baseUrlInput.addEventListener('change', persist)
}

function bindJevModelPool(settings) {
  const modelSelect = document.getElementById('jevPoolModel')
  const displayNameInput = document.getElementById('jevPoolDisplayName')
  const addButton = document.getElementById('jevPoolAddButton')
  if (!modelSelect || !displayNameInput || !addButton) return

  modelSelect.innerHTML = ''
  JEV_OLLAMA_MODEL_PRESETS.forEach(preset => {
    const option = document.createElement('option')
    option.value = preset.value
    option.textContent = preset.label
    modelSelect.appendChild(option)
  })

  addButton.addEventListener('click', () => {
    const provider = getJevSettings().endpoint?.provider || 'ollama'
    const model = modelSelect.value
    if (!model) {
      showNotification('Choose a model before adding to the JEV pool.')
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
    updateJevSettings({ economicModelPool: pool })
    renderJevModelPool(getJevSettings())
    emitJevModelPoolChanged()
    displayNameInput.value = ''
  })

  renderJevModelPool(settings)
}

export function initJevSettingsPanel() {
  const settings = getJevSettings()
  bindJevEndpoint(settings)
  bindJevModelPool(settings)

  const modesNote = document.getElementById('jevSupportedModesNote')
  if (modesNote) {
    modesNote.textContent = `Supported modes: ${JEV_SUPPORTED_MODES.join(', ')}`
  }
}
