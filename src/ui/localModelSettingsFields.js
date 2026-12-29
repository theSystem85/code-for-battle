import { getGatewayKeyPersistence, setGatewayKeyPersistence, checkLocalModelReachability, getGatewayNetworkPermission, getGatewaySessionRevision, discoverGatewayModels, hasGatewaySessionKey, setGatewaySessionKey, discoverLocalModels, isLocalModelId, normalizeLocalEndpoint, testLocalModel } from '../ai/localModelEndpoint.js'

/** One debounced metadata check after a user edit; no polling or page-load requests. */
export function bindLocalModelFields(prefix, initial, onSave) {
  const id = suffix => document.getElementById(prefix + suffix)
  const protocol = id('Provider')
  const baseUrl = id('BaseUrl')
  const model = id('Model')
  const list = id('Models')
  const discover = id('Discover')
  const test = id('Test')
  const status = id('Status')
  if (!protocol || !baseUrl || !model || !list || !discover || !test || !status) return
  protocol.value = initial.provider || 'ollama'
  baseUrl.value = initial.baseUrl || ''
  model.value = initial.model || ''
  const keyRow = id('KeyRow')
  const key = id('Key')
  const forgetKey = id('ForgetKey')
  const remember = id('RememberKey')
  const rememberRow = id('RememberRow')
  const rememberHint = id('RememberHint')
  function syncRemember() {
    const preference = getGatewayKeyPersistence()
    if (remember) remember.checked = preference.remember
    if (rememberHint) rememberHint.textContent = preference.failed ? 'Could not change saved key. Browser storage failed; retry or clear site data.' : 'Optional: stores the key unencrypted in this browser’s IndexedDB. Only use on a trusted device.'
  }
  function syncKeyVisibility() {
    if (keyRow) {
      keyRow.hidden = protocol.value !== 'cfb-gateway'
      keyRow.style.display = keyRow.hidden ? 'none' : ''
    }
    if (key) key.placeholder = hasGatewaySessionKey() ? 'Gateway key available' : 'Enter gateway key'
    if (rememberRow) rememberRow.hidden = protocol.value !== 'cfb-gateway'
    syncRemember()
  }
  syncKeyVisibility()
  let revision = 0
  let pending = null
  let autoTimer = null
  const getEndpoint = () => normalizeLocalEndpoint(protocol.value, baseUrl.value)
  function clearPending() {
    revision++
    clearTimeout(autoTimer)
    autoTimer = null
    pending?.abort()
    pending = null
    discover.disabled = false
    test.disabled = false
  }
  function show(message) { status.textContent = message }
  function scheduleReachability() {
    clearPending()
    const endpoint = getEndpoint()
    const modelId = model.value.trim()
    if (!endpoint || !isLocalModelId(modelId)) {
      show('Enter a valid private endpoint and exact model ID to check reachability.')
      return
    }
    if (endpoint.provider === 'cfb-gateway' && !hasGatewaySessionKey()) {
      show('Enter the owner-supplied gateway session key first.')
      return
    }
    show('Checking model reachability…')
    autoTimer = setTimeout(() => void check('reachability'), 500)
  }
  function updateKey() {
    const previousKeyRevision = getGatewaySessionRevision()
    const saved = setGatewaySessionKey(key.value.trim())
    syncKeyVisibility()
    if (previousKeyRevision !== getGatewaySessionRevision()) {
      document.dispatchEvent(new CustomEvent('cfbGatewayKeyChanged', { detail: prefix }))
    }
    if (saved && previousKeyRevision !== getGatewaySessionRevision()) scheduleReachability()
    else if (saved) return
    else {
      clearPending()
      show('Enter the 64-character owner-supplied gateway session key.')
    }
  }
  key?.addEventListener('input', updateKey)
  key?.addEventListener('change', () => {
    if (key.value) updateKey()
    key.value = ''
    syncKeyVisibility()
  })
  remember?.addEventListener('change', () => { void setGatewayKeyPersistence(remember.checked) })
  document.addEventListener('cfbGatewayPersistenceChanged', syncRemember)
  forgetKey?.addEventListener('click', async() => {
    clearPending()
    setGatewaySessionKey('', { persist: false })
    const removed = await setGatewayKeyPersistence(false, { forceClear: true })
    if (key) key.value = ''
    syncKeyVisibility()
    document.dispatchEvent(new CustomEvent('cfbGatewayKeyChanged', { detail: prefix }))
    show(removed ? 'Session key forgotten.' : 'Memory key cleared; could not delete stored key. Clear site data or retry.')
  })
  document.addEventListener('cfbGatewayKeyChanged', event => {
    if (event.detail === prefix || protocol.value !== 'cfb-gateway') return
    syncKeyVisibility()
    clearPending()
    if (hasGatewaySessionKey() && status.closest('details')?.open) scheduleReachability()
    else show(hasGatewaySessionKey() ? 'Session key updated. Connection not checked.' : 'Session key forgotten.')
  })
  function save() {
    clearPending()
    list.replaceChildren()
    const endpoint = getEndpoint()
    if (!endpoint) {
      show('Not saved: use a private loopback or LAN/VPN address with the selected API format.')
      return
    }
    const modelId = model.value.trim()
    if (modelId && !isLocalModelId(modelId)) {
      show('Not saved: enter a valid model ID.')
      return
    }
    onSave({ ...endpoint, model: modelId })
    show('Configuration saved locally. Connection not tested.')
  }
  protocol.addEventListener('change', () => {
    if (protocol.value === 'cfb-gateway') baseUrl.value = 'http://127.0.0.1:8027'
    syncKeyVisibility()
    save()
    scheduleReachability()
  })
  for (const field of [baseUrl, model]) {
    field.addEventListener('input', scheduleReachability)
    field.addEventListener('change', () => { save(); scheduleReachability() })
  }
  model.addEventListener('localModelPoolSelection', scheduleReachability)
  async function check(kind) {
    if (kind === 'reachability') clearPending()
    else save()
    const endpoint = getEndpoint()
    if (!endpoint) return
    const modelId = model.value.trim()
    if (kind === 'test' && endpoint.provider !== 'jev-decision' && !isLocalModelId(modelId)) {
      show('Enter an exact model ID or discover models before testing.')
      return
    }
    const current = revision
    pending = new AbortController()
    discover.disabled = kind !== 'reachability'
    test.disabled = kind !== 'reachability'
    show(kind === 'discover' ? 'Discovering models…' : kind === 'reachability' ? 'Checking model reachability…' : 'Testing selected model with a harmless request…')
    try {
      if (kind === 'discover') {
        const gatewayModels = endpoint.provider === 'cfb-gateway' ? await discoverGatewayModels(endpoint, pending.signal) : null
        const models = gatewayModels ? gatewayModels.filter(entry => entry.available && (prefix === 'localCommentary' ? entry.capabilities.includes('commentary') : entry.capabilities.includes('economy'))).map(entry => entry.key)
          : await discoverLocalModels(endpoint, pending.signal)
        if (revision !== current) return
        list.replaceChildren(...models.map(value => {
          const option = document.createElement('option')
          option.value = value
          return option
        }))
        show(gatewayModels ? gatewayModels.map(entry => `${entry.key}: ${entry.id} · ${entry.available ? 'available' : 'offline'} · ${entry.capabilities.join('/')}`).join('; ') + '. Select the short model key.'
          : endpoint.provider === 'jev-decision' ? (models.length ? `Guarded decision service reachable: ${models[0]}. Select the reported identity or test a fixed choice.` : 'Decision service reachable; this protocol does not enumerate model IDs. Use an owner-known identity, or test a fixed choice.') : models.length ? `Discovered ${models.length} model(s). Choose an ID or type it manually.` : 'Endpoint reachable; no models listed.')
      } else if (kind === 'reachability') {
        const result = await checkLocalModelReachability(endpoint, modelId, pending.signal, prefix === 'localCommentary' ? 'commentary' : 'economy')
        if (revision !== current) return
        show(({ available: 'Model reachable: advertised as available. Inference not tested.', offline: 'Model offline: endpoint reachable, but selected model is not available.', unlisted: 'Endpoint reachable, but selected model is unavailable or not listed for this capability.', 'identity-unverified': 'Decision endpoint reachable; model identity cannot be verified without a test.' })[result])
      } else {
        const passed = await testLocalModel(endpoint, modelId, pending.signal, prefix === 'localCommentary' ? 'commentary' : 'economy')
        if (revision !== current) return
        show(passed ? 'Model test passed: received the expected response.' : 'Endpoint responded, but model did not return the expected test response.')
      }
    } catch (error) {
      if (revision !== current) return
      if (endpoint.provider === 'cfb-gateway' && !hasGatewaySessionKey()) {
        show('Enter the owner-supplied gateway session key first.')
        return
      }
      if (error.message === 'Selected commentary model is offline or unqualified.') {
        show(error.message + ' Start the qualified service separately, then rediscover. No fallback.')
        return
      }
      const knownStatus = /^Endpoint returned HTTP \d+\.$/.test(error.message) ? error.message + ' ' : ''
      let diagnostic = ''
      if (endpoint.provider === 'cfb-gateway' && !knownStatus) {
        const permission = await getGatewayNetworkPermission()
        if (revision !== current) return
        diagnostic = ({
          denied: ' Browser reports local-network access denied. Check this site’s local-network permission in your browser and retry.',
          prompt: ' Browser reports local-network access is ask/prompt. Allow only the intended site if a browser prompt appears, then retry.',
          granted: ' Browser reports local-network access granted; this does not establish gateway reachability or CORS approval.',
          unsupported: ' This browser does not report local-network permission via the Permissions API; permission state is unknown.'
        })[permission]
      }
      show(`${knownStatus}Could not complete the request.${diagnostic} Check model service, authorization, HTTPS/mixed content and browser CORS/private-network policy. No proxy or cloud fallback is used.`)
    } finally {
      if (revision === current) {
        pending = null
        discover.disabled = false
        test.disabled = false
      }
    }
  }
  discover.addEventListener('click', () => void check('discover'))
  test.addEventListener('click', () => void check('test'))
}
