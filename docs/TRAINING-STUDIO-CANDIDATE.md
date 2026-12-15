# Training Studio — candidate 1

Integrated into the existing coach training form; no second storage, database migration, public viewer change or release version bump.

- 400 cards (340 base/new tasks and 60 variants), 12 categories, 48 editorial recommendations, 15 templates, 108 reusable diagrams. Imported from the user-supplied Training Studio 2.0 preview. Methodological review remains mandatory; no measured popularity ranking.
- Lazy catalogue loading, pre-cache for offline installation, eight cards per page, search by content, category/level/recommendation filters. Existing personal exercises and manual entries remain available.
- Interactive SVG routes; station diagrams show organization, not biomechanics. Player/ball paths are schematic. Timer uses a copied draft and wall-clock deadline, never marks attendance or writes training automatically. Closing the workspace stops it; no timer recovery after reload.
- The current strict training storage format is unchanged. For saved records, methodology is resolved by unique name and activity tag, so edited names or collisions with local entries may not resolve. Stable persisted source IDs require a separate backwards-compatible data/sync migration. Activity tag is single-valued and incomplete for compound loads; coach review is required.
- Existing plan save, attendance, restrictions, backup and analytics remain in the native flow. No new athlete data, telemetry, AI service or cloud writes. Full custom scene editor, favorite persistence, exercise result tracking, smart recommendations from match data and season planner integration remain follow-up work.
- Draft PR only. Run npm test, npm run validate, browser smoke (desktop/mobile/offline) and coach acceptance before release. Do not merge or deploy before acceptance.
