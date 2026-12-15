# TeachApp Legacy — experimental candidate, not a supported release

Base: merged Volley26 V7 (PR #323), commit 86c346f3287c0165692d4e225c3192ba99f23eeb.
Target: Huawei MediaPad T1-701u, Android 4.4.2, Chrome 81.0.4044.138, ARMv7, 1 GB RAM, 1024×600.

## Phase 1

The existing production static packager is reused as a positive allowlist. All packaged JS, including lazy imports, workers and local vendor files, is syntax-transformed to Chrome 81 without changing the source modules or relative paths. A separate local-only candidate has selective core-js polyfills, a secure UUID implementation and DOM replacement fallback. The main version, release pipeline and cloud settings are unchanged. Existing match logic and data schema are retained. The candidate suppresses CSS animations; this is not yet a complete low-power or match-terminal UI.

The audit is heuristic: it records candidate API/CSS occurrences and line numbers. It is not proof of runtime compatibility. In particular Chrome 81 lacks native Web Locks, structuredClone, replaceChildren, crypto.randomUUID and some modern CSS features. Polyfilled structuredClone has limitations and must be tested with actual data types; no JSON-based clone fallback and no insecure random fallback. Never replace encryption, certificate checks, permission checks or cross-tab consistency guarantees with weaker code.

Observed in source: storage-bootstrap.js calls replaceChildren before app startup; public-view.js contains logical assignments, .at() and Object.hasOwn; screens/match-protocol.js uses these plus crypto.randomUUID; volleyball.js uses logical assignment; public-publisher.js uses structuredClone; db.js uses IndexedDB transactions and Object.hasOwn. Firebase portal uses direct REST calls (identitytoolkit/securetoken), not an assumed SDK. The reported analytics stack is not attributed without device Network/Initiator and stack evidence; do not hide visibility-state warnings blindly.

## Build and local-only stand (Windows PowerShell)

From a clean checkout of experiment/legacy-chrome81, Node 24, Git and npm:
    $toolchain = Join-Path $env:TEMP "teachapp-legacy-toolchain"
    $candidate = Join-Path $env:TEMP ("teachapp-legacy-" + [guid]::NewGuid())
    npm install --prefix $toolchain --no-save --package-lock=false esbuild@0.25.12 core-js@3.45.1
    node tools/legacy-compat.mjs build $candidate $toolchain
    node tools/legacy-compat.mjs serve $candidate 8181

Use only this read-only loopback server, not a generic static host. Do not deploy the candidate. It blocks remote resource loads and remote API connections with CSP, does not proxy production services, and binds 127.0.0.1. Use a fresh browser origin/port and exclusively local dummy data; never import a real backup, enter real credentials, or open real portal links. This is a local application smoke stand, not an isolated cloud backend or an access-control boundary against intentional browser navigation. Remote publishing/login are deliberately blocked.

On desktop Chrome open chrome://inspect/#devices, enable Discover USB devices and configure port forwarding: device port 8181, local address localhost:8181. On the tablet open http://localhost:8181/ (coach) or http://localhost:8181/live/ (viewer). Verify isSecureContext, crypto.subtle, IndexedDB and SW. Do not use an insecure LAN HTTP origin, disable TLS validation, or install unknown root certificates. USB forwarding availability on this old Chrome remains to be verified.

## Acceptance gates, not passed yet

- Build/modern tests and browser smoke; investigate all runtime console and request errors, including the initiator of .entries.at and visibility-state.
- Physical coach: pre-match, start, all event types, score, rotations, substitutes/libero, timeouts, undo, stats, MVP/finish; compare exact outputs with modern reference.
- Storage: reload after each stage, simulated abrupt termination, browser/device reboot, low-space and blocked DB, encryption/locking behavior. No weakening of vault controls, no data duplication.
- Visual: 1024×600 landscape, touch target size, clipped controls, CSS gaps, overlays, reduced effects, memory/CPU over full five-set match. Proposed targets: input response p95 <150 ms, no lost taps, no crash/OOM. Measure baseline before imposing memory budget.
- Dedicated isolated remote backend (not implemented): separate test project/namespace, scoped match-only credentials, server validation and idempotent event IDs, existing outbox/reconciliation semantics audited; reconnect with timeouts, duplicate/reordered/rejected events, token expiry, two terminals and server revision conflicts. No real student data.
- TLS verification on actual Huawei for each required host, verify auth endpoints and certificate chains, WebSocket or polling fallback only if existing protocol permits; no TLS downgrade.
- Viewer remote feed, cache separation, stale indicators, privacy and V7 visual acceptance. Do not start V8, add Replay Engine or publish test data.
- Final acceptance only after all priority-1 physical and isolated network tests pass. No merge/deploy authorization from this phase.

The CI workflow runs only on the experimental branch and publishes only a diagnostic inventory as a GitHub Actions artifact, not a site. It does not claim Chrome 81 execution. The code is in a public repo; the localhost test stand is not publicly served.
