- [x] **Keep native-density road fringes identical between direct and chunk rendering (E00083).**
  Prepare the 16 33 px fringe variants once at asset load, then draw them without rescaling on integer-aligned native-density canvases. Scaled, rotated and fractional cases keep their original path.
  Spec: none.

  Verification: E00083 exact pixel equality before and after the edit, and neighboring shoreline E00084, in the local pinned Chromium. Renderer unit coverage exercised organic terrain, cached terrain, water and shoreline paths. The atlas adds about 70 KiB per organic-terrain instance; the native path still issues one draw per fringe and one transform lookup per base-layer bake. No qualifying on-screen 60 FPS benchmark was run; performance acceptance is pending.
