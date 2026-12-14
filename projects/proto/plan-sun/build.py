"""Builds index.html from template.html by inlining the real garden data.

Run from the repo root:  python3 projects/proto/plan-sun/build.py
"""
import json
import pathlib
import re

ROOT = pathlib.Path(__file__).resolve().parents[3]
HERE = pathlib.Path(__file__).resolve().parent
D = ROOT / "data"


def load(name):
    return json.loads((D / name).read_text())


site = load("site.json")
seeds = []
for s in load("seeds.json"):
    m = re.search(r"(\d+)\s*days", s.get("notes") or "")
    seeds.append({
        "id": s["id"],
        "name": s["name"],
        "variety": s.get("variety") or "",
        "family": s["family"],
        "height": s.get("height", "short"),
        "have": s["status"] == "current",
        "days": int(m.group(1)) if m else None,
        "past": s["status"] == "past",
    })

data = {
    "site": {"place": site["place"], "frost": site["frost"], "months": site["months"]},
    "beds": load("beds.json"),
    "monthly": {k: v["monthly"] for k, v in load("bed_results.json").items()},
    "direction": {b: {m: v["bins"] for m, v in ms.items()} for b, ms in load("direction.json").items()},
    "needs": load("sun_needs.json"),
    "planting": load("planting.json")["beds"],
    "seeds": [s for s in seeds if not s["past"]],
}

html = (HERE / "template.html").read_text().replace("/*__DATA__*/null", json.dumps(data, separators=(",", ":")))
(HERE / "index.html").write_text(html)
print("wrote", HERE / "index.html", len(html), "bytes")
