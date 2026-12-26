- [x] **Civilian launch visual polish** (IMP-f5f6568459694eb793967f938a9757dc)
  The map preview has layered optional smoke, independently growing and slightly inclined moving spacecraft, and a fixed departure/arrival top boundary that does not chase a scrolling camera.
  [Spec](../../specs/civilian-launch.md)

Original local launch (7 s) and landing (6 s) sound effects are registered with the existing effects mixer, positional playback and replay/stop lifecycle. The two separate level-matched ElevenLabs effects have been generated and validated in a private loopback game comparison; their source bytes remain outside the MIT repository pending the existing audio delivery gate. Public Dev uses the original local cues. Both private choices requested the correct launch and return asset with a running WebAudio context in Chromium.
