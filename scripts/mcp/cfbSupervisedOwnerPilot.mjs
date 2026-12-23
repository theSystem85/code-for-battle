import { chromium } from 'playwright'
import { installSupervisedConsent, readSupervisedOwnerView } from './cfbSupervisedOwnerView.mjs'

const ORIGIN = 'http://127.0.0.1:4191'
const permitted = new Set(['session_status', 'own_economy', 'own_production_status', 'own_service_units', 'own_notifications', 'own_yard_viewport'])
const fail = pilotCode => Object.assign(new Error(pilotCode), { pilotCode })

// Connect only to the owner's already-started local CFB server. Launch a new
// blank, headed browser; joining or creating the game and granting read access
// are manual owner actions. Never accept a URL/invite/token through MCP.
export function createSupervisedOwnerPilot() {
  let browser, context, page, opening
  async function close() {
    await browser?.close().catch(() => {})
    browser = context = page = null
  }
  async function open() {
    if (page) return
    if (opening) return opening
    opening = (async() => {
      for (const name of Object.keys(process.env)) {
        if (/^(VITE_|UPSTASH_|TURN_|NETLIFY_|OPENAI_|GROK_|XAI_|ANTHROPIC_|STUN_|ICE_)/.test(name) ||
          /(?:TOKEN|SECRET|PASSWORD|CREDENTIAL|API_KEY|ACCESS_KEY)/i.test(name)) delete process.env[name]
      }
      browser = await chromium.launch({ channel: 'chrome', headless: false, args: ['--mute-audio'] })
      context = await browser.newContext({ viewport: { width: 1280, height: 800 }, serviceWorkers: 'block' })
      // Normal owner-controlled CFB join uses same-origin signalling. MCP does
      // not generate invitations, perform network calls or export any headers.
      await context.route('**/*', route => {
        const url = new URL(route.request().url())
        if (url.origin !== ORIGIN) return route.abort()
        if (/^\/(?:api(?:\/|$)|\.netlify(?:\/|$))/.test(url.pathname) &&
            !/^\/api\/(?:signalling(?:\/|$)|game-instance(?:\/|$))/.test(url.pathname)) return route.abort()
        return route.continue()
      })
      await context.addInitScript(installSupervisedConsent)
      page = await context.newPage()
      await page.goto(ORIGIN + '/', { waitUntil: 'domcontentloaded', timeout: 20000 })
      await page.waitForFunction(() => Boolean(window.gameState && document.getElementById('appVersion')), null, { timeout: 60000 })
    })()
    try { await opening } catch (error) { await close(); throw error } finally { opening = null }
  }
  return {
    async call(kind) {
      if (!permitted.has(kind)) throw fail('LOCAL_UI_UNAVAILABLE')
      await open()
      // The exact trusted loopback origin is fixed and the owner binds one
      // current instance after manual join; query strings never leave browser.
      const current = new URL(page.url())
      if (current.origin !== ORIGIN || current.pathname !== '/') throw fail('UNSUPPORTED_SESSION')
      const result = await page.evaluate(readSupervisedOwnerView, { kind })
      if (result?.error) throw fail(result.error)
      return result
    },
    close
  }
}
