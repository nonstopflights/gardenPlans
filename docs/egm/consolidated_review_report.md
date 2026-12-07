# Consolidated Goldfish review: garden voice log spec

Target: `docs/voice-log-spec.md` · Mode: consolidated, all five stages, no checkpoints · Dec 6, 2026.
Reviewers: 11 fresh-context Goldfish (zoom-out ×2, inventive catalyst, comprehension, design critic, structural, style ×2, implementation readiness, codebase details) using the personas and standards from `google/elephant-goldfish-model` (commit e295575). Stage reports sit next to this file.

## Verdict

The spec is not ready to build. The core idea held up under every reviewer: store the words first, then parse, then auto-save or send to the inbox. What fails is everything around it:

- the journal write would silently lose data;
- the database functions are not designed;
- the rules for unclear plant names contradict the test samples;
- no file-by-file plan exists.

All of it is fixable in the spec. None of it changes what Adam experiences.

The intermediate zoom-out (Stage 8) warned that applying every finding would double the moving parts. The action list below takes its simpler branch wherever it gave one, and lists the rejected recommendations at the end.

## Action items

### 🔴 Blockers

1. **Drop the per-capture journal write.** `save_journal` replaces the whole list and the Mac app saves from memory, so voice rows would vanish. The events table is the record. Remove line 97 and every mention of "journal write"; a journal view of voice entries can be its own spec later.
2. **Design the database API.** Two append-only tables with `gen_random_uuid()` ids, check constraints on `kind` and `status`, and `created_at` on events. Name each function with its arguments, JSON shape and grants: `add_capture`, `record_parse` (one `security definer` function, one transaction), `garden_inbox`, `set_event_status`, `resolve_event` (Fix), `garden_recent_events`, `garden_stages`. Say which go in `ALLOWED_RPC` for the browser and which are hook-only. No `garden_history` snapshots: event `status` is the history.
3. **Make the routing rules buildable.** The model returns candidate plant ids per event, constrained by a per-request zod enum of current plant ids, with `kind` as an enum (the `packet.ts` `zodOutputFormat` pattern).
   - The server saves an event only when it has exactly one candidate and confidence ≥ threshold; otherwise the event is pending.
   - Remove `unclear`: anything unpinned comes back as a pending `note` with no plant.
   - Group words fan out only when the model returns one candidate per event. Decide samples 5 and 16 explicitly. Suggested: 5 goes to the inbox, 16 is a pending note.
   - Drop the stored `outcome` column. The inbox is pending events plus captures with no `parse`.
4. **Add a file plan per phase**, marking each file Create or Modify and saying what changes in it (lists in R1 and K1).
5. **Close the open decisions.**
   - Q2: a separate `garden_stages()` read; `garden_plants()` stays untouched.
   - Q4: no spend cap. Usage is visible from stored captures.
   - Q1: a deployed public HTTPS host becomes a gate for Phase 1, next to the parser gate.
   - Model: name it, and reuse the `claudePhotoReader` client pattern with an injectable `VoiceParser` in `AppOptions`.

### 🟡 Major

6. **Specify Phase 0.**
   - The parser and rules live in `web/server/voice.ts`, so eval and server share them. `eval.ts` runs from `web/` with `tsx` and needs `ANTHROPIC_API_KEY`.
   - Context: plants from `data/plants.json`, beds from `data/beds.json`, an empty event history, and each sample's `today`.
   - One pass rule, stated once: a sample passes when its expected events appear with the right plant and kind after the rules run at the threshold, and expected inbox cases land in the inbox. 17 of 20 to pass.
7. **Time limits instead of a queue.** Use a short model timeout (a few seconds; the existing 60 s is too long for Siri). On timeout or error, reply "Got it. I'll sort that out later." and keep Sort again, guarded by "no parse yet" inside one RPC. No background reconciler.
8. **Time zone.** "Today", the context date and the default `on_date` all use `site.json` `timeZone` (America/New_York). Add a test near midnight.
9. **Stage rules.** Count current-year events only. Break ties by `on_date`, then `created_at`. `stageOn` is `YYYY-MM-DD`. Trays stay separate: the voice log neither reads nor writes tray cells (a stated non-goal). Event `bed` doesn't change `plants.bed`.
10. **Routes and auth.**
    - Mount one handler at `/hook/capture` (bearer token compared with `sameSecret`) and at `/api/capture` (session).
    - 400 for empty or oversized text (cap about 1,000 characters).
    - Apply the existing failure counter to 401s.
    - With no token configured, the hook returns 501.
    - Add `/hook` to the Vite dev proxy.
11. **Undo and screens.**
    - Undo and Drop set `status` to `dropped`.
    - Instead of a new plant page, the Inbox screen gets a "Recently saved" list with Undo.
    - Plants gets a stage chip.
    - Say where the Inbox tab goes among the existing six.
    - Phase 3 (recap, photos, QR stakes) moves to non-goals.
    - The wrong-auto-save mitigation becomes Undo plus the spoken read-back.
12. **Test plan.**
    - List the Vitest cases: threshold, ambiguous, unknown plant, plant-less note, relative date, model timeout leaves the capture unparsed, capture stored before the model call, 401s, token not echoed.
    - e2e uses the parser stub and adds the new RPCs to `mock-postgrest.ts`.
    - Map each acceptance item to its phase, and mark the Watch check manual.
13. **Validate model output on the server.** Even with the enums, check the bed against `beds.json`, keep the date within a window (not in the future, at most about 30 days back), and require quantity ≥ 0. Anything that fails goes to the inbox.
14. **Plant deletion policy.** `plant_id` stays plain text with no foreign key. Events of a deleted plant are kept but hidden.
15. **Measurable success.** Inbox at 5 items or fewer on a typical week. By June 30, 2027, voice events outnumber those entered on the web.
16. **Short alternatives note** (Stage 8 downgraded this from Blocker). Two lines: an LLM rather than a fixed name matcher, because of misheard names; a synchronous parse with a timeout rather than async, to keep the spoken confirmation.

### 🟢 Nits

17. **Structure.** Promote the bold labels to H3 headings. Merge goals and non-goals. Move design decisions out of the non-goals list.
18. **Say each thing once.** "Words stored before the AI call" appears four times; the handler sequence twice; decision line 32 repeats goal 2; the no-nag rule appears three times.
19. **One name for each thing.** "Model", not "AI". "Transcript" for the stored words. Inbox = pending. The Shortcut is "Garden" everywhere.
20. **Calibrate absolute claims.**
    - "Words are never lost" → "once received, stored before any model call".
    - "Unit-tested" → "each needs a unit test".
    - "Near-misses still match" → "expected to; Phase 0 measures it".
    - "A small, fast model is enough" → "the smallest model that passes Phase 0".
21. **Samples.**
    - Fix the misheard count: three rows, plus "B six". Add `misheard: true` in `samples.json`.
    - Write row 11 as four events.
    - Remove the duplicated table from the spec and point to `samples.json`. Same for the Shortcut steps: point to `docs/voice-log-shortcut.md`.
22. **Small fixes.**
    - Define the `quantity` unit.
    - Add `say` templates for mixed results ("Saved 2, 1 to check").
    - Pretty-print the model output JSON.
    - Turn "(Phases)" into an anchor link.
    - Name the authoritative copy: the repo file.
    - Drop the `device` and `model` columns (keep `parse`).
    - Fix the README's RPC count.

## Rejected recommendations (kept simple)

| Source | Recommendation | Why not |
| --- | --- | --- |
| C2, D4 | Background re-parser, `processing` state, dedupe window | Queue machinery for one user and a few captures a day; a timeout plus Sort again covers it |
| C1, D2(b) | Journal union read or append-only journal RPC | Touches the Mac app contract for a screen the web app doesn't have |
| C4, D9 | Spend cap or store-only budget mode | Cost is cents per month |
| D8 | Foreign key on `plant_id` | Breaks whole-list `save_plants` or erases history |
| D7 | Track each physical plant | Variety-level Lost is an accepted limit |
| C3 | Stage-based fan-out, per-capture Undo | Candidate lists make it unnecessary |
| D16 | Held-out samples | Too few samples to split |
| Z11, U10 | Backfill stage from tray dates | Trays stay separate (item 9) |

## Traceability matrix

| Action | Raw findings |
| --- | --- |
| 1 | Z1, C1, D2, D13, U15, R3, K3, IZ-B2 |
| 2 | Z2, C5, D3, U9, R2, K2, IZ-C |
| 3 | U1, U2, U3, U12, U13, C3, D10, Y2, Y7, R4, K4, K6, IZ-A2, IZ-A3, IZ-A4, IZ-B7 |
| 4 | R1, K1 |
| 5 | Z5, Z6, Z9, D11, D15, U5, R5, K8, K13, IZ-B4 |
| 6 | U4, R6, K5, W2, IZ-B8 |
| 7 | C2, D4, D5, K9, IZ-B1 |
| 8 | D6, R8, K12 |
| 9 | Z3, Z11, D7, U10, U14, R9, K12, IZ-A1, IZ-A6, IZ-B6 |
| 10 | Z8, C4, D9, D12, U6, R7, K8, K10 |
| 11 | Z4, U7, U8, U17, D14, R9, R11, R12, K11, K14, W4, IZ-A5 |
| 12 | R10, K7, K9, K15, W6, W7 |
| 13 | D10 |
| 14 | D8, IZ-B5 |
| 15 | Y3, Y13, D16 |
| 16 | D1, S1, IZ-B3 |
| 17 | S2, S3, S4, S10 |
| 18 | S5, Y1, Y6, Y8, Y14 |
| 19 | S7, Y10, Y11, W10 |
| 20 | Y1, Y4, Y5, W5 |
| 21 | U16, W1, W3, R14, Z10, Y9 |
| 22 | U11, U18, U19, R13, S6, S8, S9, Z7, K8, K16, W8, W9, W11, W12 |

IDs: Z/C (Stage 5), U (Stage 6), D/S/Y (Stage 7), IZ (Stage 8, Parts A-C), R/K/W (Stage 9).
