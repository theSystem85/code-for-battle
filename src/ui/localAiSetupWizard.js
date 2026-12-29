import { addLocalPoolModel, getJevSettings, listConfiguredJevEconomicModels, localModelCapabilities, updateJevSettings } from '../ai/jevSettings.js'
import { getLlmSettings, updateLlmSettings } from '../ai/llmSettings.js'
import { getAiaSettings, updateAiaSettings } from '../aia/aiaSettings.js'
import { discoverGatewayModels, discoverLocalModels, getGatewayNetworkPermission, hasGatewaySessionKey, getGatewayKeyPersistence, setGatewayKeyPersistence,
  isLocalModelId, normalizeLocalEndpoint, setGatewaySessionKey, testLocalModel } from '../ai/localModelEndpoint.js'
import { emitLocalModelPoolChanged } from './localModelPool.js'

export const WIZARD_ROLES = Object.freeze([
  { id: 'economy', label: 'Own economy pilot', preferred: 'jev' },
  { id: 'commentary', label: 'Own-economy narrator', preferred: 'qwen' },
  { id: 'aia', label: 'AIA player assistant', preferred: 'qwen' },
  { id: 'draft', label: 'Validated economy draft', preferred: '' }
])

/** All role choices are derived from supported routes, not model responses. */
export function wizardRoleOptions(models, role) {
  return models.filter(entry => entry.capabilities.includes(role))
}

export function wizardSuggestedModel(models, role) {
  const available = wizardRoleOptions(models, role).filter(entry => entry.available === true)
  const preferred = WIZARD_ROLES.find(item => item.id === role)?.preferred
  return available.find(entry => entry.model === preferred)?.key || available[0]?.key || ''
}

const steps = ['Connection', 'Models', 'Roles', 'Review']

export function initLocalAiSetupWizard() {
  const id = suffix => document.getElementById('aiWizard' + suffix)
  if (!id('Open')) return
  let step = 0
  let endpoint = null
  let models = []
  let picked = new Set()
  let rolePicks = {}
  let revision = 0
  let pending = null
  const status = text => { id('Status').textContent = text }

  function cancelPending() {
    revision++
    pending?.abort()
    pending = null
    id('Discover').disabled = false
    id('Test').disabled = false
  }

  function showStep(index) {
    step = index
    for (let i = 0; i < steps.length; i++) id('Step' + i).hidden = i !== index
    id('Progress').textContent = 'Step ' + (index + 1) + ' of ' + steps.length + ': ' + steps[index]
    id('Back').hidden = index === 0
    id('Next').textContent = index === 3 ? 'Finish setup' : 'Next'
    status('')
  }

  function syncConnection() {
    const gateway = id('Provider').value === 'cfb-gateway'
    id('KeyRow').hidden = !gateway
    id('Url').readOnly = gateway
    if (gateway) id('Url').value = 'http://127.0.0.1:8027'
    id('Key').placeholder = hasGatewaySessionKey() ? 'Gateway key available' : '64-character CFB gateway key'
  }

  async function validateConnection() {
    const nextEndpoint = normalizeLocalEndpoint(id('Provider').value, id('Url').value)
    if (!nextEndpoint) {
      status('Enter a valid private loopback or LAN/VPN address.')
      return false
    }
    const key = id('Key')
    if (nextEndpoint.provider === 'cfb-gateway') {
      if (key.value && !setGatewaySessionKey(key.value.trim(), { persist: false })) {
        key.value = ''
        document.dispatchEvent(new CustomEvent('cfbGatewayKeyChanged', { detail: 'aiWizard' }))
        syncConnection()
        status('Enter the owner-supplied 64-character gateway key.')
        return false
      }
      if (!hasGatewaySessionKey()) {
        status('Enter your private CFB gateway session key first.')
        return false
      }
      if (key.value) document.dispatchEvent(new CustomEvent('cfbGatewayKeyChanged', { detail: 'aiWizard' }))
      const persisted = await setGatewayKeyPersistence(id('RememberKey').checked)
      if (!persisted) {
        id('RememberHint').textContent = 'Could not change saved key. Browser storage failed; retry or clear site data.'
        status('Gateway key storage unavailable. You can retry or choose memory-only.')
        if (id('RememberKey').checked) return false
      }
    }
    key.value = ''
    syncConnection()
    if (nextEndpoint.provider !== endpoint?.provider || nextEndpoint.baseUrl !== endpoint?.baseUrl) {
      models = []
      picked = new Set()
      rolePicks = {}
    }
    endpoint = nextEndpoint
    return true
  }

  function stagedModel(model, available) {
    const capabilities = localModelCapabilities(endpoint.provider, model)
    return capabilities.length && isLocalModelId(model)
      ? { key: 'staged:' + model, model, label: model, available, capabilities,
        provider: endpoint.provider, baseUrl: endpoint.baseUrl } : null
  }

  function renderModels() {
    const list = id('Models')
    list.replaceChildren()
    for (const entry of models) {
      const row = document.createElement('label')
      row.className = 'config-modal__field config-modal__field--toggle'
      const input = document.createElement('input')
      input.type = 'checkbox'
      input.checked = picked.has(entry.key)
      input.addEventListener('change', () => {
        if (input.checked) picked.add(entry.key)
        else picked.delete(entry.key)
        status('')
      })
      const label = document.createElement('span')
      const availability = entry.available === true ? 'reachable' : entry.available === false ? 'offline' : 'not verified'
      label.textContent = entry.label + ' · ' + availability
      row.append(input, label)
      list.append(row)
    }
    if (!models.length) list.textContent = 'No models discovered yet. Discover or enter an exact model ID.'
  }

  function roleCandidates() {
    // Include existing configured entries, and any newly selected models. An
    // existing selected endpoint is reused, not duplicated.
    const staged = models.filter(entry => picked.has(entry.key))
    const pool = listConfiguredJevEconomicModels().filter(entry => entry.baseUrl &&
      !staged.some(model => model.provider === entry.provider && model.baseUrl === entry.baseUrl && model.model === entry.model))
    return [...staged, ...pool]
  }

  async function discover() {
    cancelPending()
    const current = revision
    pending = new AbortController()
    id('Discover').disabled = true
    status('Checking connection and finding models…')
    try {
      const results = endpoint.provider === 'cfb-gateway' ?
        (await discoverGatewayModels(endpoint, pending.signal)).map(entry => stagedModel(entry.key, entry.available)) :
        (await discoverLocalModels(endpoint, pending.signal)).map(model => stagedModel(model, true))
      if (revision !== current || step !== 1) return
      const previous = models
      models = results.filter(Boolean)
      for (const model of previous) {
        if (picked.has(model.key) && !models.some(item => item.key === model.key)) models.push({ ...model, available: null })
      }
      renderModels()
      status(models.length ? 'Select the models to register. Reachability is metadata only; no inference was run.' :
        'Endpoint reached, but this protocol did not enumerate models. Enter a known model ID.')
    } catch (error) {
      if (revision !== current) return
      const known = /^Endpoint returned HTTP \d+\.$/.test(error.message) ? error.message : 'Connection could not be completed.'
      const permission = endpoint.provider === 'cfb-gateway' ? await getGatewayNetworkPermission() : 'unsupported'
      if (revision !== current) return
      status(known + (permission === 'denied' ? ' Browser local-network permission is denied.' :
        ' Check the service, gateway key and browser local-network access.'))
    } finally {
      if (revision === current) {
        pending = null
        id('Discover').disabled = false
      }
    }
  }

  function currentRole() {
    const jev = getJevSettings()
    const commentary = getLlmSettings().commentary
    const aia = getAiaSettings()
    const pool = listConfiguredJevEconomicModels()
    return {
      economy: pool.find(entry => entry.key === jev.pilotModelKey)?.label || (jev.pilotModelKey ? 'Unavailable model' : jev.endpoint?.model || ''),
      commentary: pool.find(entry => entry.key === commentary.localPoolModelKey)?.label || (commentary.localPoolModelKey ? 'Unavailable model' : commentary.source === 'local' ? commentary.localEndpoint?.model || '' : commentary.model || ''),
      aia: pool.find(entry => entry.key === aia.modelKey)?.label || (aia.modelFromPool && aia.modelKey ? 'Unavailable model' : aia.modelKey || ''),
      draft: pool.find(entry => entry.key === jev.draftModelKey)?.label || (jev.draftModelKey ? 'Unavailable model' : '')
    }
  }

  function renderRoles() {
    const candidates = roleCandidates()
    const current = currentRole()
    for (const role of WIZARD_ROLES) {
      const select = id('Role-' + role.id)
      const options = wizardRoleOptions(candidates, role.id)
      if (role.id === 'draft') id('DraftHint').hidden = options.length > 0
      const currentLabel = current[role.id] || 'Not configured'
      const keepLabel = 'Keep current: ' + currentLabel + (options.length ? '' : ' (no compatible model)')
      select.replaceChildren(new window.Option(keepLabel, ''),
        ...options.map(entry => new window.Option(entry.label, entry.key)))
      const suggested = current[role.id] ? '' : wizardSuggestedModel(candidates, role.id)
      const value = rolePicks[role.id] ?? suggested
      select.value = [...select.options].some(option => option.value === value) ? value : ''
      rolePicks[role.id] = select.value
    }
  }

  function renderReview() {
    const candidates = roleCandidates()
    const current = currentRole()
    const summary = id('Review')
    summary.replaceChildren()
    const addLine = line => {
      const div = document.createElement('div')
      div.textContent = line
      summary.append(div)
    }
    addLine('Models to register: ' + models.filter(entry => picked.has(entry.key)).map(entry => entry.label).join(', '))
    for (const role of WIZARD_ROLES) {
      const entry = candidates.find(item => item.key === rolePicks[role.id])
      addLine(role.label + ': ' + (entry?.label || ('Keep current: ' + (current[role.id] || 'Not configured'))))
    }
    const check = id('TestModel')
    check.replaceChildren(new window.Option('Select a model (optional)', ''), ...models.filter(entry => picked.has(entry.key))
      .map(entry => new window.Option(entry.label, entry.key)))
  }

  function finish() {
    const candidates = roleCandidates()
    const resolved = new Map(candidates.filter(entry => !entry.key.startsWith('staged:')).map(entry => [entry.key, entry.key]))
    for (const entry of models.filter(item => picked.has(item.key))) {
      const existing = listConfiguredJevEconomicModels().find(model => model.provider === entry.provider &&
        model.baseUrl === entry.baseUrl && model.model === entry.model)
      const key = existing?.key || addLocalPoolModel(entry, entry.model, entry.label)
      if (!key) {
        status('Model could not be registered. Check the connection details.')
        return
      }
      resolved.set(entry.key, key)
    }
    const economy = resolved.get(rolePicks.economy)
    const commentary = resolved.get(rolePicks.commentary)
    const aia = resolved.get(rolePicks.aia)
    const draft = resolved.get(rolePicks.draft)
    if (economy || draft) updateJevSettings({ ...(economy ? { pilotModelKey: economy } : {}), ...(draft ? { draftModelKey: draft } : {}) })
    if (commentary) updateLlmSettings({ commentary: { localPoolModelKey: commentary, source: 'local' } })
    if (aia) updateAiaSettings({ modelKey: aia, modelFromPool: true })
    emitLocalModelPoolChanged()
    document.dispatchEvent(new Event('localModelWizardApplied'))
    if (aia) document.dispatchEvent(new Event('aiaSettingsChanged'))
    id('Panel').hidden = true
    id('Open').hidden = false
    id('Result').textContent = 'Setup saved. Models are in the shared Game Model Pool. Feature enable switches remain unchanged.'
  }

  id('Open').addEventListener('click', () => {
    cancelPending()
    endpoint = null
    models = []
    picked = new Set()
    rolePicks = {}
    id('Provider').value = 'cfb-gateway'
    id('Key').value = ''
    id('RememberKey').checked = getGatewayKeyPersistence().remember
    id('RememberHint').textContent = 'Optional: stores the key unencrypted in this browser’s IndexedDB. Only use on a trusted device.'
    syncConnection()
    id('Panel').hidden = false
    id('Open').hidden = true
    id('Result').textContent = ''
    showStep(0)
  })
  id('Provider').addEventListener('change', () => {
    if (id('Provider').value !== 'cfb-gateway') id('Url').value = ''
    syncConnection()
    status('')
  })
  id('Cancel').addEventListener('click', () => {
    cancelPending()
    id('Key').value = ''
    id('Panel').hidden = true
    id('Open').hidden = false
    id('Result').textContent = 'Setup cancelled. No model pool or feature mapping changes were saved. The gateway key follows the connection-step storage preference.'
  })
  id('Back').addEventListener('click', () => {
    cancelPending()
    showStep(step - 1)
  })
  id('Discover').addEventListener('click', () => void discover())
  id('AddManual').addEventListener('click', () => {
    const model = stagedModel(id('ManualModel').value.trim(), null)
    if (!model) return status('Enter a supported exact model ID.')
    const existing = models.find(entry => entry.key === model.key)
    if (!existing) models.push(model)
    picked.add(model.key)
    id('ManualModel').value = ''
    renderModels()
    if (existing?.available === true) status('Model selected; endpoint advertises it as reachable. No inference was tested.')
    else if (existing?.available === false) status('Model selected; endpoint reports it offline.')
    else void discover()
  })
  for (const role of WIZARD_ROLES) id('Role-' + role.id).addEventListener('change', event => { rolePicks[role.id] = event.target.value })
  id('Next').addEventListener('click', async() => {
    cancelPending()
    if (step === 0) {
      id('Next').disabled = true
      const valid = await validateConnection()
      id('Next').disabled = false
      if (!valid || id('Panel').hidden || step !== 0) return
      showStep(1)
      renderModels()
      void discover()
    } else if (step === 1) {
      if (!picked.size) return status('Select at least one model to continue.')
      showStep(2)
      renderRoles()
    } else if (step === 2) {
      showStep(3)
      renderReview()
    } else if (step === 3) finish()
  })
  id('Test').addEventListener('click', async() => {
    cancelPending()
    const entry = models.find(model => model.key === id('TestModel').value && picked.has(model.key))
    if (!entry) return status('Select one model to test.')
    const current = revision
    pending = new AbortController()
    id('Test').disabled = true
    status('Testing selected model with a bounded ordinary request…')
    try {
      const success = await testLocalModel(endpoint, entry.model, pending.signal,
        entry.capabilities.includes('economy') ? 'economy' : 'commentary')
      if (revision === current) status(success ? 'Model test passed.' : 'Model responded, but the test did not pass.')
    } catch {
      if (revision === current) status('Model test failed. Check local service and connection authorization.')
    } finally {
      if (revision === current) {
        pending = null
        id('Test').disabled = false
      }
    }
  })
}
