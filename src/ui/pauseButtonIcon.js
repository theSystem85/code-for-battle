// Preserve the historical state text for existing integrations, but render the
// control with a white CSS shape rather than an OS-dependent emoji glyph.
export function setGamePauseIcon(paused, doc = globalThis.document) {
  const button = doc?.getElementById('pauseBtn')
  const icon = button?.querySelector('.play-pause-icon')
  if (!icon) return
  icon.textContent = paused ? '▶' : '⏸'
  icon.dataset.playbackIcon = paused ? 'play' : 'pause'
  button.setAttribute('aria-label', paused ? 'Resume game' : 'Pause game')
}
