- [x] **Improvement: organic fire sprite roots and bounded Canvas state changes**
  Bake an irregular flame footprint and a softly fading ground glow into the existing 1 MiB decoded atlas. Preserve all smoke, sparks, severity, visibility and simulation behavior; reuse the parent canvas transform across high-detail samples to avoid repeated state stack operations.
  TODO: `IMP-00560dbd7c7e4c26b74d02db41d9a977`
  Spec: [Configurable high detail fire](../../specs/2026-11-16-high-detail-fire.md)
