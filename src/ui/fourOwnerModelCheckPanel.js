import { runFourOwnerModelCheck } from '../ai/fourOwnerModelCheck.js'
import { hasGatewaySessionKey } from '../ai/localModelEndpoint.js'

const endpoint = Object.freeze({ provider: 'cfb-gateway', baseUrl: 'http://127.0.0.1:8027' })

export function initFourOwnerModelCheckPanel() {
  const button = document.getElementById('fourPartyModelCheck')
  const status = document.getElementById('fourPartyModelStatus')
  const results = document.getElementById('fourPartyModelResults')
  if (!button || !status || !results) return
  button.addEventListener('click', async() => {
    if (button.disabled) return
    results.replaceChildren()
    results.hidden = true
    if (!hasGatewaySessionKey()) {
      status.textContent = 'Enter the owner-supplied gateway session key in a local model settings subsection first.'
      return
    }
    button.disabled = true
    status.textContent = 'Checking existing JEV and Pack-of-Pups services…'
    try {
      const result = await runFourOwnerModelCheck(endpoint)
      if (result.status === 'unavailable') {
        status.textContent = `No model calls made: JEV ${result.jevAvailable ? 'available' : 'unavailable'}, Pack-of-Pups ${result.pupsAvailable ? 'available' : 'unavailable or unqualified'}.`
        return
      }
      status.textContent = result.status === 'complete' ?
        'All four synthetic ordinary contexts completed. No game orders issued.' :
        'Partial result: one or more requests unavailable or busy. No model fallback or game orders.'
      results.replaceChildren(...result.rows.map(row => {
        const node = document.createElement('p')
        node.textContent = `${row.owner}: JEV ${row.decision.result || row.decision.status}; Pack ${row.narration.result || row.narration.status}.`
        return node
      }))
      results.hidden = false
    } catch {
      status.textContent = 'Check unavailable. Verify gateway key, browser policy and running model services. No fallback or game orders.'
    } finally { button.disabled = false }
  })
}
