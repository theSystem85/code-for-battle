import { gameState } from '../gameState.js'
import { TILE_SIZE } from '../config.js'
import { getStoredItem, setStoredItem } from '../storage/indexedDbStorage.js'
import { chapterIndex, chapters } from '../missions/tideglass.js'
import { findPlayerBuilding, findPlayerUnit, focusCameraOnPoint, focusCameraOnUnit, getTextForDevice } from './tutorialSystem/helpers.js'
import clips from '../missions/tideglassClips.json'
import '../../styles/tideglass.css'

const key = 'cfb.tideglass.completed.v1'
let completed = 0
function progress() {
  try {
    const saved = Number(getStoredItem(key))
    if (Number.isInteger(saved) && saved <= chapters.length) completed = Math.max(saved, completed)
  } catch { /* Session progress remains available without storage. */ }
  return completed
}

function element(parent, tag, text, className = '') {
  const node = document.createElement(tag)
  node.className = className
  node.textContent = text
  parent.append(node)
  return node
}

function button(parent, label, action, primary = false) {
  const node = element(parent, 'button', label, 'tutorial-button tutorial-button--' + (primary ? 'primary' : 'ghost'))
  node.type = 'button'
  node.onclick = action
  return node
}

// FEAT-4c74b66c3fd5487aa1c6b5816900668c • No media requests until a local master is cleared.
function dispatch(panel, id, dialogue) {
  const shot = clips.shots.find(s => s.id === id)
  element(panel, 'p', dialogue, 'dispatch')
  if (shot?.status !== 'cleared') return
  const video = element(panel, 'video', '')
  video.controls = true
  video.playsInline = true
  video.src = shot.path
  video.onerror = () => video.remove()
}

function panelFor(title, kicker) {
  const panel = document.getElementById('tideglass')
  panel.close()
  panel.replaceChildren()
  element(panel, 'small', kicker)
  element(panel, 'h2', title).id = 'tideglassHeading'
  panel.onclose = () => panel.querySelector('video')?.pause()
  panel.showModal()
  return panel
}

function locate(type) {
  const unit = findPlayerUnit(type)
  if (unit) return focusCameraOnUnit(unit)
  const b = findPlayerBuilding(type)
  if (b) focusCameraOnPoint({ x: (b.x + b.width / 2) * TILE_SIZE, y: (b.y + b.height / 2) * TILE_SIZE })
}

export function showLog(start) {
  const index = chapterIndex(gameState)
  if (index < 0) return
  const tutorial = window.tutorialSystem
  if (!tutorial?.active) tutorial?.clearHighlight()
  const chapter = chapters[index]
  const dock = document.getElementById('tideglassDock')
  dock.hidden = false
  dock.textContent = 'Check log · ' + (index + 1) + '/10'
  dock.onclick = () => showLog(start)
  const checks = chapter.goals.map(([, check]) => Boolean(check(gameState)))
  const done = checks.every(Boolean)
  const last = index === chapters.length - 1
  const panel = panelFor(chapter.title, done ? (last ? 'Tideglass • Journey complete' : 'Chapter complete') : 'Tideglass / ' + (index + 1) + ' of 10')
  dispatch(panel, chapter.id + (done ? '-b' : '-a'), done ? chapter.update : chapter.opening)
  const list = element(panel, 'ul', '')
  chapter.goals.forEach(([goal], i) => element(list, 'li', (checks[i] ? '✓ ' : '○ ') + goal))
  if (done) {
    completed = Math.max(progress(), index + 1)
    try { setStoredItem(key, completed) } catch { element(panel, 'p', 'Unlocks available for this session only.') }
    if (!last) button(panel, 'Next · ' + chapters[index + 1].title, () => start(index + 1), true)
  } else {
    element(panel, 'p', chapter.hint)
    element(panel, 'p', getTextForDevice({ text: {
      desktop: 'Click Check log after the work is finished.',
      mobile: 'Tap Check log when finished. Use Menu for Save/Load.'
    } }), 'tutorial-hint')
    button(panel, 'Find & play', () => {
      panel.close()
      locate(chapter.focus)
      const cue = chapter.cues[checks.indexOf(false)]
      if (cue && !tutorial?.active) tutorial?.highlightStep({ highlightSelector: cue })
    }, true)
  }
  button(panel, done ? 'Replay' : 'Restart', () => start(index))
  button(panel, 'Chapters', () => showChapters(start))
  button(panel, 'Back to map', () => panel.close())
}

export function showChapters(start) {
  const count = progress()
  const panel = panelFor('Tideglass', 'Single-party campaign • ' + count + '/10 complete')
  element(panel, 'p', 'Help Nell bring her brother’s ferry home. Starting a chapter replaces the current map. Save first to resume from Save/Load.')
  const list = element(panel, 'div', '', 'chapters')
  chapters.forEach(({ title }, index) => {
    const label = index < count ? 'Replay' : index === count ? 'Start' : 'Locked'
    button(list, (index + 1) + ' · ' + title + ' — ' + label, () => start(index), index === count).disabled = index > count
  })
  button(panel, 'Close', () => panel.close())
}
