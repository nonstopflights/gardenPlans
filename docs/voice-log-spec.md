# Garden voice log: spec

Dec 6, 2026 · Adam Elchert · Living copy: https://claude.ai/artifact/112GQbHpkWKuBpfy3WUBCu

## Problem and goals

Logging garden work must take almost no effort. Adam says what happened, hands dirty and energy low, and the web app keeps every plant's status current.

Today one plant lives in five places: the seed library, the plant list, seed trays, the season plan's free text and the journal. Only tray sowing dates and journal entries carry a date, so Adam is the only link between them.

**Goals**

1. Capture by voice without touching the phone: "Hey Siri, garden" on iPhone or Apple Watch.
2. Save what the app is confident about without asking. Everything else waits in an inbox.
3. Show each plant's stage and the date it got there.
4. Treat silence as normal. No input never creates a reminder or a nag.

**Success looks like**

- The parser gets at least 17 of 20 test updates right before anything else is built (Phases).
- By June, voice is how Adam logs most garden work.
- The inbox stays short enough to clear in under a minute.

## Decisions and non-goals

**Decided**

- Web app only, in `web/` of the gardenPlans repo. The Mac app is out of scope.
- Adam decides what to grow. The app tracks; it does not recommend crops.
- Capture runs on iPhone and Apple Watch through a Siri Shortcut.
- An AI API key lives on the server, never in the browser or the Shortcut.
- Confident updates save on their own. Unsure ones go to the inbox.
- Words are never lost: every capture is stored before any AI call.

**Not in this spec**

- Crop recommendations, companion planting, layout planning.
- Push notifications or reminders.
- Spoken back-and-forth conversation. The Shortcut reads back one short sentence.
- A native iOS app.
- The frost-date timeline. It gets its own spec once stages exist.

## How it works

1. "Hey Siri, Garden" on the Watch or iPhone dictates the words and posts them to the server.
2. The server stores the words first, before any AI call.
3. The AI reads them, knowing the plants, beds and dates.
4. Sure, and exactly one plant matched? Yes: the event is saved, and the plant's stage and the journal update. No: it goes to the inbox.
5. If the AI call fails, the stored words go to the inbox as unsorted.
6. From the inbox, Save or Fix sends an item to saved; Drop discards it.

The words are stored before the AI runs, so a failed call still reaches the inbox as unsorted and nothing Adam says is lost.

## Data model

Two new tables hold what was said and what it changed; a plant's stage is computed from its events. Add them in `db/004_voice_log.sql`, following the existing `garden_*` read and `save_*` write functions and the `garden_history` snapshots.

**`garden_captures`**: one row per thing Adam said

| Column | Type | Notes |
| --- | --- | --- |
| id | uuid | |
| received_at | timestamptz | |
| transcript | text | Exactly what Siri heard |
| device | text | `watch`, `phone` or `web` |
| parse | jsonb | The model's raw output, kept for tuning |
| model | text | Model name used |
| outcome | text | `saved`, `partial`, `inbox` or `unsorted` (AI failed) |

**`garden_events`**: one row per change to a plant

| Column | Type | Notes |
| --- | --- | --- |
| id | uuid | |
| capture_id | uuid | Null when entered on the web |
| on_date | date | Defaults to the capture's day |
| plant_id | text | `plants.id`; null until resolved |
| bed | text | Bed id such as `A2` |
| kind | text | `sown`, `up`, `transplanted`, `harvested`, `lost` or `note` |
| quantity | int | "three tomatoes" → 3 |
| amount | text | Free text such as "2 lb" |
| note | text | |
| confidence | numeric | 0 to 1, from the model |
| status | text | `saved`, `pending` (inbox) or `dropped` |

**Stage, computed, not stored**: a SQL function adds `stage` and `stageOn` to each plant in `garden_plants()`, from its latest saved non-note event.

| Latest event | Stage shown |
| --- | --- |
| none | Planned |
| sown | Sown |
| up | Sprouted |
| transplanted | In bed |
| harvested | Harvesting |
| lost | Lost |

**Journal**: each capture also writes a `journal_entries` row (date, transcript, plant and bed when there is one). The existing journal stays complete with no new screen.

## Capture endpoint and AI parsing

One new route on the Hono server, `POST /hook/capture`, takes words and returns one sentence for Siri to read back.

**Auth.** The Shortcut can't do the cookie sign-in, so the route sits outside the `/api/*` session middleware. It needs `Authorization: Bearer $GARDEN_CAPTURE_TOKEN`. A wrong or missing token returns 401. The web app's own text box posts to the same handler through the normal session.

**Request**

```json
{ "text": "planted three Cherokee Purple in A2, the Buratino died", "device": "watch" }
```

**Response**

```json
{ "say": "Saved: 3 Cherokee Purple in A2, Buratino lost.", "saved": 2, "inbox": 0 }
```

**Order of work in the handler**

1. Insert the capture row first, outcome `unsorted`. Words are now safe.
2. Build the context and call the model.
3. Apply the confidence rules, write events, set the outcome, write the journal row.
4. Return `say`. If the model call fails, return "Got it. I'll sort that out later." The capture shows in the inbox.

**Context sent to the model**: today's date; frost dates from `site.json`; bed ids; every plant's id, name, variety, bed and current stage; the last 10 events. Garden data only.

**Model**: Claude through the Anthropic API, with a JSON schema for the output. Server env: `ANTHROPIC_API_KEY`, `GARDEN_AI_MODEL` (a small, fast model is enough), `GARDEN_AUTOSAVE_AT` (default 0.8).

**Model output**

```json
{ "events": [ { "kind": "transplanted", "plant_id": "tomato-cherokee-purple", "plant_heard": "Cherokee Purple", "bed": "A2", "quantity": 3, "amount": null, "note": null, "on_date": "2027-05-08", "confidence": 0.93 } ], "unclear": ["peppers look yellow: which peppers?"] }
```

**Confidence rules** (unit-tested)

- Save when confidence ≥ `GARDEN_AUTOSAVE_AT` and `plant_id` matches exactly one plant.
- A plant name that fits two records (Mesclun and Buttercrunch are both lettuce) goes to the inbox.
- A name that isn't in the plant list goes to the inbox as "new plant?".
- `note` events with no plant save as journal-only.
- Relative dates ("yesterday", "Saturday") are resolved by the model from today's date; otherwise today.
- Every saved event can be undone from its plant page.

## Screens and the Shortcut

The web app gains one screen and two small additions; all must work at the phone size the e2e tests already use (390 × 844).

**Inbox** (new tab, count badge when not empty)

- Each item shows what Adam said, what the app understood, and three buttons: Save, Fix, Drop.
- Fix opens a small form, prefilled: plant (dropdown), what happened, date, quantity.
- "Unsorted" captures (AI failed) offer Sort again.
- Empty state: "Nothing to check." No counts of overdue work, ever.

**Plants** (existing screen)

- A stage chip and date on each plant: "In bed · May 8".
- A plant page lists its events newest first, each with Undo.

**Tell the garden** (text box at the top of Plants)

- Type, or use the keyboard's mic, and send. It goes through the same parser. Useful at the desk and as a fallback.

**The Siri Shortcut**, named "Garden" so "Hey Siri, Garden" runs it on iPhone and Apple Watch

1. Dictate Text.
2. Get Contents of URL: POST to `https://<web app host>/hook/capture`, header `Authorization: Bearer <token>`, JSON body with `text` set to the dictated text and `device`.
3. Get Dictionary Value `say`.
4. Speak Text (on the Watch, Show Result).

Write the setup steps, with the token left as a placeholder, to `docs/voice-log-shortcut.md`.

## Phases and acceptance

Build in four phases; Phase 1 does not start until the parser passes the 20-update test.

1. **Phase 0: prove the parser.** `scripts/voice/eval.ts` runs the 20 sample updates in `scripts/voice/samples.json` through the parser and compares the result to expected events. Pass = at least 17 with the right plant and kind. Tune the prompt and threshold here.
2. **Phase 1: capture.** `db/004_voice_log.sql`, `POST /hook/capture`, the journal write, the Shortcut doc.
3. **Phase 2: inbox and stages.** Inbox screen, stage chips, plant event list with Undo, Tell the garden box.
4. **Phase 3: extras.** Weekly recap section on Plants (what happened, what's next). Photo capture. QR plant stakes that open `/p/<plant id>` with the text box ready.

**Acceptance criteria**

- [ ] On the Watch, "Hey Siri, Garden" then "planted three Cherokee Purple in A2" saves a `transplanted` event for that plant, dated today, quantity 3, and Siri reads it back.
- [ ] A plant name that isn't in the list saves nothing and appears in the inbox as "new plant?".
- [ ] A name matching two plants goes to the inbox, not to either plant.
- [ ] With the API key removed, a capture is still stored, Siri says it will sort it later, and it shows in the inbox as unsorted.
- [ ] Every saved event can be undone from its plant page, and the stage chip updates.
- [ ] A wrong or missing bearer token returns 401. The token never reaches the browser or the logs.
- [ ] Vitest covers the confidence rules. Playwright, against the existing mock PostgREST, covers capture → inbox → Save at 1280 × 800 and 390 × 844.

## Phase 0 sample updates

Draft set of 20, built from the real plant list and beds. Reword any line that doesn't sound like Adam; the expected column is what the parser must return. Three go to the inbox on purpose, and five use misheard names. The same set, with exact plant ids, is in `scripts/voice/samples.json`. Pass = 17 of 20 match on plant and kind, and every inbox case lands in the inbox.

| # | Day | What Adam says | Expected |
| --- | --- | --- | --- |
| 1 | Feb 26 | started the shishito and the jalapeños in the starter tray today | Saved: sown · Shishito; sown · Early Jalapeño |
| 2 | Mar 6 | the jalapeños are up | Saved: up · Early Jalapeño |
| 3 | Mar 8 | bee keen yo peppers finally sprouted | Saved: up · Biquinho Yellow |
| 4 | Mar 10 | seeded the buttercrunch and the mesclun | Saved: sown · Buttercrunch; sown · Mesclun |
| 5 | Mar 20 | lettuce is up | Inbox: matches two lettuces |
| 6 | Apr 2 | moved the buttercrunch and mesclun out to A2 | Saved: transplanted · Buttercrunch, A2; transplanted · Mesclun, A2 |
| 7 | Apr 5 | broccolini went into B six yesterday, six plants | Saved: transplanted · Broccolini, B6, 6, dated Apr 4 |
| 8 | May 10 | planted three cherry key purple in A2, the Buratino didn't make it | Saved: transplanted · Cherokee Purple, A2, 3; lost · Buratino |
| 9 | May 10 | costa lotto's in too, two of them | Saved: transplanted · Costoluto Genovese, A2, 2 |
| 10 | May 12 | mushroom basket and the yellow pears are in B2 | Saved: transplanted · Mushroom Basket, B2; transplanted · Yellow Pear, B2 |
| 11 | May 15 | all the peppers in B3 are in the ground | Saved: transplanted · Shishito, Early Jalapeño, Biquinho Yellow, Big Thai, all B3 |
| 12 | May 16 | poblanos and the pasillas went in B4 | Saved: transplanted · Ancho Poblano, B4; transplanted · Pasilla Bajio, B4 |
| 13 | May 20 | planted zucchini in A5 | Inbox: new plant? (zucchini isn't in the plant list) |
| 14 | May 22 | tomatillos are in, A1 | Inbox: new plant? (tomatillo isn't in the plant list) |
| 15 | May 28 | pulled the broccolini, it bolted | Saved: lost · Broccolini, note "bolted" |
| 16 | Jun 3 | the peppers look kind of yellow | Saved: note, no plant, journal only |
| 17 | Jun 10 | aphids on the kale | Saved: note · Kale |
| 18 | Jul 18 | first two Cherokee Purples today | Saved: harvested · Cherokee Purple, 2 |
| 19 | Jul 25 | got about a pound of shishitos | Saved: harvested · Shishito, amount "1 lb" |
| 20 | Aug 2 | uh, watered everything, it's been dry | Saved: note, no plant, journal only |

## Open questions and risks

**Open questions**

- [ ] Where is the web app hosted, and is it reachable over HTTPS from the phone off home Wi-Fi? The Shortcut needs a public URL.
- [ ] The Mac app reads the same PostgREST tables. New tables don't touch it, but should `garden_plants()` gain `stage` and `stageOn`, or should the web app use a separate function?
- [ ] Does Dictate Text run on the Watch itself, or hand off to the phone? Test it in Phase 1; Ask for Input is the fallback.
- [ ] A monthly cap on AI spend, or just log usage per capture?

**Risks**

- **Wrong auto-saves.** Mitigation: Undo on every event, and the recap shows what was saved. Raise the threshold if Phase 0 shows mistakes.
- **Siri mishears plant names outdoors.** Mitigation: the model gets the full plant list, so near-misses still match; Phase 0 includes a few mangled names.
- **Plants not in the list yet.** Every new variety lands in the inbox the first time. Fine early on; a later "add it" button in the inbox closes the loop.
