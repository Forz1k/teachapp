# Volley26 Broadcast & Instant Replay — isolated increment

Base: main 12.9.2, c41daf74602747812f62f9e6303e46f37a16d077. Separate from Connected Ecosystem PR #330. No production changes, paid resources, new credentials, Firebase rules or deployments.

## Implemented

- A camera-side ring of independent video Blob recordings, at most 45 seconds and 32 MiB retained, nominal 4-second segments, a single MediaRecorder encoder at a time. This is a retention bound on stored blobs, not a measured total phone memory bound.
- Trigger consumes only committed append-only raw match-protocol events (type rally; at, kind, side, ending). It emits a replay request for ace, block or kill with ending clean. Initial hydration, undo, correction, duplicate snapshots and stale events are suppressed. After truncation the high-water mark prevents replaying replaced indices.
- Default clip window 8 seconds before recorded event and 1 second after; 10-second cooldown; no request more than 12 seconds old. These are provisional tuning values, not measured broadcast timings. Clock mapping must be provided explicitly by authenticated transport; never assume synchronized device clocks.
- Clip selection returns independently playable blobs with trim offsets. It rejects missing footage and gaps over 150 ms in total. The encoder's wall-time estimates do not prove actual media duration or seamless playback.
- No uploads or publication. Camera stream must be supplied by a future explicitly authorized capture controller. No microphone permission requested by this module.

## Checks

From repository root: node --test tests/broadcast-replay-buffer.test.mjs

13 local Node tests passed on the two exact files (blob SHA a3d18b5f4628f20239fd1421391852f4630feaa7 and 5922c0a64278632ef5682b0c391e934449d7655e). These exercise synthetic blobs and a fake recorder, not actual codecs, networking or physical devices.

## Remaining release gates

1. Authorized iPhone camera screen with explicit permission, foreground lifecycle, track cleanup and local playback; measure segment gaps, encoding and heat, including hotspot use. If segmented recording does not pass, switch strategy rather than relaxing the gap check silently.
2. Select and verify a no-paid-service media transport: authenticated signaling, actual cross-network connectivity, NAT/TURN fallback and measured viewer capacity. No assumption of unlimited free relay or CDN. Keep the existing Firebase public score path independent and working if video is unavailable.
3. Secure scorer-to-camera command channel, tied to TeachID/workspace/match lease and confirmed journal revision, deduplication and measured clock offset. Do not send private event fields or rely on public recent[] (no timestamp or stable event ID).
4. Build a pending replay coordinator that waits for post-roll to arrive, expires/rejects stale requests, validates actual media durations, and returns to live automatically. Never interrupt live scoring or show a replay after correction/lease loss.
5. Viewer player, video fallback, bandwidth limits, and physical iPhone/Huawei tests on isolated match; no physical action needed until the candidate is ready.
6. Confirm video-specific permission for all visible participants and authorized operator; existing player-photo permissions do not authorize a live video feed. No real student footage in tests, repository, public environment or artifacts. Explicit acceptance before enabling production.

The current candidate is a tested local replay primitive, not an end-to-end live stream, and does not replace the existing virtual court replay.

## Camera operator lab — local only

Open tools/broadcast-lab/camera.html through a trusted HTTPS test origin (or localhost on the same device). Do not deploy publicly or use student footage. This page has no account authentication: it is a local lab, not a protected operator endpoint. No microphone, network upload, persistent storage, public playback or signaling is implemented. CSP blocks outbound script connections; no CDN dependencies. Explicit confirmation and browser camera permission are required. The camera requests rear-facing 720p/30 FPS as preferences; the screen shows actual negotiated settings. Leaving the page, revoking confirmation, losing a track or encoder error stops capture and clears retained clips. Do not rely on foreground capture surviving screen lock.

Camera lifecycle tests: node --test tests/broadcast-camera-controller.test.mjs. Seven scenarios passed using the exact controller and test functions in a JavaScript harness with fake camera dependencies; the native Node runner and physical iPhone were not run in that harness. The separate replay coordinator has seven synthetic lifecycle scenarios. For the physical acceptance gate, use only a non-person test target: confirm permission denial, rear camera, reported resolution/FPS, buffer growth and eviction, stop/restart, backgrounding, track loss, encoder errors, and a sustained heat/battery/network test. Measure actual clip durations and boundaries before enabling replay presentation. The HTML screen is not deployed; GitHub source view is not a camera test URL.
