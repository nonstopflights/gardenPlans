#!/bin/sh
# Validate /data, rebuild data/manifest.json, and copy the contract into the
# GardenKit package resources. Run after any change under /data.
set -eu
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
DEST="$ROOT/app/Sources/GardenKit/Resources/data"

python3 -I "$ROOT/scripts/data/build_manifest.py"

rm -rf "$DEST"
mkdir -p "$DEST/schema"
cp "$ROOT/data/manifest.json" "$DEST/"
cp "$ROOT"/data/schema/*.schema.json "$DEST/schema/"
python3 -I - "$ROOT/data/manifest.json" <<'EOF' | while read -r f; do cp "$ROOT/data/$f" "$DEST/$f"; done
import json, sys
for entry in json.load(open(sys.argv[1]))["files"]:
    print(entry["path"])
EOF
echo "Copied the data contract to ${DEST#$ROOT/}"
