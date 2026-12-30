# Spec 022: Mobile Portrait Sidebar Expand Button

## Overview

In mobile portrait condensed mode, the bottom sidebar should not expand when users swipe up, as this conflicts with the drag-to-build feature. Instead, a dedicated expand button is provided to toggle the sidebar between condensed and expanded states.

## Goals

- Prevent accidental sidebar expansion when users are dragging to build units
- Provide clear, intentional control over sidebar expansion in portrait mode
- Maintain consistency with landscape mode sidebar controls

## Design

### Swipe Gesture Removal

The `expand-from-bar` swipe gesture has been removed from the build bar area:
- Users can no longer swipe up from the build bar to expand the sidebar
- This prevents conflicts with the drag-to-build feature
- Vertical swipes in the build area are now exclusively for building placement

### Expand Button

A new button is added to the portrait mode action row:

**Location:** In `#mobilePortraitActions` container above the condensed bottom bar  
**Visual Style:** Matches other action buttons (minimap, menu buttons)  
**Icon:** Three horizontal lines (☰)  
**Dimensions:** `var(--mobile-action-size)` width and height  
**Position:** Leftmost button using `order: -2` in flexbox  
**Classes:** `action-button icon-button` for consistent styling

### Behavior

**Click Action:**
- Toggles `sidebar-condensed` class on document body
- Expands sidebar to show full production interface when condensed
- Condenses sidebar back to bottom bar when expanded

**Visibility:**
- Only visible in `body.mobile-portrait.sidebar-condensed` mode
- Hidden in landscape mode and when sidebar is expanded in portrait mode
- Positioned in horizontal action row above the condensed bottom bar
- Appears alongside minimap toggle and menu buttons

### Initial Render Fallback (Mobile Portrait)

Before JS runs and applies `mobile-portrait` / `mobile-landscape` body classes, CSS defaults can briefly render the desktop-expanded sidebar.  
To prevent this first-paint flash on mobile portrait devices:
- Add a mobile portrait media-query fallback for coarse-pointer devices
- Apply the fallback only while body has neither `mobile-portrait` nor `mobile-landscape`
- Default that pre-init state to condensed behavior by translating the sidebar off-screen
- Force canvases to full width (`left: 0; width: 100%`) during this pre-init window
- Keep desktop default behavior unchanged (expanded sidebar)

## Technical Implementation

### Files Modified

1. **src/main.js**
   - Removed `expand-from-bar` gesture detection in `handleTouchStart`
   - Removed `expand-from-bar` handling in `handleTouchMove`
   - Removed `expand-from-bar` completion logic in `endSwipe`
   - Added `sidebarExpandButton` to `mobileLayoutState`
   - Added button initialization in `ensureMobileLayoutElements`
   - Added click event listener to toggle `sidebar-condensed` state

2. **index.html** — `mobilePortraitActions` container (above condensed bar)
   - Uses `action-button icon-button` classes
   - Includes ARIA labels and hamburger icon

3. **style.css**
   - Set display rules for portrait condensed mode only
   - Applied `order: -2` to position button leftmost in action row
   - Inherits styling from existing action button classes
   - Applied icon rotation for vertical orientation

4. **styles/base.css**
   - Added a mobile portrait media-query fallback for first paint
   - Scoped fallback to `body:not(.mobile-landscape):not(.mobile-portrait)`
   - Applied condensed-equivalent default sidebar/canvas layout until JS initializes body classes

### State Management

```javascript
mobileLayoutState = {
  // ... existing properties
  sidebarExpandButton: null,
  sidebarExpandButtonListenerAttached: false
}
```

## User Experience

### Before (Issue)
- Users attempting to drag-build units would accidentally trigger sidebar expansion
- Swipe-up gesture conflicted with vertical drag movements for building placement
- No clear way to intentionally expand sidebar without triggering drag-to-build

### After (Solution)
- Drag-to-build works reliably without accidental sidebar expansion
- Clear, visible button provides intentional control over sidebar state
- Consistent with landscape mode's button-based sidebar controls

## Edge Cases

- Button is properly hidden when sidebar is in expanded or collapsed states
- Event listeners are properly attached/detached when DOM elements change
- Button state remains consistent across orientation changes
- Click events are prevented from propagating to canvas or build menu

## Testing Checklist

- [ ] Button appears only in portrait condensed mode
- [ ] Button toggles sidebar between condensed and expanded states
- [ ] Drag-to-build works without expanding sidebar
- [ ] Horizontal swipe from left edge still expands condensed sidebar
- [ ] Button has proper hover/active states
- [ ] ARIA labels are correct and announced by screen readers
- [ ] No console errors when toggling sidebar state
- [ ] Works across different mobile device sizes
- [ ] On mobile portrait startup, expanded sidebar is not visible before JS layout initialization
- [ ] Desktop startup still renders expanded sidebar by default

## Related Specifications

- Spec 021: Tutorial System (mobile portrait layout considerations)
- Mobile layout system in general (landscape/portrait modes)
- Build menu drag-to-place functionality

Current location note (descriptive): the expand-button state, initialization and click handler now live in `src/ui/mobileLayout.js` (`mobileLayoutState`, element lookup, `setSidebarCondensed` toggle with portrait guard) and the display rules in `styles/base.css` (`body.mobile-portrait.sidebar-condensed` selector, `order: -2`); `src/main.js` was split into orchestrator, mobile-layout and device-lifecycle modules by commit `b841c4c5a` (2026-01-31). The entries above preserve the original file attribution. Recorded as a finding in [Qwen batch 2](../docs/spec-audit-qwen-batch2.md) row 9.

Audit evidence: [Qwen batch 2](../docs/spec-audit-qwen-batch2.md) rows 8–9 re-checked the portrait expand button and the removed `expand-from-bar` swipe/fallback against source and test sources at commit `bb00b65e12a3d1d23a9c3bca58da525fde90dc7e`; references re-verified unchanged at `11a71a7b8718170f87de3d69f604243d08c01ec6`. [Qwen batch 3](../docs/spec-audit-qwen-batch3.md) repaired the garbled Files Modified fragments and added the current-location note (descriptive only; no requirement changed). Non-normative evidence snapshot: no tests were run for it and no manual QA is claimed; open findings and limitations stay in the report.
