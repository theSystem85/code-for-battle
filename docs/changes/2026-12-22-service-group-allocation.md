- [x] **Bugfix: independent, compatible service queues from AGF drag boxes**
  A target and resource combination has one selected compatible provider. Helicopters and ambulances share the same crew-resource allocator, while other resource requests remain independent. Per-helper queues preserve recipient order, and explicit service queue assignments are replayable and saved.
  TODO: `BUG-1541cb0fc75d4c9e972d7038e38d58bb`
  Spec: `specs/rescue-helicopter-support.md`
