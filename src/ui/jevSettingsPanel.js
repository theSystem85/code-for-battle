import { getJevSettings, updateJevSettings, resolveLocalPoolModel, JEV_SUPPORTED_MODES } from '../ai/jevSettings.js'
import { addConfiguredLocalModel, applyLocalModelForm, renderLocalModelPool, renderLocalPoolOptions } from './localModelPool.js'
import { bindLocalModelFields } from './localModelSettingsFields.js'
import { gameState } from '../gameState.js'
import { buildOwnEconomySummary, previewOrdinaryEconomyDecision } from '../ai/localEconomyModel.js'
import { normalizeLocalEndpoint, isLocalModelId } from '../ai/localModelEndpoint.js'

function renderJevModelPool(settings) {
  renderLocalModelPool(document.getElementById('jevPoolList'))
  renderLocalModelPool(document.getElementById('gameLocalModelPoolList'))
  renderLocalPoolOptions(document.getElementById('jevDraftModel'), 'draft', settings.draftModelKey, 'Off · choose an economy model')
  renderLocalPoolOptions(document.getElementById('jevOwnPilotModel'), 'economy', settings.pilotModelKey,
    settings.pilotModelKey === null && settings.ownEconomyPilotEnabled ? 'Choose pool model (currently using direct configuration)' : 'Off · select a pool model')
  const pilot = document.getElementById('jevOwnEconomyPilot')
  if (pilot) pilot.checked = settings.ownEconomyPilotEnabled === true
}

function bindJevEndpoint(settings) {
  bindLocalModelFields('jevEndpoint', resolveLocalPoolModel(settings.pilotModelKey, 'economy', settings) || settings.endpoint || {}, endpoint => {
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
  const displayNameInput = document.getElementById('jevPoolDisplayName')
  document.getElementById('jevPoolAddButton')?.addEventListener('click', () => {
    const key = addConfiguredLocalModel('jevEndpoint', null, displayNameInput?.value.trim())
    if (key && displayNameInput) displayNameInput.value = ''
  })
  const mapping = document.getElementById('jevDraftModel')
  mapping?.addEventListener('change', () => updateJevSettings({ draftModelKey: mapping.value }))
  const pilotModel = document.getElementById('jevOwnPilotModel')
  pilotModel?.addEventListener('change', () => {
    const key = pilotModel.value
    updateJevSettings({ pilotModelKey: key, ...(!key ? { ownEconomyPilotEnabled: false } : {}) })
    if (key) applyLocalModelForm('jevEndpoint', resolveLocalPoolModel(key, 'economy'))
    renderJevModelPool(getJevSettings())
  })
  renderJevModelPool(settings)
  document.addEventListener('jevModelPoolChanged', () => renderJevModelPool(getJevSettings()))
  document.addEventListener('localModelWizardApplied', () => {
    const current = getJevSettings()
    applyLocalModelForm('jevEndpoint', resolveLocalPoolModel(current.pilotModelKey, 'economy'), false)
  })
}

export function initJevSettingsPanel() {
  const settings = getJevSettings()
  const pilot = document.getElementById('jevOwnEconomyPilot')
  if (pilot) {
    pilot.checked = settings.ownEconomyPilotEnabled === true
    pilot.addEventListener('change', () => {
      const current = getJevSettings()
      if (pilot.checked && current.pilotModelKey === '') { pilot.checked = false; return }
      updateJevSettings({ ownEconomyPilotEnabled: pilot.checked })
    })
  }
  bindJevEndpoint(settings)
  bindJevModelPool(settings)

  const modesNote = document.getElementById('jevSupportedModesNote')
  if (modesNote) {
    modesNote.textContent = `Identity modes (display only): ${JEV_SUPPORTED_MODES.join(', ')}. JEV use a typed choice test and ordinary economy preview. Chat models generate text. No automatic party orders.`
  }
}
