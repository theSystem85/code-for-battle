import { gameState } from '../gameState.js'
import { createReleaseDigest, getManualReleaseDigest } from './releaseDigest.js'

const DOCS_URL = '/docs/user-documentation.html'

function isStandalone() {
  return document.body.classList.contains('pwa-standalone') || window.navigator.standalone === true || window.matchMedia?.('(display-mode: standalone)').matches
}

function pauseForDocument() {
  if (!isStandalone()) return
  gameState.gamePaused = true
  const icon = document.querySelector('#pauseBtn .play-pause-icon')
  if (icon) icon.textContent = '▶'
}

function closeDocsModal(modal) {
  if (!modal) return
  modal.classList.add('hidden')
  modal.setAttribute('aria-hidden', 'true')
  modal.returnFocus?.focus()
}

function openDocsModal(modal, iframe, section = '', url = DOCS_URL) {
  if (!modal) return
  pauseForDocument()
  modal.returnFocus = document.activeElement
  if (iframe && iframe.dataset.loaded !== 'true') {
    iframe.addEventListener('load', () => {
      let doc
      try { doc = iframe.contentDocument } catch { return }
      if (!doc?.body) return
      doc.addEventListener('keydown', event => {
        if (event.key === 'Escape') closeDocsModal(modal)
      })
      doc.addEventListener('click', event => {
        const link = event.target.closest('a')
        if (link && new URL(link.href).origin === window.location.origin && new URL(link.href).pathname === '/') {
          event.preventDefault()
          closeDocsModal(modal)
        }
      })
      if (doc.location.pathname !== DOCS_URL || doc.getElementById('userManualReleaseDigest')) return
      const component = createReleaseDigest(getManualReleaseDigest())
      component.root.id = 'userManualReleaseDigest'
      component.root.classList.add('wrap')
      const target = doc.querySelector('.wrap') || doc.body
      target.insertBefore(doc.adoptNode(component.root), target.querySelector('.game-back-link:last-child'))
    })
    iframe.dataset.loaded = 'true'
  }
  const destination = section ? `${url}#${encodeURIComponent(section)}` : url
  if (iframe && iframe.getAttribute('src') !== destination) iframe.src = destination
  const title = document.getElementById('userDocsTitle')
  if (title) title.textContent = url === DOCS_URL ? 'User documentation' : 'Information'
  if (iframe) iframe.title = title?.textContent || 'Information'
  modal.classList.remove('hidden')
  modal.setAttribute('aria-hidden', 'false')
  document.getElementById('userDocsCloseBtn')?.focus()
}

export function initUserDocs() {
  const modal = document.getElementById('userDocsModal')
  if (!modal) return

  const iframe = document.getElementById('userDocsFrame')
  const closeBtn = document.getElementById('userDocsCloseBtn')
  const sidebarBtn = document.getElementById('userDocsBtn')

  const bindOpen = (button) => {
    if (!button || button.dataset.docsBound === 'true') return
    button.dataset.docsBound = 'true'
    button.addEventListener('click', () => openDocsModal(modal, iframe))
  }

  bindOpen(sidebarBtn)

  document.addEventListener('visibilitychange', () => {
    if (document.hidden) pauseForDocument()
  })
  document.addEventListener('click', event => {
    if (!isStandalone()) return
    const link = event.target.closest('a[href]')
    if (!link || link.hasAttribute('download')) return
    const url = new URL(link.href, window.location.href)
    if (url.origin !== window.location.origin || url.pathname === '/') return
    if (link.target !== '_blank' && !url.pathname.startsWith('/docs/')) return
    event.preventDefault()
    openDocsModal(modal, iframe, '', url.href)
  }, true)


  closeBtn?.addEventListener('click', () => closeDocsModal(modal))

  modal.addEventListener('click', (event) => {
    if (event.target === modal) {
      closeDocsModal(modal)
    }
  })

  document.addEventListener('keydown', (event) => {
    if (modal.classList.contains('hidden')) return
    event.stopImmediatePropagation()
    if (event.key === 'Escape') closeDocsModal(modal)
  }, true)

  window.openUserDocs = section => openDocsModal(modal, iframe, typeof section === 'string' ? section : '')
}
