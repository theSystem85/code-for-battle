import { TILE_SIZE } from './config.js'
import { updatePowerSupply } from './buildings.js'
import { updateEnergyBar } from './ui/energyBar.js'
import { showNotification } from './ui/notifications.js'
import { broadcastGameCommand } from './network/gameCommandSync.js'
import { COMMAND_TYPES } from './network/commandTypes.js'
import { createReplayEntityReference, recordReplayCommand } from './replaySystem.js'
import {
  applyLocalBuildingPowerDisconnect,
  canToggleBuildingPowerDisconnect,
  isPowerDisconnectEligible
} from './game/buildingPowerDisconnect.js'

export function buildingPowerDisconnectHandler(e, gameState, gameCanvas) {
  if (!gameState.powerDisconnectMode) return false

  const owner = gameState.humanPlayer
  const mouseX = e.clientX - gameCanvas.getBoundingClientRect().left + gameState.scrollOffset.x
  const mouseY = e.clientY - gameCanvas.getBoundingClientRect().top + gameState.scrollOffset.y
  const tileX = Math.floor(mouseX / TILE_SIZE)
  const tileY = Math.floor(mouseY / TILE_SIZE)

  for (const building of gameState.buildings) {
    if (building.owner !== owner) continue
    if (tileX < building.x || tileX >= building.x + building.width || tileY < building.y || tileY >= building.y + building.height) {
      continue
    }

    if (!isPowerDisconnectEligible(building)) {
      showNotification('This building cannot be power-switched.')
      return true
    }

    if (!canToggleBuildingPowerDisconnect(building, owner, gameState)) {
      showNotification('Cannot change power for this building right now.')
      return true
    }

    const session = gameState.multiplayerSession
    if (session?.isRemote && session.localRole !== 'host') {
      if (session.status !== 'connected' || gameState.gamePaused) return true
      broadcastGameCommand(
        COMMAND_TYPES.BUILDING_POWER_DISCONNECT,
        { buildingId: building.id, disconnected: !building.powerDisconnected },
        owner
      )
      showNotification(building.powerDisconnected ? 'Power restore requested.' : 'Power disconnect requested.')
      return true
    }

    const toggled = applyLocalBuildingPowerDisconnect(building, owner, gameState)
    if (toggled) {
      updatePowerSupply(gameState.buildings, gameState)
      // FEAT-9c1a1d9c6dbf45d3a0682e876792488a: refresh both HUD balances now, not on the next game-loop tick.
      updateEnergyBar(gameState, { updateLowEnergyMode: false })
      if (gameState.replay?.recordingActive && !gameState.multiplayerSession?.isRemote) {
        recordReplayCommand(
          {
            type: COMMAND_TYPES.BUILDING_POWER_DISCONNECT,
            owner,
            targetRef: createReplayEntityReference(building),
            disconnected: building.powerDisconnected
          },
          { source: 'human' }
        )
      }
    }
    return toggled
  }

  showNotification('Select one of your ordinary civilian buildings.')
  return true
}
