// Prospective UI adapter. The game must mount this only for an actively
// authorized restore coordinator with verified world application callbacks.
// A missing peer is a waiting reservation, not an implicit AI handover.
export function renderResumableLobbyPanel(container, { status, coordinator, onError = () => {}, onUpdate = () => {}, confirmRelease = () => false }) {
  if (!container || !status || !coordinator) throw new Error('Resumable lobby is not available')
  container.replaceChildren()
  const heading = document.createElement('h3')
  heading.textContent = 'Resume saved multiplayer match'
  const list = document.createElement('ul')
  list.setAttribute('aria-live', 'polite')
  const action = (label, run) => {
    const button = document.createElement('button')
    button.type = 'button'
    button.textContent = label
    button.addEventListener('click', async() => {
      button.disabled = true
      try { onUpdate(await run()) } catch { onError('Could not complete the authorized resume action. Match stays paused.') }
      finally { if (button.isConnected) button.disabled = false }
    })
    return button
  }
  for (const seat of status.seats || []) {
    const item = document.createElement('li')
    item.textContent = `${seat.partyId}: ${seat.released ? 'Released by host' : seat.ready ? 'Ready' : 'Waiting for rejoin'}`
    if (!seat.released && status.state === 'waiting') {
      item.append(' ', action('Release seat', () => {
        if (!confirmRelease(seat.partyId)) return status
        return coordinator.releaseHostSeat(seat.partyId, true)
      }))
    }
    list.append(item)
  }
  const start = action('Start together', () => coordinator.startHost())
  start.disabled = status.state !== 'waiting' || !status.hostReady || (status.seats || []).some(seat => !seat.released && !seat.ready)
  container.append(heading, list, start)
}
