- [x] **Prepare the satellite minimap after startup.** The schematic minimap remains usable while a bounded background visual job builds the satellite image; map replacement cancels stale jobs and frees image resources. OffscreenCanvas worker composes compact patches, with a matching main-thread idle fallback. No simulation, AI, gameplay, save schema or network protocol changes.
  - Spec: [Background satellite minimap](../../specs/background-satellite-minimap.md)

TODO: IMP-f70d02dca7db49ef8fc38919f863344c.
