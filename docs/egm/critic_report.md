# Stage 7: Critic Review

Target: `docs/voice-log-spec.md` lines 1-171 (FeatureRange) · Reviewers: `egm-design` and `egm-structural` (standard `feature-spec-standard`), `egm-style` (persona rules) · Mode: uninterrupted, single pass, direct dispatch.

## Design critic (2 Blockers, 9 Majors, 5 Nits)

| # | Severity | Scope | Finding |
| --- | --- | --- | --- |
| D1 | Blocker | Whole range; Alternatives Rule | No Alternatives Considered section. Unexamined choices: synchronous LLM call vs store-and-parse-async; model self-confidence vs deterministic name matching against 15 plants; computed vs stored stage; bearer hook vs long-lived session or per-device tokens; Siri Shortcut vs PWA, SMS or email-in. |
| D2 | Blocker | Line 97; lines 33, 52 | Journal write collides with whole-list `save_journal` (deletes rows not in its list; Mac app saves from memory), so voice rows vanish. Slug `id` and `position` unspecified. Either derive journal entries from events via a read function, or add an append-only RPC and stop `save_journal` deleting voice rows. |
| D3 | Major | Line 56; handler; inbox actions | Server has no DB connection, only allowlisted RPCs. New RPCs, grants and `ALLOWED_RPC` entries aren't named. Step 3 would be several calls with no transaction; a partial failure plus "Sort again" duplicates events. Make step 3 one `security definer` function. |
| D4 | Major | Lines 68, 119-122, 151 | `unsorted` means both "not yet parsed" and "failed", so Sort again can double-parse. No request idempotency: a Siri timeout plus a repeat creates duplicates. Add `processing` with a timestamp, guard with `where outcome = 'unsorted'`, consider a dedupe window. |
| D5 | Major | Lines 45-48, 117-126 | No latency budget, model timeout or slow-call fallback for the Watch on cellular. Set a budget (for example 4 s) and a hard model timeout, or parse async and accept losing the read-back. |
| D6 | Major | Lines 76, 119, 124, 140 | Time zone of "today" unstated; a UTC server dates evening captures tomorrow. Use `site.json` `timeZone` (`America/New_York`); test near midnight. |
| D7 | Major | Lines 86-96 | Stage has no year scope (last year's Harvesting persists); one plant record is several physical plants, so "the Buratino died" marks the whole variety Lost; tray `sown` dates ignored. |
| D8 | Major | Line 77; line 157; `save_plants` | Whole-list `save_plants` deletes plants and orphans their events; no foreign key. State a policy (block delete, soft-delete or migrate) and add a validator check. |
| D9 | Major | Lines 103, 126, 166 | Public hook with no failed-token limit (login has 5/min), no text cap, no spend cap; token sits in plain text in the Shortcut. Add limits, cap text near 1,000 chars, daily model cap to `unsorted`, use `sameSecret`, document rotation. |
| D10 | Major | Lines 128-141 | No server-side validation of model output (plant id, bed, kind, date window, quantity). Ambiguity must be a deterministic check on `plant_heard`. Self-reported confidence is poorly calibrated; 0.8 is provisional. |
| D11 | Major | Lines 23, 33, 45 | Public HTTPS hosting is a hard prerequisite and still open (`web/README.md:88`). Gate Phase 1 on it. |
| D12 | Nit | Lines 65, 75, 103 | `capture_id` null "on the web" contradicts web captures; name the session-protected web route. |
| D13 | Nit | Lines 97, 150 | Effect of Drop and Undo on the journal row unstated. |
| D14 | Nit | Lines 138, 150 | "New plant?" items can only be dropped; Fix lists existing plants only. |
| D15 | Nit | Lines 124-126 | Cost unstated (about 1-2k input tokens per capture, cents per month); say what happens with no API key (all `unsorted`). |
| D16 | Nit | Lines 20-22 | "Most garden work" and "under a minute" aren't measurable; 17/20 is small for tuning both prompt and threshold; hold out samples. |

## Structural (1 Blocker, 3 Majors, 6 Nits)

| # | Severity | Scope | Finding |
| --- | --- | --- | --- |
| S1 | Blocker | Whole range | Missing "Alternatives considered" H2 required by the standard (same list as D1, plus the open `garden_plants()` question already assumed at line 86). |
| S2 | Major | Lines 11-16, 24-41 | Goals and non-goals split across two H2s; architecture decisions mixed with scope exclusions; "Not in this spec" doesn't match the "non-goals" heading. |
| S3 | Major | Lines 56-170 | Bold pseudo-headings in four styles instead of H3s; sections can't be linked. Promote the main sub-units to H3. |
| S4 | Major | Range vs "Risks & Limits" | Security, failure and cost material is scattered; the risks section (outside this range) omits token leakage, rate limits and cost. |
| S5 | Nit | Lines 45-52 | "Words stored before the AI call" repeated four times. |
| S6 | Nit | Line 48 | Branching inside one list item; use sub-bullets or a small table. |
| S7 | Nit | Lines 13, 45, 163, 183 | "Hey Siri, garden" vs "Garden". |
| S8 | Nit | Lines 3, 20 | Bare URL; "(Phases)" not an anchor link. |
| S9 | Nit | Lines 130-132 | Model output JSON on one 250-character line; pretty-print it, present it as the schema. |
| S10 | Nit | Line 145 | Intro promises screens but the Shortcut sits under the same H2. |

## Style (0 Blockers, 8 Majors, 12 Nits)

| # | Severity | Scope | Finding |
| --- | --- | --- | --- |
| Y1 | Major | Lines 33, 52, 119 | "Words are never lost" overclaims: a failed POST or insert loses them. Calibrate to "once received, stored before any AI call"; state once. |
| Y2 | Major | Line 68 vs 119, 151 | `partial` undefined; `unsorted` glossed "AI failed" but set before the call. Define all outcome values. |
| Y3 | Major | Line 21 | "By June, voice is how Adam logs most work" unmeasurable; give a year, threshold and data source. |
| Y4 | Major | Line 126 | "A small, fast model is enough" is unverified; tie it to the 17/20 gate. |
| Y5 | Major | Line 134 | "(unit-tested)" states untested code as fact; write "each must have a unit test". |
| Y6 | Major | Lines 45-52 vs 117-122; 32 vs 14 | Duplicate sequences and a decision that repeats goal 2. |
| Y7 | Major | Line 48 | "Sure, and exactly one plant matched?" is vague and conflicts with line 97 (journal for every capture) and line 139 (plant-less notes save). |
| Y8 | Major | Line 16 | Double negative "No input never creates…"; also repeated at lines 38 and 152. |
| Y9-Y20 | Nit | Various | Line 7 wording and "status" vs "stage"; Siri phrase capitalisation; AI vs model and words/transcript/text drift; inbox = `pending` link unstated; "gets right" undefined; inbox measure is time not count; Undo misplaced under confidence rules; "small" adjectives; "useful as a fallback" fragment; "Garden data only" and "stays complete" vague; "otherwise today" ambiguous; Watch Speak vs Show Result unclear; "back-and-forth conversation" redundant, "lives in five places" figurative. |
