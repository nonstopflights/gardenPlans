from pathlib import Path

root = Path(__file__).resolve().parents[2]
site = root / "projects" / "site"
html = (site / "sunmap.template.html").read_text()
html = html.replace("__SUNJS__", (site / "sun.js").read_text())
html = html.replace("__DSM__", (root / "data" / "dsm.json").read_text())
Path("garden-sun-map.html").write_text(html)
print(len(html))
