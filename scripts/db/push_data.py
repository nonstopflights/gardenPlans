#!/usr/bin/env python3
"""Upload data/plants.json and data/planting.json to the PostgREST server.

Seeds a fresh database (db/001_garden.sql) or overwrites the server's copy with the
repo's. The server keeps what it replaced in garden_history.

    GARDEN_API_TOKEN=... python3 scripts/db/push_data.py [--url https://api.elchert.net]

The token can instead live in the login Keychain:
    security add-generic-password -s garden-api -a api.elchert.net -w
"""
import argparse
import json
import os
import subprocess
import sys
import urllib.error
import urllib.request
from pathlib import Path
from urllib.parse import urlparse

DATA = Path(__file__).resolve().parents[2] / "data"


def token_for(url: str) -> str:
    token = os.environ.get("GARDEN_API_TOKEN")
    if token:
        return token.strip()
    host = urlparse(url).hostname
    found = subprocess.run(["security", "find-generic-password", "-s", "garden-api", "-a", host, "-w"],
                           capture_output=True, text=True)
    if found.returncode == 0:
        return found.stdout.strip()
    sys.exit("No token: set GARDEN_API_TOKEN or add the 'garden-api' Keychain item")


def call(url: str, token: str, function: str, body: dict):
    req = urllib.request.Request(f"{url}/rpc/{function}", data=json.dumps(body).encode(), method="POST",
                                 headers={"Authorization": f"Bearer {token}", "Content-Type": "application/json",
                                          "Accept": "application/json", "User-Agent": "garden-app"})
    try:
        with urllib.request.urlopen(req, timeout=20) as r:
            return json.loads(r.read())
    except urllib.error.HTTPError as e:
        sys.exit(f"{function}: HTTP {e.code} {e.read()[:300].decode(errors='replace')}")


def main():
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--url", default=os.environ.get("GARDEN_API_URL", "https://api.elchert.net"))
    ap.add_argument("--library", action="store_true",
                    help="also push seeds.json, journal.json and photos.json (needs db/002_seeds_journal_photos.sql)")
    args = ap.parse_args()
    url = args.url.rstrip("/")
    token = token_for(url)
    plants = json.loads((DATA / "plants.json").read_text(encoding="utf-8"))
    planting = json.loads((DATA / "planting.json").read_text(encoding="utf-8"))
    saved = call(url, token, "save_plants", {"items": plants})
    plan = call(url, token, "save_planting", {"plan": planting})
    print(f"Server now has {len(saved)} plants and the {plan['year']} plan for {len(plan['beds'])} beds.")
    if args.library:
        for name, function in (("seeds", "save_seeds"), ("journal", "save_journal"), ("photos", "save_photos")):
            items = json.loads((DATA / f"{name}.json").read_text(encoding="utf-8"))
            print(f"Server now has {len(call(url, token, function, {'items': items}))} {name} items.")


if __name__ == "__main__":
    main()
