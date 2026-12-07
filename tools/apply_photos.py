"""Put the photos listed in tools/photos.json onto recipes and ingredients (img + credit).

Run after every merge_patch.py (a patch replaces whole items and would drop img/credit):
    tools/venv/bin/python tools/apply_photos.py
Own photos (taken in the house) can be listed with "by": "Ghar ki photo" and no licence/url.
"""
import json
from pathlib import Path
ROOT = Path(__file__).resolve().parent.parent
photos = json.loads((ROOT / "tools" / "photos.json").read_text("utf-8"))
for name, key in (("recipes.json", "recipes"), ("ingredients.json", "ingredients")):
    path = ROOT / "docs" / "data" / name
    doc = json.loads(path.read_text("utf-8"))
    n = 0
    for item in doc["items"]:
        ph = photos.get(key, {}).get(item["id"])
        if not ph:
            continue
        item["img"] = ph["img"]
        item["credit"] = {k: ph.get(k, "") for k in ("by", "license", "url")}
        n += 1
    head = "".join("  %s: %s,\n" % (json.dumps(k), json.dumps(v, ensure_ascii=False)) for k, v in doc.items() if k != "items")
    lines = ",\n".join("    " + json.dumps(x, ensure_ascii=False) for x in doc["items"])
    path.write_bytes(("{\n" + head + '  "items": [\n' + lines + "\n  ]\n}\n").encode("utf-8"))
    print(name, n, "photos")
