from pathlib import Path

root = Path(__file__).resolve().parents[2]
site = root / "projects" / "site"
html = (site / "walk.template.html").read_text()
html = html.replace("__SUNJS__", (site / "sun.js").read_text())
html = html.replace("@@DSM@@", (root / "data" / "dsm.json").read_text())
html = html.replace("@@TERRAIN@@", (root / "data" / "terrain.json").read_text())
Path("garden-walk.html").write_text(html)
print(len(html))
