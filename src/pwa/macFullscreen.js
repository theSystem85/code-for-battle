// Desktop Chromium can ignore the manifest's fullscreen display mode. Its
// Fullscreen API requires a user gesture, so offer an explicit entry control.
export function initializeMacPwaFullscreen() {
  const { navigator } = window
  const isMac = /Macintosh|Mac OS X/.test(navigator.userAgent) && !/iPhone|iPad|iPod/.test(navigator.userAgent)
  const isChromium = /(?:Chrome|Chromium)\//.test(navigator.userAgent)
  const isInstalled = ['standalone', 'fullscreen'].some(mode => window.matchMedia(`(display-mode: ${mode})`).matches)
  if (!isMac || !isChromium || !isInstalled || !document.documentElement.requestFullscreen) return

  const button = document.createElement('button')
  button.type = 'button'
  button.className = 'mac-pwa-fullscreen'
  button.textContent = 'Enter fullscreen'
  button.title = 'Hide the app title bar'
  button.addEventListener('click', () => {
    document.documentElement.requestFullscreen().catch(() => {
      button.textContent = 'Fullscreen unavailable'
    })
  })
  const update = () => {
    button.hidden = Boolean(document.fullscreenElement)
    if (!button.hidden) button.textContent = 'Enter fullscreen'
  }
  document.addEventListener('fullscreenchange', update)
  document.body.append(button)
  update()
}
