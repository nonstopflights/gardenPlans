# Stage 6: Comprehension Test

Target: `docs/voice-log-spec.md` · FeatureRange 1-171, DetailedRange 172-231 · Reviewer: `egm-comprehension`, dispatched directly, no standard, no context files.

## What this proposes

The spec adds hands-free voice logging to a garden web app. A Siri Shortcut named "Garden" on iPhone or Apple Watch dictates a sentence and POSTs it, with a bearer token, to a new `POST /hook/capture` route. The server stores the words first, then asks Claude, via the Anthropic API with a JSON schema, to turn them into plant events such as sown, up, transplanted, harvested, lost or note. An event saves automatically when its confidence is at or above a threshold (default 0.8) and it matches exactly one plant. Everything else goes to a new Inbox screen with Save, Fix and Drop buttons. Each plant shows a stage computed from its latest saved non-note event, and every capture also writes a journal row. The work comes in phases. Phase 0 must show the parser gets at least 17 of 20 sample updates right before the capture endpoint, inbox and stage screens are built.

## How the existing system works, per this document

There is a `gardenPlans` repo with a web app in `web/` that runs on a Hono server. It reads and writes Postgres through PostgREST, using `garden_*` read functions, `save_*` write functions and `garden_history` snapshots. The web app signs in with a cookie session, and the `/api/*` routes go through session middleware. Plant data is spread across a seed library, a plant list (`plants` table), seed trays, the season plan's free text and a journal (`journal_entries`). Only tray sowing dates and journal entries have dates. A Mac app reads the same PostgREST tables. Frost dates live in `site.json`. The e2e tests are Playwright runs against a mock PostgREST at 390 × 844.

## Findings

| # | Severity | Scope | Discrepancy |
| --- | --- | --- | --- |
| U1 | Major | Model output (131); confidence rules (136-137); sample 5 | One `plant_id` per event can always "match exactly one plant". Who detects ambiguity, and how (model null/low confidence, or server matching `plant_heard`), is never stated, so sample 5 and acceptance criterion 3 can't be built as written. |
| U2 | Major | `unclear` (131) vs sample 16 | The example sends "which peppers?" to `unclear`; sample 16 expects a plant-less note. What the server does with `unclear` is never stated. |
| U3 | Major | Samples 5, 11, 16 | Group words resolve three ways (fan out, inbox, plant-less note) with no rule. |
| U4 | Major | Pass bar (20, 176, 193) | Stated three different ways; scoring of multi-event samples undefined; bed, quantity and date aren't scored though criterion 1 and sample 7 rely on them. |
| U5 | Major | Open question (223) vs Data model (86) | Data model decides `garden_plants()` gains stage fields; the open questions still ask whether it should. |
| U6 | Major | Auth (103); `capture_id` (75); Tell the garden (161) | The web route is never named; `capture_id` "null on the web" contradicts web input going through the parser; no manual-entry screen exists to produce a null `capture_id`. |
| U7 | Major | Phase 3 (179); Risks (229) vs non-goals | "What's next" in the recap conflicts with no recommendations, no reminders, no overdue counts and no timeline; the "wrong auto-saves" mitigation relies on an optional Phase 3 feature. |
| U8 | Major | Undo (141, 157, 187) | Effect undefined: status `dropped` or delete? What happens to the journal row and the capture's `outcome`? |
| U9 | Major | Data model intro (56) | "Follow the existing pattern" doesn't say which functions to add, whether the handler uses PostgREST RPC or SQL, or whether new tables get `garden_history` snapshots. |
| U10 | Major | Problem (9) vs Stage (86-95) | No backfill from tray sowing dates or journal; every plant starts at Planned even if sown in a tray. |
| U11 | Major | Shortcut (163-168) | Where `device` comes from, and how the Shortcut knows it is on the Watch, is unstated. |
| U12 | Nit | `outcome` (68) | `partial` undefined. |
| U13 | Nit | `plant_id` null (77) vs journal-only notes (139) | Null means both "unresolved" and "saved plant-less note"; unclear whether notes create an event row. |
| U14 | Nit | Event kinds (79); sample 1 vs criterion 1 | Kinds undefined; direct sowing into a bed has no path to "In bed". |
| U15 | Nit | Journal (97) | Multi-plant captures and inbox/unsorted captures aren't covered. |
| U16 | Nit | Sample intro (193) | "Five misheard names" but only 3 (#3, #8, #9) are clear. |
| U17 | Nit | Screens intro (145) | Plant page may be new; phone-only requirement vs 1280 × 800 acceptance; `/p/<plant id>` appears once. |
| U18 | Nit | `quantity` (80); samples 7, 18 | Counts plants in one sample and fruit in another. |
| U19 | Nit | Header (3) | Unclear whether this file or the linked living copy is authoritative. |
