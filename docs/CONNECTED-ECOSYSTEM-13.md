# TeachApp 13.0 · Connected Ecosystem

## Audit and boundaries

Base: main `c41daf74602747812f62f9e6303e46f37a16d077` (12.9.2). This branch is an increment, not a 13.0 release candidate. No production config, migration, data, dependencies, version, or cloud deployment changes.

| Area | Reuse | Gap before 13.0 |
|---|---|---|
| Identity | `account-runtime.js`, Firebase exact UID exchange, device bearer/renewal, workspace policy | Runtime pins one configured workspace; no safe multi-workspace discovery, federated global sign-out, or automatically joined legacy workspace. |
| Local data | IndexedDB v11 and `syncTransaction`, protected workspaces/checkpoints | Same-account restoration and explicit checks on a nonempty local DB; portable and local-only settings must remain distinct. |
| TeachSync | TID v1 CAS encrypted snapshots, legacy TAP1/TAC1 rollouts, synthetic-gated TID v2 delta and receipt/outbox | v1 makes full snapshots; v2 queues a prepared encrypted exchange, not every local write. Current cadence is up to a minute and old exchanges can disable foreground input. Do not promise 1–3 s or remove legacy controls before qualifying replacements. |
| Conflicts | Three-way merges by stable record ID; grade/history and medical participation cross-record checks | Conflict can block the whole exchange. Need durable encrypted conflict records and a verified dependency-aware policy; uncertain edits and deletes must not be discarded. |
| LIVE | `coachLive`, `match-protocol.js` canonical reducer, Firebase portal ETag CAS and retry; platform candidate device lease/generation/receipt | Existing Firebase handoff is cooperative. Candidate lease covers a score-only model, not the production scorer. Do not enable a second writer. A versioned journal must use the existing reducer and retain diverged offline histories. |
| Volley26 | Separate Firebase/admin publishing rights and exact UID, public DTOs with consent/expiry and number-only fallback | Account linking must not convert private sync to publishing. Preserve public boundary and revoke behavior; do not silently elevate a logged-in owner to publisher. |
| Storage | Public photo renditions and revocation, project-local photo framing | Do not put originals in public storage or large files in sync packets; need private bounded upload, hashes, independent variants and retention. |
| Backup | v11 encrypted export/verify; TID v2 revisions/maintenance and selective restore | Independent copies and actual isolated restore required. A checksum/verify run is not a tested restore. No cloud backup guarantee for a closed iOS PWA. |
| TeachAI / Legacy | Existing isolated TeachAI budget/model controls, separate APK, existing portal/session entry points | Do not route student data to AI by account link alone. Main lacks APK sources. Historic physical APK uses GeckoView; physical network and same-account mode not verified for 13.0. |
| CI | TeachApp, WebKit and isolated Cloudflare/Firebase/delta/platform workflows | Tests do not grant deployment approval or certify current live providers and device compatibility. |

## Implemented increment

- Existing TeachID platform router and storage transaction now support `POST devices/revoke-all` (empty body) for an authenticated owner/coach device, scoped to that member's current workspace. The transaction removes all its device grants (including expired bearers that could still renew), cancels its pending device pairing, and fences its device-bound candidate LIVE leases. Match data, other members, Firebase Auth sessions and legacy relay credentials are unchanged. `GET devices` advertises `canRevokeAll` only for these device clients; older Workers omit it, so their UI doesn't show an unsupported action. The client does not report success without a valid explicit server receipt. Local data is not wiped.
- TID v2 reports actual local record changes separately from network/cursor activity. A no-op poll or local-only acknowledged push no longer forces a workspace redraw. An ACK received while later edits remain local does not show all changes as synchronized.
- Protected Delta foreground sync schedules up to two bounded quick follow-ups for known transient gateway failures, stale retries or local edits remaining after ACK. Jitter and Retry-After avoid immediate repeated calls; permission and review errors are not escalated to fast retry. Account transitions clear deferred work and stale status; ordinary periodic polling remains. Backup maintenance throttling now survives abortable transport wrappers.
- TID v2 reconciles a class rename and independent edit to an already explicit norms grade level after an authenticated common revision. If the level is inferred, a deletion races, the same field changes differently, or another field changes, existing conflict review is preserved. No reclassification of critical grades, health, consent or LIVE conflicts and no v1 policy change.
- LIVE candidate contract regression covers persisted ACK, generation fence after takeover and rejection of a stale offline write. It is not a claim that the Firebase production writer has a lease.

## Migration and rollback gates

1. Read-only preflight: enumerate every workspace, legacy endpoint, active device, local revision and pending queue without exporting records. Confirm prior key access; bounded `inspectLocalMigration` and portable/device checkpoint separation are existing. Distinguish unlabeled divergent records from histories with a verified common ancestor.
2. Take independent encrypted verified copies of every divergent device and server baseline; restore a sample and a full copy in an isolated profile before operation. Compare normalized digests, counts, links and grade history; include photo manifest/consent grants separately from public output. Do not pick a primary copy silently.
3. Rehearse on isolated content: use existing v11 prepare/adopt/rejoin protection and migration receipts/CAS. Source freeze must precede enabling target write; resume keyed by migration ID/source anchor, not device clock. Confirm observers did not see private state.
4. Rollback before target write may unfreeze only from a proved target-off receipt. After target writes, never unfreeze both sides: fence the target, preserve/settle exact outbox ACKs and all encrypted copies, reconcile against the original baseline and validate independent restore. Do not remove prior credentials, rules, or data until after acceptance and explicit owner approval.
5. Produce exact-SHA device acceptance and explicit deployment approval. Use synthetic data only until legal and hosting gates are documented and passed.

## Hosting and security constraints

TID v1/v2 use a server-managed key; this is encrypted transport/storage, **not server-blind E2EE**. Do not put journals, medical data, private photos or credentials into CI, logs, origin analytics or public APIs. Proposed boundary: public delivery only of authorized DTOs; select RF-resident primary storage, backup, access and identity for private school data only after operator/legal review. Firebase Auth documentation says it runs from US data centers; an RF data store alone does not localize identity metadata. Durable Objects location hints do not provide RF residency.

Primary references: [152-ФЗ, ст. 10, 10.1, 12, 18](https://mintrud.gov.ru/docs/laws/130), [Роскомнадзор: трансграничная передача](https://pd.rkn.gov.ru/cross-border-transmission/form2/), [Firebase data locations](https://firebase.google.com/support/privacy#data_storage_and_processing_locations), [Cloudflare data location](https://developers.cloudflare.com/durable-objects/reference/data-location/), [Yandex Cloud regions](https://yandex.cloud/ru/docs/overview/concepts/geo-scope). Review legal basis, categories, agreements, cross-border notification where applicable and processing location before real data. No compliance determination made.

Cost planning only, no plans changed. 10 active devices × 4 hours ÷ 3 s is 48,000 single-call polls/day before writes, compared with 2,400/day at 60 s. A real tick can make several calls. Prefer push invalidation with bounded adaptive fallback and measure. Compare [Workers DO pricing](https://developers.cloudflare.com/durable-objects/platform/pricing/), [Firebase quotas](https://firebase.google.com/pricing), [YDB Serverless pricing](https://yandex.cloud/ru/docs/ydb/pricing/serverless), [Object Storage pricing](https://yandex.cloud/ru/docs/storage/pricing). Provider backups do not replace independent copies; photo traffic and backup restore must be measured separately.

## Verification on the isolated checkout

- `npm test`: 1,226 passing. `npm run validate` and static package: 275 allowlisted files, no server or lab.
- Chromium desktop 1250×850 and mobile viewport 390×844, distinct browser contexts. `node tools/connected-device-smoke.mjs` uses installed Playwright and optionally `CHROME_BIN` / `TID_SMOKE_OUTPUT`. It loads the real account screen, intercepts every network request and uses production dispatcher code with only synthetic sessions; no real Firebase, no remote Worker or real account. Captured button before/hover, the confirmation and the signed-out views. Dismissing made no revoke request; confirming revoked two devices and left the old backend's unsupported button hidden.
- Not run: cross-browser account acceptance on Safari/physical Huawei, production account connectivity or real data migration; no claim that 13.0 passed.

## Next gate

Complete protected local-write scheduling and two-context browser acceptance through the real account entry point; retain retry/backoff, no false green state and no dropped receipt. Then isolate safe automatic merges from critical conflicts, prove migration+rollback, and test the canonical fenced LIVE journal including real Legacy transport before proposing a rollout. No claims yet on 1–3 seconds, soak, physical devices, accounts, or overall 13.0 acceptance.
