"""Merge a patch file into the site data.

Run:  tools\\venv\\Scripts\\python.exe tools\\merge_patch.py <patch.json>
Patch = {"recipes": [...], "ingredients": [...]}. Items replace the one with the same id, or are added.
"""
import json
import sys
from pathlib import Path

DATA = Path(__file__).resolve().parent.parent / "docs" / "data"
patch = json.loads(Path(sys.argv[1]).read_text("utf-8-sig"))

for key, name in (("recipes", "recipes.json"), ("ingredients", "ingredients.json")):
    path = DATA / name
    doc = json.loads(path.read_text("utf-8-sig"))
    by_id = {x["id"]: n for n, x in enumerate(doc["items"])}
    for item in patch.get(key, []):
        if item["id"] in by_id:
            doc["items"][by_id[item["id"]]] = item
        else:
            doc["items"].append(item)
    # one item per line keeps the file easy to read and edit
    lines = ",\n".join("    " + json.dumps(x, ensure_ascii=False) for x in doc["items"])
    head = json.dumps(doc["_help"], ensure_ascii=False)
    path.write_text('{\n  "_help": ' + head + ',\n  "items": [\n' + lines + "\n  ]\n}\n", "utf-8", newline="\n")
    print(name, len(doc["items"]), "items")
