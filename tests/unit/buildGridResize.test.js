import { beforeEach, describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import {
  BUILD_GRID_BELOW_RESERVE_PX,
  BUILD_GRID_HANDLE_HEIGHT_PX,
  BUILD_GRID_HEIGHT_STORAGE_KEY,
  bindBuildGridResize,
  clampBuildGridMaxHeight,
  readStoredBuildGridHeight,
  resolveBuildGridLimits,
  sidebarScrollDeltaForNestedGesture
} from '../../src/ui/buildGridResize.js'
import { getStoredItem, resetGameStorageForTests } from '../../src/storage/indexedDbStorage.js'

const sidebarCss = readFileSync(resolve('styles/sidebar.css'), 'utf8')

function limitsFor({ rowSize = 48, gap = 5, scrollport = 400, handleHeight = BUILD_GRID_HANDLE_HEIGHT_PX } = {}) {
  return resolveBuildGridLimits({
    rowSize,
    gap,
    scrollport,
    handleHeight,
    belowReserve: BUILD_GRID_BELOW_RESERVE_PX
  })
}

describe('build grid height limits', () => {
  it('[U07423] keeps at least one row and leaves room below the list', () => {
    const limits = limitsFor()
    expect(limits.min).toBe(48)
    expect(limits.max).toBe(400 - 32 - BUILD_GRID_BELOW_RESERVE_PX)
    expect(clampBuildGridMaxHeight(12, limits)).toBe(48)
    expect(clampBuildGridMaxHeight(900, limits)).toBe(limits.max)
    expect(clampBuildGridMaxHeight(180, limits)).toBe(180)
    expect(clampBuildGridMaxHeight(Number.NaN, limits)).toBe(48 * 3 + 5 * 2)
  })

  it('[U07424] prefers one row when the viewport cannot fit the reserve', () => {
    const limits = limitsFor({ scrollport: 100 })
    expect(limits.max).toBe(limits.min)
    expect(clampBuildGridMaxHeight(400, limits)).toBe(48)
  })

  it('[U07425] rejects stored values that are not a positive height', () => {
    expect(readStoredBuildGridHeight(null)).toBeNull()
    expect(readStoredBuildGridHeight('')).toBeNull()
    expect(readStoredBuildGridHeight('nope')).toBeNull()
    expect(readStoredBuildGridHeight('0')).toBeNull()
    expect(readStoredBuildGridHeight('220')).toBe(220)
  })

  it('[U07426] forwards a nested swipe only when the build list is at that edge', () => {
    expect(sidebarScrollDeltaForNestedGesture({
      deltaY: 24, scrollTop: 40, clientHeight: 100, scrollHeight: 300
    })).toBe(0)
    expect(sidebarScrollDeltaForNestedGesture({
      deltaY: 24, scrollTop: 200, clientHeight: 100, scrollHeight: 300
    })).toBe(24)
    expect(sidebarScrollDeltaForNestedGesture({
      deltaY: -16, scrollTop: 0, clientHeight: 100, scrollHeight: 300
    })).toBe(-16)
    expect(sidebarScrollDeltaForNestedGesture({
      deltaY: 16, scrollTop: 0, clientHeight: 100, scrollHeight: 80
    })).toBe(0)
  })

  it('[U07427] styles a slim divider grip with a 32px hit area that does not scroll with the page', () => {
    expect(sidebarCss).toMatch(/#buildGridResizeHandle[\s\S]*touch-action:\s*none/)
    expect(sidebarCss).toMatch(/#sidebar\.expanded-left-sidebar #buildGridResizeHandle \{[^}]*min-height:\s*32px/)
    expect(sidebarCss).toMatch(/#sidebar\.expanded-left-sidebar #buildGridResizeHandle \{[^}]*background:\s*transparent/)
    expect(sidebarCss).toMatch(/#buildGridResizeHandle::before \{[^}]*height:\s*1px/)
    expect(sidebarCss).toMatch(/\.build-grid-resize-handle__grip \{[^}]*border-radius:\s*4px/)
    expect(sidebarCss).toMatch(/\.build-grid-resize-handle__grip \{[^}]*background-size:\s*12px 1px/)
    expect(sidebarCss).toMatch(/--build-grid-max-height/)
    expect(sidebarCss).toMatch(/overscroll-behavior-y:\s*contain/)
  })
})

describe('build grid height persistence', () => {
  let controller
  let scrollport

  beforeEach(() => {
    controller?.destroy()
    resetGameStorageForTests({})
    scrollport = 400
    document.body.innerHTML = `
      <div id="sidebar" class="expanded-left-sidebar">
        <div id="sidebarScroll">
          <div id="productionArea">
            <div id="production">
              <div id="productionTabContent">
                <div id="buildingsTabContent" class="tab-content active" style="row-gap: 5px">
                  <button class="production-button" type="button">Power</button>
                </div>
              </div>
              <div id="buildGridResizeHandle" role="separator" tabindex="0"></div>
            </div>
          </div>
          <div id="speedControl">Speed</div>
        </div>
      </div>`
    const button = document.querySelector('.production-button')
    button.getBoundingClientRect = () => ({ height: 48, width: 48, top: 0, left: 0, right: 48, bottom: 48 })
    const sidebarScroll = document.getElementById('sidebarScroll')
    Object.defineProperty(sidebarScroll, 'clientHeight', { configurable: true, get: () => scrollport })
    const grid = document.getElementById('buildingsTabContent')
    Object.defineProperty(grid, 'clientHeight', { configurable: true, get: () => 100 })
    Object.defineProperty(grid, 'scrollHeight', { configurable: true, get: () => 300 })
    controller = bindBuildGridResize()
  })

  it('[U07428] restores a stored height and clamps it again when the sidebar gets shorter', () => {
    controller.destroy()
    resetGameStorageForTests({ [BUILD_GRID_HEIGHT_STORAGE_KEY]: '250' })
    controller = bindBuildGridResize()
    const sidebar = document.getElementById('sidebar')
    expect(sidebar.style.getPropertyValue('--build-grid-max-height')).toBe('250px')

    scrollport = 140
    window.dispatchEvent(new Event('resize'))
    expect(sidebar.style.getPropertyValue('--build-grid-max-height')).toBe('48px')
    expect(getStoredItem(BUILD_GRID_HEIGHT_STORAGE_KEY)).toBe('250')

    scrollport = 400
    window.dispatchEvent(new Event('resize'))
    expect(sidebar.style.getPropertyValue('--build-grid-max-height')).toBe('250px')
  })

  it('[U07429] saves the dragged height in IndexedDB storage', () => {
    const handle = document.getElementById('buildGridResizeHandle')
    handle.dispatchEvent(new window.PointerEvent('pointerdown', { pointerId: 1, clientY: 100, button: 0, bubbles: true }))
    handle.dispatchEvent(new window.PointerEvent('pointermove', { pointerId: 1, clientY: 160, bubbles: true, cancelable: true }))
    handle.dispatchEvent(new window.PointerEvent('pointerup', { pointerId: 1, clientY: 160, bubbles: true }))
    expect(document.getElementById('sidebar').style.getPropertyValue('--build-grid-max-height')).toBe('214px')
    expect(getStoredItem(BUILD_GRID_HEIGHT_STORAGE_KEY)).toBe('214')
    expect(handle.getAttribute('aria-valuenow')).toBe('214')
  })

  it('[U07430] scrolls the sidebar when a touch or wheel continues past the build list', () => {
    const button = document.querySelector('.production-button')
    const grid = document.getElementById('buildingsTabContent')
    const sidebarScroll = document.getElementById('sidebarScroll')
    grid.scrollTop = 200
    button.dispatchEvent(new window.WheelEvent('wheel', { deltaY: 30, bubbles: true }))
    expect(sidebarScroll.scrollTop).toBe(30)

    grid.scrollTop = 40
    button.dispatchEvent(new window.WheelEvent('wheel', { deltaY: 30, bubbles: true }))
    expect(sidebarScroll.scrollTop).toBe(30)

    const point = (clientY) => ({ identifier: 7, clientY, target: button })
    const touch = (type, clientY) => {
      const event = new Event(type, { bubbles: true, cancelable: true })
      event.changedTouches = [point(clientY)]
      event.touches = [point(clientY)]
      return event
    }
    grid.scrollTop = 200
    button.dispatchEvent(touch('touchstart', 180))
    button.dispatchEvent(touch('touchmove', 150))
    expect(sidebarScroll.scrollTop).toBe(60)

    const handleMove = new Event('touchmove', { bubbles: true, cancelable: true })
    handleMove.changedTouches = []
    document.getElementById('buildGridResizeHandle').dispatchEvent(handleMove)
    expect(handleMove.defaultPrevented).toBe(true)
  })
})
