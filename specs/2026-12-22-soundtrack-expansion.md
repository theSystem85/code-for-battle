# Soundtrack expansion

TODO: IMP-f3aed67d31f347baaa70bd6df43579d9

Six 200-second original instrumental tracks, two per mood, generated once each. Keep existing songs and dedicated situational director mappings unchanged. Normal random rotation and manual next-song order include all six; new melancholic songs are not selected as the opening background track. First gameplay's established cue is unchanged. The Audio Settings catalog and music tooltip list all tracks.

Media: 48 kHz stereo 160 kbps MP3; full duration preserved. Target -12.3 LUFS, decoded true peaks at or below -1 dBTP; measure no interior silence exceeding 0.5 s at -50 dB. Model instrumental parameter verified; vocals and musical quality require human audition. Detailed generation provenance is retained privately.

Playback is local presentation. No gameplay state, network, saves, replay or targeting changes. No world-dependent QA save is needed. The assets are not independently licensed by the MIT software license; see the track-specific notice. Public raw-file distribution scope still requires confirmation. The source-only delivery is limited to the approved Dev in-game scope.

## Private Dev integrated delivery

The paid-plan indie-game media use was owner-confirmed under the October 9, 2026 [ElevenLabs Music Terms](https://elevenlabs.io/music-terms). Standalone redistribution, public Git MP3 files and a music-library/download page are out of scope. The six approved private originals remain outside the public source checkout; existing music and SFX are not migrated.

Reuse the project's existing Netlify Blobs capability with the fixed store `cfb-dev-licensed-media-v1`, region `us-east-2`, and six immutable SHA-256 object keys. The function only serves explicitly named media after a Dev deployment has been activated; it accepts GET/HEAD with same-origin browser media or catalogue fetch metadata, rejects direct navigation, foreign origins, other deploy contexts and arbitrary storage keys, supports a single byte range, verifies actual object bytes against the fixed manifest and does not provide a shared CDN cache or an upload/listing endpoint. This is scoped media delivery, not DRM: an authorized browser receives audio for playback and technical extraction cannot be made impossible.

The build flag is off by default and is compiled true only when `CONTEXT=branch-deploy`, `BRANCH=dev` and `CFB_DEV_LICENSED_MEDIA_READY=1`. The Netlify function additionally checks the activation variable and exact Dev hostname/runtime context. Main and deploy previews do not show the extra six tracks and cannot serve them. Existing local game presentation and media settings remain unchanged. The fixed manifest pattern can later be extended for other approved licensed audio without moving any existing SFX or changing their rights.

### Owner-authorized private seeding

Use the official pinned CLI in the isolated checkout; it does not deploy or upload when logging in or linking. The owner approves the official login locally, with no credential shared in chat.

```sh
npm exec --yes --package netlify-cli@27.33.0 -- netlify login
npm exec --yes --package netlify-cli@27.33.0 -- netlify link --id d6ca36aa-483b-411a-ac6d-bcca8248a6d6
node scripts/seed-dev-licensed-media.mjs /path/to/private/verified/music --cli
```

The seeder verifies all six source hashes and sizes before any write, only creates absent immutable keys (no forced overwrite), then downloads to ephemeral local files and verifies every returned hash. A private process environment token is also supported through the existing SDK when one is already authorized. No access token is recorded. Do not activate if any check fails. After all six private objects pass, set the non-secret activation variable to `1` for branch-deploy build/functions scopes, publish this code via the controlled Dev-only change sequence, then test actual Netlify playback, partial responses, no direct navigation, Main disabled and Audio Settings/normal rotation. Storage and bandwidth use the existing Netlify project plan; no new paid service is introduced.

The owner confirms the private backup and Dev-specific activation setting. The six previously seeded objects are subject to runtime integrity checks. The deployment remains subject to actual Dev function hash/range and player checks before claiming live playback. Main and preview builds stay excluded.
