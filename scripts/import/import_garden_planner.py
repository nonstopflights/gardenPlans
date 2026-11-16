#!/usr/bin/env python3
"""One-time import from the older Garden Planner app (Next.js + Drizzle + SQLite).

Reads a COPY of the Garden Planner database (never the original in place) and writes
the contract 1.3.0 library files:

    data/seeds.json    Garden Planner plants  -> seed library
    data/journal.json  journal_entries + plant_activities -> dated entries
    data/photos.json   plant_images (files found on disk) -> photo index
    media/photos/      the image files, renamed to <photo id>.<ext>

and adds the optional `seed` id to data/plants.json entries that clearly match one seed
(nothing else in plants.json or planting.json changes). Afterwards gardenPlans is the
home of this data; run scripts/app/sync_data.sh to refresh the manifest and the app copy.

    python3 -I scripts/import/import_garden_planner.py [--planner ~/Git/gardenPlanner] [--force]

Re-runnable: the output is deterministic. Because the files are edited in gardenPlans
after the import, it refuses to overwrite existing seeds/journal/photos files unless
--force is given.
"""
import argparse
import html
import json
import os
import re
import shutil
import sqlite3
import sys
import tempfile
import unicodedata
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
DATA = ROOT / "data"
MEDIA = ROOT / "media" / "photos"

# Garden Planner plant_type -> family name as used in data/plants.json and sun_needs.json.
FAMILY = {
    "tomato": "tomato", "pepper": "pepper", "bean": "bean", "brassica": "brassica",
    "lettuce": "lettuce", "onion": "onion", "herb": "herb", "flower": "flower",
    "squash": "squash", "melon": "melon", "greens": "greens", "root vegetable": "root",
    "vegetable": "vegetable", "other": "other",
}
# Crops whose Garden Planner type is too vague, by normalised name.
FAMILY_BY_NAME = {"tomatillo": "tomato", "artichoke": "artichoke"}

# Garden Planner beds are "Bed 1".."Bed 12" (4 x 8 ft, no positions). Their numbering
# does not line up with the scanned A1..A6 / B1..B6 beds in data/beds.json (the 2026
# contents differ from the 2027 plan), so no bed is mapped by number. Fill this in only
# when the correspondence is known, e.g. {"Bed 1": "A2"}.
BED_BY_NAME: dict[str, str] = {}
# Free-text bed mentions in activity notes that are unambiguous: there is one round bed.
BED_BY_TEXT = {"circular bed": "R", "round bed": "R"}


def fold(text: str) -> str:
    return unicodedata.normalize("NFKD", text).encode("ascii", "ignore").decode().lower()


def words(text: str) -> list[str]:
    return re.findall(r"[a-z0-9]+", fold(text))


def slug(*parts: str) -> str:
    out: list[str] = []
    for part in parts:
        for w in words(part):
            if w not in out:  # "Shishito Chile Pepper" + "Shishito" -> shishito-chile-pepper
                out.append(w)
    return "-".join(out) or "item"


def unique(base: str, taken: set[str]) -> str:
    candidate, n = base, 2
    while candidate in taken:
        candidate, n = f"{base}-{n}", n + 1
    taken.add(candidate)
    return candidate


def plain(text) -> str:
    """Rich text from the old app (<p>, <br>) as plain text."""
    if not text:
        return ""
    text = re.sub(r"(?i)<br\s*/?>", "\n", text)
    text = re.sub(r"(?i)</p>\s*<p>", "\n\n", text)
    text = html.unescape(re.sub(r"<[^>]+>", "", text))
    return re.sub(r"[ \t]+\n", "\n", text).strip()


def height_class(text):
    """'12-24 inches' / '4-6 feet' -> short (<= 2 ft), medium (<= 4 ft) or tall."""
    if not text:
        return None
    numbers = [float(n) for n in re.findall(r"\d+(?:\.\d+)?", text)]
    if not numbers:
        return None
    top = max(numbers) * (12 if re.search(r"feet|foot|ft", text, re.I) else 1)
    return "short" if top <= 24 else "medium" if top <= 48 else "tall"


def day(text):
    return text[:10] if text and re.match(r"\d{4}-\d{2}-\d{2}", text) else None


def dump_list(items: list[dict]) -> str:
    """The data/ layout: one object per line (same as GardenKit's FileRepository)."""
    if not items:
        return "[]\n"
    lines = [json.dumps(i, ensure_ascii=False, separators=(", ", ": ")) for i in items]
    return "[\n" + ",\n".join("  " + l for l in lines) + "\n]\n"


def copy_database(planner: Path, scratch: Path) -> Path:
    """Copies garden.db with its -wal/-shm so the original is never opened."""
    for suffix in ("", "-wal", "-shm"):
        src = planner / "database" / f"garden.db{suffix}"
        if src.exists():
            shutil.copy2(src, scratch / src.name)
    return scratch / "garden.db"


def main():
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--planner", type=Path, default=Path.home() / "Git" / "gardenPlanner")
    ap.add_argument("--force", action="store_true", help="overwrite existing seeds/journal/photos")
    args = ap.parse_args()

    outputs = [DATA / "seeds.json", DATA / "journal.json", DATA / "photos.json"]
    if not args.force and any(p.exists() for p in outputs):
        sys.exit("data/seeds.json, journal.json or photos.json exists; pass --force to overwrite")

    with tempfile.TemporaryDirectory(prefix="gardenplanner-") as tmp:
        db = sqlite3.connect(copy_database(args.planner, Path(tmp)))
        db.row_factory = sqlite3.Row
        plants = db.execute("select * from plants order by id").fetchall()
        beds = db.execute("select * from beds order by id").fetchall()
        entries = db.execute("select * from journal_entries order by entry_date, id").fetchall()
        activities = db.execute("select * from plant_activities order by activity_date, id").fetchall()
        images = db.execute("select * from plant_images order by coalesce(taken_at, uploaded_at), id").fetchall()
        journal_images = db.execute("select count(*) from journal_images").fetchone()[0]
        db.close()

    report: list[str] = []

    # Seeds ------------------------------------------------------------------------
    seeds, seed_of, taken = [], {}, set()
    families = {}
    for p in plants:
        name, variety = (p["name"] or "").strip(), (p["variety"] or "").strip()
        kind = (p["plant_type"] or "").strip().lower()
        family = FAMILY_BY_NAME.get(fold(name)) or FAMILY.get(kind) or slug(kind) or "other"
        families[p["plant_type"]] = family
        notes = [plain(p["growing_notes"])]
        if plain(p["harvesting_notes"]):
            notes.append("Harvest: " + plain(p["harvesting_notes"]))
        facts = []
        if p["seed_source"]:
            facts.append(f"Source: {p['seed_source'].strip()}")
        if p["days_to_maturity"]:
            facts.append(f"{p['days_to_maturity']} days to maturity")
        if p["planter_ref"]:
            facts.append(f"seed tray {p['planter_ref']}")
        if p["seed_location"]:
            facts.append(f"stored at {p['seed_location'].strip()}")
        if facts:
            notes.append("; ".join(facts) + ".")
        seed = {"id": unique(slug(name, variety), taken), "name": name, "variety": variety, "family": family}
        if height_class(p["mature_height"]):
            seed["height"] = height_class(p["mature_height"])
        seed["status"] = p["category"] if p["category"] in ("current", "want", "past") else "want"
        if any(notes):
            seed["notes"] = "\n\n".join(n for n in notes if n)
        seeds.append(seed)
        seed_of[p["id"]] = seed

    # plants.json <-> seeds: every word of the plant's variety is in the seed's name and
    # variety, the family agrees, and exactly one seed qualifies (tray must agree if both have one).
    garden_plants = json.loads((DATA / "plants.json").read_text(encoding="utf-8"))
    tray_of = {seed_of[p["id"]]["id"]: p["planter_ref"] for p in plants}
    plant_for_seed: dict[str, list[str]] = {}
    matches = []
    for gp in garden_plants:
        want = set(words(gp["variety"])) | {w for w in words(gp["name"]) if w != gp["family"]}
        hits = [s for s in seeds
                if set(words(gp["variety"])) <= set(words(s["name"] + " " + s["variety"]))
                and s["family"] == gp["family"]
                and (gp["tray"] is None or tray_of[s["id"]] in (None, gp["tray"]))]
        if len(hits) > 1:  # prefer the one that also names the crop
            hits = [s for s in hits if want <= set(words(s["name"] + " " + s["variety"] + " " + s["family"]))] or hits
        if len(hits) == 1:
            gp_new = {k: v for k, v in gp.items() if k != "notes" and k != "seed"}
            gp_new["seed"] = hits[0]["id"]
            if "notes" in gp:
                gp_new["notes"] = gp["notes"]
            gp.clear()
            gp.update(gp_new)
            plant_for_seed.setdefault(hits[0]["id"], []).append(gp["id"])
            matches.append(f"  {gp['id']:28} -> {hits[0]['id']}")
        else:
            matches.append(f"  {gp['id']:28} -> (no clear match: {len(hits)} candidates)")

    def plant_id(seed_id):
        found = plant_for_seed.get(seed_id, [])
        return found[0] if len(found) == 1 else None

    # Photos -----------------------------------------------------------------------
    photos, photo_taken, copies, missing = [], set(), [], []
    for img in images:
        rel = img["image_path"].removeprefix("/api/serve-image/").lstrip("/")
        src = next((args.planner / base / rel for base in ("database/images", "static")
                    if (args.planner / base / rel).is_file()), None)
        if src is None:
            missing.append(img["image_path"])
            continue
        seed = seed_of.get(img["plant_id"])
        taken_on = day(img["taken_at"]) or day(img["uploaded_at"])
        pid = unique(f"{taken_on}-" + slug(seed["id"] if seed else "photo"), photo_taken)
        file = pid + src.suffix.lower().replace(".jpeg", ".jpg")
        photo = {"id": pid, "file": file, "takenOn": taken_on}
        if img["bed_id"] and BED_BY_NAME.get(next((b["name"] for b in beds if b["id"] == img["bed_id"]), "")):
            photo["bed"] = BED_BY_NAME[next(b["name"] for b in beds if b["id"] == img["bed_id"])]
        if seed:
            photo["seed"] = seed["id"]
        caption = plain(img["caption"])
        if caption:
            photo["caption"] = caption
        if img["is_web_image"] and img["source_url"]:
            photo["source"] = img["source_url"]
        photos.append(photo)
        copies.append((src, file))

    # Journal ----------------------------------------------------------------------
    journal, journal_taken = [], set()
    linked_beds = []
    for e in entries:
        date = day(e["entry_date"])
        title, body = (e["title"] or "").strip(), plain(e["content"])
        journal.append({"id": unique(f"{date}-" + slug(title), journal_taken), "date": date,
                        "text": f"{title}: {body}" if title and body else title or body})
    for a in activities:
        seed = seed_of.get(a["plant_id"])
        date = day(a["activity_date"])
        description = (a["description"] or "").strip()
        label = f"{seed['name']} {seed['variety']}".strip() if seed else "Plant"
        verb = "Planted" if a["activity_type"] == "planted" else a["activity_type"].capitalize()
        if a["activity_type"] == "planted":
            text = f"{label}: {description}" if description and description != "Planted" else f"{label}: planted"
        else:
            text = f"{label}: {description}" if description else f"{label}: {verb.lower()}"
        entry = {"id": unique(f"{date}-" + slug(seed["id"] if seed else "activity"), journal_taken), "date": date}
        bed = next((b for phrase, b in BED_BY_TEXT.items() if phrase in description.lower()), None)
        if bed:
            entry["bed"] = bed
            linked_beds.append(f"  {entry['id']} -> {bed} (\"{description}\")")
        if seed and plant_id(seed["id"]):
            entry["plant"] = plant_id(seed["id"])
        if seed:
            entry["seed"] = seed["id"]
        entry["text"] = text
        journal.append(entry)
    journal.sort(key=lambda j: (j["date"], j["id"]))

    # Write ------------------------------------------------------------------------
    (DATA / "seeds.json").write_text(dump_list(seeds), encoding="utf-8")
    (DATA / "journal.json").write_text(dump_list(journal), encoding="utf-8")
    (DATA / "photos.json").write_text(dump_list(photos), encoding="utf-8")
    (DATA / "plants.json").write_text(dump_list(garden_plants), encoding="utf-8")
    MEDIA.mkdir(parents=True, exist_ok=True)
    for src, file in copies:
        shutil.copy2(src, MEDIA / file)
    size = sum((MEDIA / f).stat().st_size for _, f in copies)

    report.append(f"seeds.json: {len(seeds)} seeds "
                  f"({', '.join(f'{s}: {sum(x['status'] == s for x in seeds)}' for s in ('current', 'want', 'past'))})")
    report.append(f"journal.json: {len(journal)} entries ({len(entries)} journal, {len(activities)} activities)")
    report.append(f"photos.json: {len(photos)} photos, {size / 1e6:.1f} MB in media/photos/ "
                  f"({len(missing)} image rows skipped, file not found)")
    report += [f"  missing: {m}" for m in missing]
    if journal_images:
        report.append(f"journal_images: {journal_images} rows NOT imported")
    report.append("families: " + ", ".join(f"{k!r}->{v}" for k, v in sorted(families.items(), key=str)))
    report.append("beds (Garden Planner -> gardenPlans):")
    report += [f"  {b['name']:7} ({b['caption'] or 'no caption'}) -> {BED_BY_NAME.get(b['name'], 'unmapped')}" for b in beds]
    report.append("journal entries linked to a bed by their text:")
    report += linked_beds or ["  none"]
    report.append("plants.json -> seed:")
    report += matches
    print("\n".join(report))


if __name__ == "__main__":
    main()
