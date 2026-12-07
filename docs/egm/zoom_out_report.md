# Stage 5: Initial Zoom Out Review

Target: `docs/voice-log-spec.md` (full file) · Reviewers: `egm-zoom-out` (standard `zoom-out-standard`), `egm-inventive-catalyst` (Mode: REVIEW) · Fresh-context subagents, read-only.

## Zoom Out Goldfish

Context check passes. The capture flow (store, then parse, then auto-save or inbox) is sound and minimal.

| # | Severity | Scope | Finding |
| --- | --- | --- | --- |
| Z1 | Major | Data model "Journal" (line 97); handler step 3 | Writing a `journal_entries` row per capture risks silent data loss. `save_journal` replaces the whole list and deletes rows not in it (`db/002...sql:155-156`); the Mac app saves the whole journal that way (`PostgRESTRepository.swift:68`); the web server blocks `save_journal` on purpose (`app.test.ts:188-189`). The web app has no journal screen. The row duplicates `garden_events` + `garden_captures`. Drop the journal write; events are the record. |
| Z2 | Major | Data model intro (line 56) | The spec says to follow the whole-list `save_*` + `garden_history` snapshot pattern, which is wrong for an append-only log with a status flag. State narrow functions (`add_capture`, `set_event_status`, `garden_inbox`) with no snapshots; keep grants, `ALLOWED_RPC` entries and `notify pgrst`. Say uuid or `bigserial` ids (no table uses uuid today). |
| Z3 | Major | "Stage, computed" (lines 86-95) | Plant rows last across years, so "latest event" shows last year's Harvesting or Lost next February. Count only current-year events. |
| Z4 | Major | Phase 3 (line 179); Risks (line 229) | Recap, photo capture and QR stakes are speculative, and the "wrong auto-saves" mitigation relies on the Phase 3 recap. Move Phase 3 to non-goals; rely on Undo plus the `say` read-back. |
| Z5 | Major | Open question 1; Phase 1 | Hosting is a hard prerequisite: the Shortcut needs public HTTPS and `web/README.md:88` says hosting is still open. Gate Phase 1 on a deployed HTTPS host. |
| Z6 | Nit | "Model" (line 126) | `web/server/packet.ts` already uses `@anthropic-ai/sdk` with `messages.parse` and `zodOutputFormat` (`claudePhotoReader`), and `ANTHROPIC_API_KEY` is already optional (501 when missing). Follow that pattern with an injectable `VoiceParser` in `AppOptions`. |
| Z7 | Nit | Env and columns | `GARDEN_AUTOSAVE_AT`, `GARDEN_AI_MODEL`, `device`, `model` columns precede any tuning. A constant after Phase 0 is enough; `parse` suffices for tuning. |
| Z8 | Nit | Auth (line 103) | Mount one handler twice: `/hook/capture` (bearer) and `/api/capture` (session via `requireSession`), instead of one route accepting both. |
| Z9 | Nit | Open question 2 | Answerable: Swift ignores unknown keys, so adding stage fields would not break the Mac app. A separate `garden_stages()` read is still simpler than a third redefinition of `garden_plants()`. |
| Z10 | Nit | Sample table; Shortcut steps | Duplicates `samples.json` and the planned `docs/voice-log-shortcut.md`; shrink each to one line. |
| Z11 | Nit | Problem (line 9) vs Stage table | Tray sowing dates aren't used for stage: a tray-sown plant shows Planned until Adam says "sown". Derive Sown from tray dates or state it as a non-goal. |

## Inventive Catalyst Goldfish

Two false compromises (Major) and three nits.

| # | Severity | Scope | Finding |
| --- | --- | --- | --- |
| C1 | Major | Journal (line 97); step 3; open question 2 | Dual write to a table the Mac app overwrites (same evidence as Z1). Also: Undo must find the journal row; inbox captures get wrong rows; server writes skip `GardenValidator`. Resolution (inversion): write no journal rows; derive voice entries in a journal read that unions hand-written entries with saved events (read-only ids like `voice-<event id>`). Liabilities: contract version bump; Mac app must ignore derived rows; sort by date. |
| C2 | Major | How it works step 5; handler steps 2 and 4; "Sort again" | Synchronous model call inside the Siri request has no time limit, and any failure becomes manual inbox work. Resolution: fixed deadline of a few seconds, then reply "I'll sort that out later"; a reconciler re-parses `unsorted` captures with backoff (on start, on a timer, before each capture); only after N failures does a capture show in the inbox. Needs an atomic claim (`unsorted` to `parsing`) and a stuck-row recovery; cap attempts. |
| C3 | Nit | Confidence rules; samples 5, 11, 16; line 131 example | Group nouns are inconsistent: sample 11 fans out, sample 5 goes to the inbox though both lettuces share bed and stage; sample 16 expects a plant-less note while the line 131 example calls it unclear. Allow fan-out when all matches share the required stage (and bed if named); pick one behaviour for sample 16. Undo needs a per-capture option. |
| C4 | Nit | Open question 4; Auth | The cap question offers only refuse-or-unlimited, and `/hook/capture` has no rate limit while the token sits in plain text on two devices. Over budget, switch to store-only (rows stay `unsorted` for the reconciler); count spend from `garden_captures`; add per-token rate and request-size limits. |
| C5 | Nit | Data model intro | Same as Z2: use row-level functions; the status column is the event history. |

No false compromise beyond C1-C5.
