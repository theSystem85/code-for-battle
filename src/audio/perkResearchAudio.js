// IMP-1d3e78fe82b74e4ab3f97c8c04626c19 — local hold feedback; never simulation state.
import { onSoundVersionChange } from './soundVersionPreference.js'
import { benchmarkBlocksTutorial } from '../benchmark/tutorialGuard.js'
import {
  getEffectsVolume, onAudioSessionReset, onAudioVolumeChange,
  playFixedLoop, playFixedSound, stopFixedSound, updateFixedGain
} from '../sound.js'

const LOOP_VOLUME = 0.30
const COMPLETE_VOLUME = 0.60
let wanted = false
let generation = 0
let handle = null
let completionHandle = null
let completionPending = false

function invalidate() {
  generation++
  if (handle) stopFixedSound(handle)
  handle = null
  if (completionHandle) stopFixedSound(completionHandle)
  completionHandle = null
  completionPending = false
}

const audible = () => getEffectsVolume() > 0 && !benchmarkBlocksTutorial()

function start() {
  if (!wanted || !audible()) return
  const token = ++generation
  Promise.resolve(playFixedLoop('perkResearchLoop', LOOP_VOLUME, () => wanted && token === generation && audible())).then(next => {
    if (token !== generation || !wanted || getEffectsVolume() <= 0) {
      if (next) stopFixedSound(next)
    } else {
      handle = next
      updateFixedGain(handle, LOOP_VOLUME)
    }
  }).catch(() => {})
}

export function startPerkResearchAudio() {
  if (wanted) return
  wanted = true
  start()
}

export function stopPerkResearchAudio() {
  wanted = false
  invalidate()
}

export function completePerkResearchAudio() {
  stopPerkResearchAudio()
  const token = generation
  if (!audible()) return
  completionPending = true
  Promise.resolve(playFixedSound('perkResearchComplete', COMPLETE_VOLUME, () => token === generation && audible())).then(next => {
    if (token !== generation || !audible()) {
      if (next) stopFixedSound(next)
    } else {
      completionPending = false
      completionHandle = next
      updateFixedGain(completionHandle, COMPLETE_VOLUME)
    }
  }).catch(() => { if (token === generation) completionPending = false })
}

onAudioVolumeChange(() => {
  if (!wanted) {
    if (completionPending || completionHandle) {
      if (!audible()) invalidate()
      else updateFixedGain(completionHandle, COMPLETE_VOLUME)
    }
    return
  }
  if (getEffectsVolume() <= 0) invalidate()
  else if (handle) updateFixedGain(handle, LOOP_VOLUME)
  else {
    invalidate()
    start()
  }
})
onAudioSessionReset(stopPerkResearchAudio)

onSoundVersionChange(file => {
  if (!['perkResearchLoop.wav', 'perkResearchComplete.wav'].includes(file)) return
  invalidate()
  if (wanted) start()
})
