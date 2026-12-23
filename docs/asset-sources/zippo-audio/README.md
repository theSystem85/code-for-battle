# Original Zippo presentation audio

These six newly created mono MP3 files in `public/sound` are independent of the existing ElevenLabs-derived sound pack. No copied source sound, voice sample, cloned voice, commercial service output, or model weights are distributed here. The generic fire ambience and soft fictional UI cue are deterministically synthesized original audio textures; the four English voice lines are original synthetic speech generated from text alone using the already installed offline Qwen3-TTS VoiceDesign model, not an imitation of any identifiable speaker. They are intended as in-game presentation assets, not recordings or reproductions of real equipment.

- `generate-effects.py`: procedural effects generation (NumPy, SciPy, libsndfile). No model, source recordings or network required.
- `render-voices.py`: offline pinned [MLX conversion](https://huggingface.co/mlx-community/Qwen3-TTS-12Hz-1.7B-VoiceDesign-bf16), revision `7d3824abff87e49756bb0f83fb5411de75d160c4`. The conversion and [upstream Qwen model](https://huggingface.co/Qwen/Qwen3-TTS-12Hz-1.7B-VoiceDesign) model cards identify the weights as Apache-2.0; the local pinned metadata agrees. Inference uses only original text instructions and no reference voice. No model files are part of CFB.
- `asset-provenance.json`: exact generation prompt, seed, file SHA-256, byte count and technical decoded QA. Technical checks do not replace a human subjective listening review.

| Asset | Line / role | Duration | RMS dBFS | Est. dBTP |
|---|---|---:|---:|---:|
| `zippoFireAmbience.mp3` | Generic decorative fire crackle, seamless loop | 4.00 s | -18.86 | -4.80 |
| `zippoFireCue.mp3` | Soft stylized UI air/crackle cue | 0.86 s | -20.62 | -2.73 |
| `zippoReady.mp3` | Zippo ready. | 0.85 s | -20.11 | -2.69 |
| `zippoSelect.mp3` | Zippo standing by. | 1.28 s | -18.86 | -4.15 |
| `zippoMove.mp3` | Copy. Moving out. | 1.63 s | -20.80 | -2.64 |
| `zippoAcknowledge.mp3` | Acknowledged. | 0.89 s | -19.79 | -2.55 |

All six binaries decode as 44.1 kHz mono MP3 with finite samples and no clipping. Estimated peaks use 4× resampling; the loop seam's decoded step is 0.261× the 95th-percentile ordinary adjacent sample step. Existing SFX volume/mute controls apply, and a single shared loop has capped gain. A separately generated commercial-provider equivalent may be auditioned privately, but is not checked in or activated by this change.
