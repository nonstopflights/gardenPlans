#!/usr/bin/env python3
"""Validate every data file against its schema and write data/manifest.json.

The manifest is the entry point for any client (Mac, iPhone, web): it lists each
file with its schema, size and SHA-256, under a semantic contract version.

Run from anywhere:  python3 scripts/data/build_manifest.py
Bump CONTRACT_VERSION when the shape of a file changes (major = breaking).
"""
import hashlib
import json
import re
import sys
from pathlib import Path

CONTRACT_VERSION = "1.4.0"

DATA = Path(__file__).resolve().parents[2] / "data"

FILES = [
    ("site", "site.json", "Location, time zone, frost dates and the bed coordinate frame."),
    ("beds", "beds.json", "Bed centres and sizes in the bed-aligned frame."),
    ("sunHours", "bed_results.json", "Sun hours per day by bed: monthly and by season."),
    ("sunByTimeOfDay", "direction.json", "Sun hours by bed and month, split by time of day."),
    ("cropShade", "cropshade.json", "Sun a 6 ft crop in one bed takes from its neighbours on June 15 and August 15."),
    ("terrain", "terrain.json", "Ground grid and shadow casters for the 3D walkthrough."),
    ("heightModel", "dsm.json", "Heights of trees and buildings that shade the garden."),
    ("planting", "planting.json", "What grows in each bed in spring, summer and fall, and its height class."),
    ("plants", "plants.json", "Placed plants: variety, family, seed tray, height class, seed status and bed."),
    ("sunNeeds", "sun_needs.json", "Hours of direct sun a day each crop family needs (optional, contract 1.3.0)."),
    ("seeds", "seeds.json", "Seed library: seeds on hand, wanted or used up (optional, contract 1.3.0)."),
    ("journal", "journal.json", "Dated garden journal entries (optional, contract 1.3.0)."),
    ("photos", "photos.json", "Photo index; the files live in media/photos/, outside the manifest (optional, contract 1.3.0)."),
    ("trays", "trays.json", "Seed trays: sown cells and germination (optional, contract 1.4.0)."),
]


def load_schema(name):
    return json.loads((DATA / "schema" / name).read_text())


def is_type(value, kind):
    if kind == "boolean":
        return isinstance(value, bool)
    if kind == "null":
        return value is None
    if isinstance(value, bool):
        return False
    return isinstance(value, {
        "object": dict, "array": list, "string": str,
        "number": (int, float), "integer": int,
    }[kind])


def check(value, schema, root, path, errors):
    """Minimal JSON Schema check covering the keywords used in data/schema."""
    if "$ref" in schema:
        target, _, pointer = schema["$ref"].partition("#")
        if target:
            root = load_schema(target)
        schema = root
        for part in filter(None, pointer.split("/")):
            schema = schema[part]
    for sub in schema.get("allOf", []):
        check(value, sub, root, path, errors)
    if "anyOf" in schema:
        trials = []
        for sub in schema["anyOf"]:
            found = []
            check(value, sub, root, path, found)
            trials.append(found)
        if all(trials):
            errors.append(f"{path}: matches none of anyOf ({'; '.join(t[0] for t in trials)})")
    t = schema.get("type")
    if t:
        allowed = t if isinstance(t, list) else [t]
        if not any(is_type(value, k) for k in allowed):
            errors.append(f"{path}: expected {t}")
            return
    if "const" in schema and value != schema["const"]:
        errors.append(f"{path}: expected {schema['const']!r}")
    if "enum" in schema and value not in schema["enum"]:
        errors.append(f"{path}: not one of {schema['enum']}")
    if isinstance(value, bool):
        return
    if isinstance(value, (int, float)):
        if "minimum" in schema and value < schema["minimum"]:
            errors.append(f"{path}: below {schema['minimum']}")
        if "maximum" in schema and value > schema["maximum"]:
            errors.append(f"{path}: above {schema['maximum']}")
        if "exclusiveMinimum" in schema and value <= schema["exclusiveMinimum"]:
            errors.append(f"{path}: not above {schema['exclusiveMinimum']}")
    if isinstance(value, str) and "pattern" in schema and not re.search(schema["pattern"], value):
        errors.append(f"{path}: does not match {schema['pattern']}")
    if isinstance(value, list):
        if len(value) < schema.get("minItems", 0):
            errors.append(f"{path}: fewer than {schema['minItems']} items")
        if len(value) > schema.get("maxItems", len(value)):
            errors.append(f"{path}: more than {schema['maxItems']} items")
        if "items" in schema:
            for i, item in enumerate(value):
                check(item, schema["items"], root, f"{path}[{i}]", errors)
    if isinstance(value, dict):
        for key in schema.get("required", []):
            if key not in value:
                errors.append(f"{path}: missing {key}")
        props = schema.get("properties", {})
        for key, item in value.items():
            if "propertyNames" in schema:
                check(key, schema["propertyNames"], root, f"{path}.<key {key}>", errors)
            if key in props:
                check(item, props[key], root, f"{path}.{key}", errors)
            elif isinstance(schema.get("additionalProperties"), dict):
                check(item, schema["additionalProperties"], root, f"{path}.{key}", errors)


def main():
    entries, errors = [], []
    for file_id, name, description in FILES:
        raw = (DATA / name).read_bytes()
        schema_name = f"schema/{Path(name).stem}.schema.json"
        schema = load_schema(f"{Path(name).stem}.schema.json")
        check(json.loads(raw), schema, schema, name, errors)
        entries.append({
            "id": file_id,
            "path": name,
            "schema": schema_name,
            "bytes": len(raw),
            "sha256": hashlib.sha256(raw).hexdigest(),
            "description": description,
        })
    if errors:
        print("\n".join(errors[:50]), file=sys.stderr)
        sys.exit(f"{len(errors)} schema error(s); manifest not written")
    manifest = {
        "$schema": "schema/manifest.schema.json",
        "contractVersion": CONTRACT_VERSION,
        "files": entries,
    }
    (DATA / "manifest.json").write_text(json.dumps(manifest, indent=2) + "\n")
    print(f"data/manifest.json: {len(entries)} files, contract {CONTRACT_VERSION}")


if __name__ == "__main__":
    main()
