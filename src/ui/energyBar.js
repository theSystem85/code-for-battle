// energyBar.js
// Handle energy bar display and management

import { readOwnerReceiverDisplaySnapshot } from '../game/civilianReceiver.js'
import { gameState } from '../gameState.js'
import { updateEnergyBreakdownTooltip } from './energyBreakdownTooltip.js'
import { linearFillGradientCss } from '../utils/statusBarGradient.js'

function getEnergyBarGradient(startColor, endColor) {
  return linearFillGradientCss(startColor, endColor, 90)
}

// Add power indicator to sidebar with energy bar
export function addPowerIndicator(state = gameState, options) {
  // Get the energy bar container that's already in the HTML
  const energyBarContainer = document.getElementById('energyBarContainer')
  if (!energyBarContainer) {
    return
  }

  // Clear any existing content to prevent duplicates
  energyBarContainer.innerHTML = ''

  const energyTrack = document.createElement('div')
  energyTrack.id = 'energyBarTrack'
  energyTrack.className = 'energy-bar-track'
  energyTrack.style.position = 'absolute'
  energyTrack.style.left = '0'
  energyTrack.style.bottom = '0'
  energyTrack.style.width = '100%'
  energyTrack.style.height = '14px' // 2px higher than before
  energyTrack.style.backgroundColor = 'rgba(12, 12, 12, 0.85)'
  energyTrack.style.borderRadius = '0'
  energyTrack.style.overflow = 'hidden'

  // Create energy bar
  const energyBar = document.createElement('div')
  energyBar.id = 'energyBar'
  energyBar.style.position = 'absolute'
  energyBar.style.top = '0'
  energyBar.style.left = '0'
  energyBar.style.height = '100%'
  energyBar.style.width = '100%'
  energyBar.style.background = getEnergyBarGradient('#3f8f44', '#7ce284')

  // Create energy text/value overlay
  const energyText = document.createElement('div')
  energyText.id = 'energyText'
  energyText.className = 'energy-bar-value'
  energyText.style.position = 'absolute'
  energyText.style.top = '0'
  energyText.style.left = '0'
  energyText.style.width = '100%'
  energyText.style.height = '100%'
  energyText.style.display = 'flex'
  energyText.style.alignItems = 'center'
  energyText.style.justifyContent = 'center'
  energyText.style.fontSize = '12px'
  energyText.style.fontWeight = '600'
  energyText.style.textShadow = '0 0 3px #000'
  energyText.style.color = '#fff'
  energyText.textContent = '0 MW'

  energyTrack.appendChild(energyBar)
  energyTrack.appendChild(energyText)

  // Add elements to container
  energyBarContainer.appendChild(energyTrack)

  // Make sure the container itself is visible and properly styled
  energyBarContainer.style.display = 'block'
  energyBarContainer.style.visibility = 'visible'
  energyBarContainer.style.position = 'relative'
  energyBarContainer.style.overflow = 'visible'
  energyBarContainer.style.margin = '0'
  energyBarContainer.style.padding = '0'

  // Rebuilding the HUD must not reset the already-calculated grid balance.
  updateEnergyBar(state, options)
}

// Update the energy bar display
export function updateEnergyBar(state = gameState, { updateLowEnergyMode = true } = {}) {
  const energyBar = document.getElementById('energyBar')
  const energyText = document.getElementById('energyText')
  const mobileEnergyBar = document.getElementById('mobileEnergyBar')
  const mobileEnergyValue = document.getElementById('mobileEnergyValue')

  if (!energyBar || !energyText) {
    // Try to recreate the energy bar if not found
    if (document.getElementById('energyBarContainer')) {
      addPowerIndicator(state, { updateLowEnergyMode })
    }
    return
  }

  // Use player-specific power values
  const privateGrid = readOwnerReceiverDisplaySnapshot(state)?.grid
  const totalProduction = privateGrid?.production ?? (state.playerTotalPowerProduction || 0)
  const totalConsumption = privateGrid?.consumption ?? (state.playerPowerConsumption || 0)

  // Display energy production value
  energyText.textContent = `${totalProduction - totalConsumption} MW`
  if (mobileEnergyValue) {
    mobileEnergyValue.textContent = `${totalProduction - totalConsumption} MW`
  }

  // Calculate percentage of energy remaining
  let energyPercentage = 100
  if (totalProduction > 0) {
    energyPercentage = Math.max(0, 100 - (totalConsumption / totalProduction) * 100)
  } else if (totalConsumption > 0) {
    // If no production but consumption exists
    energyPercentage = 0
  }

  // Update bar width
  energyBar.style.width = `${energyPercentage}%`
  if (mobileEnergyBar) {
    const isPortraitCondensed = document?.body?.classList.contains('mobile-portrait')
      && document.body.classList.contains('sidebar-condensed')
    const horizontalStatus = document?.body?.classList.contains('pwa-standalone')
      || document?.body?.classList.contains('native-shell')
    if (isPortraitCondensed && !horizontalStatus) {
      mobileEnergyBar.style.height = `${energyPercentage}%`
      mobileEnergyBar.style.width = '100%'
      mobileEnergyBar.style.top = 'auto'
      mobileEnergyBar.style.bottom = '0'
    } else {
      mobileEnergyBar.style.width = `${energyPercentage}%`
      mobileEnergyBar.style.height = '100%'
      mobileEnergyBar.style.top = '0'
      mobileEnergyBar.style.bottom = '0'
    }
  }

  // Update bar color based on percentage thresholds
  if (energyPercentage <= 10) {
    // Below 10% - Red
    energyBar.style.background = getEnergyBarGradient('#c9352b', '#ff8a80')
    if (mobileEnergyBar) {
      mobileEnergyBar.style.background = getEnergyBarGradient('#c9352b', '#ff8a80')
    }
  } else if (energyPercentage <= 25) {
    // Below 25% - Orange
    energyBar.style.background = getEnergyBarGradient('#d57b00', '#ffc46b')
    if (mobileEnergyBar) {
      mobileEnergyBar.style.background = getEnergyBarGradient('#d57b00', '#ffc46b')
    }
  } else if (energyPercentage <= 50) {
    // Below 50% - Yellow
    energyBar.style.background = getEnergyBarGradient('#cbbb2f', '#fff48a')
    if (mobileEnergyBar) {
      mobileEnergyBar.style.background = getEnergyBarGradient('#cbbb2f', '#fff48a')
    }
  } else {
    // Above 50% - Green
    energyBar.style.background = getEnergyBarGradient('#3f8f44', '#7ce284')
    if (mobileEnergyBar) {
      mobileEnergyBar.style.background = getEnergyBarGradient('#3f8f44', '#7ce284')
    }
  }

  updateEnergyBreakdownTooltip(state)

  // Keep the existing periodic update behavior. An explicit UI refresh after
  // a power switch must not override the grid calculation's runtime flags.
  if (updateLowEnergyMode && !privateGrid) {
    state.lowEnergyMode = energyPercentage <= 10
  }
}
