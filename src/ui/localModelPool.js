import { addLocalPoolModel, getJevSettings, listConfiguredJevEconomicModels, localModelCapabilities, updateJevSettings } from '../ai/jevSettings.js'
import { hasGatewaySessionKey, normalizeLocalEndpoint } from '../ai/localModelEndpoint.js'
import { showNotification } from './notifications.js'

export function emitLocalModelPoolChanged() {
  document.dispatchEvent(new CustomEvent('jevModelPoolChanged'))
}

export function readLocalModelForm(prefix) {
  const field = suffix => document.getElementById(prefix + suffix)
  return {
    provider: field('Provider')?.value,
    baseUrl: field('BaseUrl')?.value,
    model: field('Model')?.value?.trim()
  }
}

/** Update editable connection fields, then let the existing availability UI check. */
export function applyLocalModelForm(prefix, entry, notify = true) {
  if (!entry) return
  const field = suffix => document.getElementById(prefix + suffix)
  field('Provider').value = entry.provider
  field('BaseUrl').value = entry.baseUrl
  field('Model').value = entry.model
  field('Models')?.replaceChildren()
  const keyRow = field('KeyRow')
  const key = field('Key')
  if (keyRow) {
    keyRow.hidden = entry.provider !== 'cfb-gateway'
    keyRow.style.display = keyRow.hidden ? 'none' : ''
  }
  if (key) key.placeholder = hasGatewaySessionKey() ? 'Gateway key available' : 'Enter gateway key'
  const rememberRow = field('RememberRow')
  if (rememberRow) rememberRow.hidden = entry.provider !== 'cfb-gateway'
  field('Status').textContent = 'Pool model selected. Connection not tested.'
  if (notify) field('Model').dispatchEvent(new Event('localModelPoolSelection'))
}

export function matchesLocalPoolEndpoint(entry, endpoint) {
  const normalized = normalizeLocalEndpoint(endpoint?.provider, endpoint?.baseUrl)
  return Boolean(entry && normalized && entry.provider === normalized.provider &&
    entry.baseUrl === normalized.baseUrl && entry.model === endpoint.model)
}

export function addConfiguredLocalModel(prefix, capability, displayName) {
  const endpoint = readLocalModelForm(prefix)
  const key = (!capability || localModelCapabilities(endpoint.provider, endpoint.model).includes(capability))
    ? addLocalPoolModel(endpoint, endpoint.model, displayName || endpoint.model) : null
  const entry = listConfiguredJevEconomicModels().find(model => model.key === key)
  if (!entry || (capability && !entry.capabilities.includes(capability))) {
    showNotification('Enter a supported private endpoint and exact model ID before adding.')
    return null
  }
  emitLocalModelPoolChanged()
  return key
}

export function removeLocalPoolModel(key) {
  const current = getJevSettings()
  updateJevSettings({
    economicModelPool: current.economicModelPool.filter(item => item.key !== key),
    ...(current.draftModelKey === key ? { draftModelKey: '' } : {}),
    ...(current.pilotModelKey === key ? { pilotModelKey: '', ownEconomyPilotEnabled: false } : {})
  })
  emitLocalModelPoolChanged()
}

const labels = {
  economy: 'Own economy / identity only',
  commentary: 'Own-economy commentary',
  aia: 'AIA',
  draft: 'Validated economy draft'
}

export function renderLocalModelPool(list, { allowRemove = true } = {}) {
  if (!list) return
  const pool = listConfiguredJevEconomicModels()
  list.replaceChildren()
  if (!pool.length) {
    list.textContent = 'No local models added yet.'
    return
  }
  for (const entry of pool) {
    const row = document.createElement('div')
    row.className = 'config-modal__field config-modal__field--row'
    const title = document.createElement('span')
    title.textContent = entry.label + ' · ' + entry.provider
    const capabilities = document.createElement('span')
    capabilities.textContent = entry.baseUrl ? entry.capabilities.map(mode => labels[mode]).join(' · ') :
      'Endpoint not known; re-add with the correct connection'
    capabilities.style.opacity = '0.8'
    row.append(title, capabilities)
    if (allowRemove) {
      const button = document.createElement('button')
      button.type = 'button'
      button.className = 'config-modal__button'
      button.textContent = 'Remove'
      button.addEventListener('click', () => removeLocalPoolModel(entry.key))
      row.append(button)
    }
    list.append(row)
  }
}

export function renderLocalPoolOptions(select, capability, current, placeholder) {
  if (!select) return
  const entries = listConfiguredJevEconomicModels().filter(entry => entry.baseUrl && entry.capabilities.includes(capability))
  select.replaceChildren(new window.Option(placeholder, ''), ...entries.map(entry => new window.Option(entry.label, entry.key)))
  select.value = entries.some(entry => entry.key === current) ? current : ''
}
