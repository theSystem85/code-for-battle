- [ ] **Handle cancelled deferred sprite requests** (BUG-d658867ba79a41839b3d80f052377e4f)
  Camera demand changes can cancel background sprite requests without emitting an unhandled promise rejection.
  Spec: [Sprite streaming and fast-scroll performance analysis](../../specs/138-sprite-streaming-performance-analysis.md)
