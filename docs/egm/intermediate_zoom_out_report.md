# Stage 8: Intermediate Zoom Out

Target: `docs/voice-log-spec.md` (full file) plus Stage 5-7 reports · Reviewer: `egm-zoom-out` (standard `zoom-out-standard`).

Verdict: earlier findings are mostly right on correctness, but applying all of them would roughly double the spec's moving parts for a single-user app with a few captures a day.

## A. Issues every earlier reviewer missed

| # | Severity | Finding |
| --- | --- | --- |
| A1 | Major | Tray cells already track `sown`/`up`/`failed` (`web/src/data/types.ts:78-79`). Voice events would be a second, unsynced stage tracker. State the boundary: events alone decide stage; voice log neither reads nor writes tray cells (non-goal). |
| A2 | Major | `garden_captures.outcome` is derivable (no `parse` = unsorted; any `pending` event = inbox). Storing it forces every action to keep it in sync. Drop the column, `partial` included. |
| A3 | Major | Remove `unclear` from the model output. Anything unpinned comes back as a pending `note` with no plant. Inbox then has one item shape plus unsorted captures; fixes sample 16. |
| A4 | Major | Ambiguity owner: the model returns candidates per event (`plant_ids: []`); server saves only with exactly one candidate and confidence at or above the threshold. Build the zod schema per request with `plant_id` as an enum of current plant ids and `kind` as an enum (existing `zodOutputFormat` pattern in `packet.ts`). No fuzzy matcher needed. |
| A5 | Major | No plant page exists (routes: season, plants, seeds, trays, walk). Put a "Recently saved" list with Undo on the Inbox screen instead; it replaces the recap the risk mitigation relied on. |
| A6 | Nit | Event `bed` is informational; `plants.bed` is not changed. |

## B. Earlier recommendations to reject or trim

| # | Verdict | On | Reason |
| --- | --- | --- | --- |
| B1 | Reject | C2 reconciler; D4 `processing` state and dedupe | Queue machinery for one user. Use the client `timeout`/`maxRetries` already used in `packet.ts:247`; on timeout reply "I'll sort that out later" and keep Sort again, guarded by `where parse is null` in one RPC. |
| B2 | Reject | C1 journal union; D2 option 2 | Both touch the Mac app contract for a screen the web app doesn't have. Take Z1: drop the journal write. |
| B3 | Downgrade to Nit | D1/S1 alternatives section | Two lines suffice: LLM vs deterministic matcher; sync parse with timeout vs async. |
| B4 | Reject in part | C4/D9 spend caps | Cost is cents per month; answer "no cap". Keep text length cap, `sameSecret`, and the existing failure counter on 401s. Rotation is one line. |
| B5 | Reject | D8 foreign key | Would break whole-list `save_plants` or erase history. Keep `plant_id` as text; events of deleted plants are hidden. |
| B6 | Reject | D7 per-physical-plant tracking | Accept variety-level Lost as a stated limit. Do scope stage to the current year. |
| B7 | Reject | C3 stage-based fan-out; per-capture Undo | With A4, fan-out is just N events with one candidate each. |
| B8 | Trim | U4, D16 | Score plant, kind and inbox placement; optionally the date on sample 7. No held-out split. |
| B9 | Simplest branch | Z11/U10, U11, U14 | Tray backfill is a non-goal; drop `device`; `sown` with a bed covers direct sowing. |

## C. Endorsed as is

Z1, Z2, Z4, Z5/D11, Z6, Z7, Z8, Z9 (separate `garden_stages()` read), Z10; D3 (one `security definer` RPC, as an interface); D5 (client timeout only); D6 (`site.json` `timeZone`); D12, U5, U6; U8 ("Undo and Drop set status to `dropped`"); structural and style fixes S2-S10, Y1-Y8.
