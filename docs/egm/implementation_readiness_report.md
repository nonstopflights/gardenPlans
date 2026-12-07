# Stage 9: Implementation Readiness Test

Target: `docs/voice-log-spec.md` lines 172-231 (DetailedRange) · Reviewers: `egm-implementation-readiness` and `egm-codebase-details` (standard `implementation-readiness-standard`), `egm-style` · Mode: uninterrupted, direct dispatch.

Verdict from both readiness reviewers: fails the standard. Phase 0 has a workable shape; Phases 1-3 list deliverables, not executable steps.

## Implementation readiness (5 Blockers, 6 Majors, 3 Nits)

| # | Severity | Finding |
| --- | --- | --- |
| R1 | Blocker | No file boundary. At least: `web/server/app.ts`, `web/server/index.ts`, a new parser/rules module and test, `web/vite.config.ts` (dev proxy lacks `/hook`), `web/e2e/mock-postgrest.ts`, `web/playwright.config.ts`, `web/src/App.tsx`, `web/src/shell/Shell.tsx`, new `Inbox.tsx`, `Plants.tsx`, `web/src/data/types.ts`, `web/src/store/api.ts` and `garden.ts`, `web/README.md`, possibly `data/schema`. |
| R2 | Blocker | Database API undesigned: name, signature, JSON in/out and grants for insert capture, record parse, list inbox, Save/Fix/Drop, Undo, Sort again, events for a plant; uuid defaults, check constraints, `created_at`, indexes, `capture_id` foreign key; history policy. |
| R3 | Blocker | Journal write clashes with whole-list `save_journal`, slug ids and `position`, the server's deliberate block (`app.test.ts:189`) and the Mac app's whole-list saves. |
| R4 | Blocker | Routing rules unimplementable: ambiguity detection, `unclear` vs sample 16, `partial`, inbox granularity, default bed (sample 9 expects A2 unsaid), constraining `plant_id` to known ids. |
| R5 | Blocker | Open decisions remain: Q2 contradicts the data model; Q4 changes schema; Q1 blocks the Watch criterion; no model id (reuse `packet.ts` `messages.parse` + `zodOutputFormat`). |
| R6 | Major | `eval.ts` underspecified: where the shared parser lives (deps are in `web/`), run command, context fed (plants, beds, last 10 events), scoring (exact vs superset, rules at threshold, `partial`), runs, output, where tuned prompt lives. |
| R7 | Major | Dual auth undesigned; use `sameSecret`; 400 cases; body and rate limits; unset-token behaviour. |
| R8 | Major | Time zone for "today" (UTC container vs `site.json` America/New_York). |
| R9 | Major | Undo, stage tie-break (no `created_at`), year boundary, `stageOn` format, Sort again endpoint, Fix form fields and null-plant Save, client refetch. |
| R10 | Major | Test plan not actionable: list Vitest cases; e2e has no API key and needs a parser stub seam (like `photoReader`); mock needs new RPCs; criteria not mapped to phases; Watch check is manual. |
| R11 | Major | Phase 3 undesigned (recap source and "what's next", photo storage on the Mac only, QR auth); risk mitigation depends on it. |
| R12 | Nit | Seven tabs at 390 px: say where Inbox goes. |
| R13 | Nit | No `say` template for partial or inbox outcomes. |
| R14 | Nit | Misheard samples not flagged in `samples.json`. |

## Codebase details (4 Blockers, 10 Majors, 2 Nits)

| # | Severity | Finding |
| --- | --- | --- |
| K1 | Blocker | No file boundary and no Create/Modify/Delete marks (same set as R1, plus `web/server/app.test.ts`, `web/e2e/garden.spec.ts`). |
| K2 | Blocker | RPC surface and `ALLOWED_RPC` undesigned; which calls the browser may reach vs hook-only; Undo semantics. |
| K3 | Blocker | Journal row would be lost on the Mac's next save; id regex and `position` unspecified; `save_journal` and `garden_journal` not proxied. |
| K4 | Blocker | Inbox item shape undefined (pending event vs capture); `unclear` unmapped; `partial` undefined; `say` wording for partial/inbox missing. |
| K5 | Major | Pass criterion stated three ways; extra/missing events; raw vs post-rules scoring; context sources; injecting `today`; tooling outside `web/`; eval needs `ANTHROPIC_API_KEY`. |
| K6 | Major | Sample 16 contradicts the two-record rule (6 peppers) and the line 131 example; sample 5 uses the opposite reasoning. |
| K7 | Major | e2e needs a parser stub and mock RPCs; Save on an unsorted item undefined. |
| K8 | Major | Unset `GARDEN_CAPTURE_TOKEN` behaviour; model default (existing reader hardcodes `claude-opus-5-5` at `packet.ts:261`); threshold parsing; `sameSecret`; `ANTHROPIC_API_KEY` already exists and also gates photo reading; README says seven RPCs, there are eight. |
| K9 | Major | Handler edge cases: 400s, model timeout (existing client uses 60 s, too long for Siri), refusal or null parse, invalid ids, PostgREST failure after the capture row; `app.test.ts` cases unlisted. |
| K10 | Major | Session-path entry point and dev proxy undefined. |
| K11 | Major | No plant page exists (`App.tsx:106-119`); route, layout and refresh unspecified. |
| K12 | Major | Time zone; stage tie-break. |
| K13 | Major | Q2 contradicts the body; extending `garden_plants()` leaks `stage` into `save_plants` round-trips, history snapshots and the contract schema; Q4 and Q1 block. |
| K14 | Major | Phase 3 not implementable; risk relies on it. |
| K15 | Nit | "Siri reads it back" is manual only; "token never in logs" has no logger to assert against. |
| K16 | Nit | Context sources unnamed (`beds.json` includes `R`); reuse `claudePhotoReader` pattern. |

## Style (0 Blockers, 7 Majors, 5 Nits)

| # | Severity | Finding |
| --- | --- | --- |
| W1 | Major | "Five misheard names" vs three in the table; "misheard" vs "mangled". |
| W2 | Major | Pass rule differs between lines 176 and 193; how rows 16 and 20 (no plant) score. |
| W3 | Major | Row 11 reads as one event with four plants; write four events. |
| W4 | Major | Recap mitigation unavailable until Phase 3; "mistakes" trigger unmeasurable. |
| W5 | Major | "Near-misses still match" is untested; calibrate. |
| W6 | Major | "Token never reaches the browser or logs" has no named check. |
| W7 | Major | "Siri reads it back", "will sort it later", "stage chip updates" not testable as worded. |
| W8-W12 | Nit | Last risk lacks a Mitigation label and phase; sample intro filler and unclear rewording rule; one name for the test; define or link journal write, Tell the garden, threshold, Shortcut doc path; map acceptance items to phases; move the Watch dictation test into Phase 1; drop "just". |
