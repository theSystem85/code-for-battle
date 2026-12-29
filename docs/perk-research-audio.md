# Perk unlock audio

Canonical TODO: IMP-1d3e78fe82b74e4ab3f97c8c04626c19.

The existing two-second perk unlock hold (command and research trees) starts one
quiet local-only, non-positional scan sound. Release, cancellation, focus loss,
visibility loss, context change or leaving the overlay stops it. A completion
one-shot follows confirmed ownership of the requested perk, not a click or an
unacknowledged multiplayer request. AI inspection, saves and ordinary remote
ledger updates do not themselves play cues. The pending guest acknowledgement
expires after ten seconds. Audio session resets invalidate in-flight decoding.
Effects/master volume governs both cues.

The shipped local AI effects were rendered with the installed
`mlx-community/MOSS-SoundEffect-v2.0-bf16` model (100 steps; both generations
51.4 seconds, 14.17 GB peak, without pausing Qwen). They were trimmed and
normalized as lossless 44.1 kHz mono 16-bit PCM, 5.82 seconds for the
crossfaded scan loop and 1.6 seconds for the completion cue. They contain no
intended speech or music. The loop seam was checked numerically.
The optional deterministic CPU-only original procedural alternative is
reproducible with `python3 scripts/generate-perk-sfx.py`, which overwrites
these local filenames when explicitly invoked. It does not use inference.

ElevenLabs originals remain outside Git. Their exact byte counts and hashes are
in `LICENSED_PERK_MEDIA`. They use the existing private, content-addressed
Dev media endpoint only after both blobs are verified and
`CFB_DEV_LICENSED_PERK_READY=1` is set for the Dev deployment alongside the
existing music readiness setting. The existing music manifest remains separate.
Without readiness, on native/production builds, or if private decoding fails,
gameplay uses local PCM. The audio catalogue exposes a "Local" selection for
these cues only when the licensed alternative is enabled. No paid assets are
copied into the public source tree. No broad asset URLs or unconstrained storage
keys are accepted.

Verification: existing and new focused unit tests cover the hold/cancel/confirm
lifecycle and private resolver gating; browser test exercises the real perk
overlay and verifies shipped WAV responses. With `CFB_PERK_AUDIO_PROBE=1`
and an audio-enabled source server, it also verifies real Web Audio buffer
start, stop, and one-shot events while keeping physical output muted.

## Owner-only licensed media seeding

From the repository root, `node scripts/seed-dev-licensed-perk-media.mjs PRIVATE_ASSET_DIRECTORY --check-only`
validates both private originals locally without requesting any credentials or
making any network calls. With the owner explicitly supplying a Netlify token
as `NETLIFY_AUTH_TOKEN` to that process (never on the command line), `--verify`
performs read-only exact remote verification; `--seed` uploads only missing,
content-addressed objects to the existing CFB private media store and then
verifies the resulting bytes. It refuses to overwrite an existing mismatch.
The script does not read stored login state or change any readiness flags.
Set the separate Dev flag only after both remote objects are verified.
