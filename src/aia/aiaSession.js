// Session-support gate for AIA.
//
// Canonical TODO: FEAT-13b637dcecd34cd18c1e5dcdd363d411 (see specs/aia-player-assistant.md).
//
// AIA only runs in an ordinary local/single-player session on the host:
// never in replay, spectator, map editor, remote-client, AI/LLM-controlled
// party or any multiplayer-active session ("unsupported multiplayer"). The
// gate reuses the existing ordinary-local-scope helpers so AIA and the
// ordinary voice/service features agree on what counts as local play.

import { isHost } from '../network/gameCommandSync.js'
import { isOrdinaryLocalGameScope } from '../game/scopedProductionLedger.js'
import { isMultiplayerActive } from '../pwa/liveUpdate.js'
import { isEffectivelyOffline } from '../pwa/offlineState.js'

export const AIA_SESSION_BLOCK = Object.freeze({
  OK: null,
  NOT_STARTED: 'not-started',
  GAME_OVER: 'game-over',
  PAUSED: 'paused',
  DEFEATED: 'defeated',
  EDITOR: 'map-editor',
  REPLAY: 'replay',
  SPECTATOR: 'spectator',
  MULTIPLAYER: 'multiplayer',
  REMOTE_CLIENT: 'remote-client',
  NOT_HOST: 'not-host',
  OFFLINE: 'offline',
  HIDDEN: 'hidden'
})

function documentVisible() {
  if (typeof document === 'undefined') return true
  return document.visibilityState !== 'hidden'
}

/**
 * @param {object} state game state (read-only)
 * @param {{ checkVisibility?: boolean }} [options]
 * @returns {string|null} null when the session supports AIA, otherwise a block code
 */
export function resolveAiaSessionBlock(state, options = {}) {
  if (!state || state.gameStarted !== true) return AIA_SESSION_BLOCK.NOT_STARTED
  if (state.gameOver) return AIA_SESSION_BLOCK.GAME_OVER
  if (state.gamePaused) return AIA_SESSION_BLOCK.PAUSED
  if (state.localPlayerDefeated) return AIA_SESSION_BLOCK.DEFEATED
  if (state.mapEditMode) return AIA_SESSION_BLOCK.EDITOR
  if (state.replayMode || state.replay?.recordingActive) return AIA_SESSION_BLOCK.REPLAY
  if (state.isSpectator) return AIA_SESSION_BLOCK.SPECTATOR
  if (state.multiplayerSession?.isRemote) return AIA_SESSION_BLOCK.REMOTE_CLIENT
  if (isMultiplayerActive(state)) return AIA_SESSION_BLOCK.MULTIPLAYER
  if (!isOrdinaryLocalGameScope(state)) return AIA_SESSION_BLOCK.MULTIPLAYER
  if (!isHost()) return AIA_SESSION_BLOCK.NOT_HOST
  if (isEffectivelyOffline()) return AIA_SESSION_BLOCK.OFFLINE
  if (options.checkVisibility !== false && !documentVisible()) return AIA_SESSION_BLOCK.HIDDEN
  return AIA_SESSION_BLOCK.OK
}

export function isAiaSessionSupported(state, options) {
  return resolveAiaSessionBlock(state, options) === AIA_SESSION_BLOCK.OK
}
