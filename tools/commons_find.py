"""Find free-licence photos on Wikimedia Commons and build a contact sheet to choose from.

Run: tools/venv/bin/python tools/commons_find.py <out_dir> "<key>=<search words>" ...
Writes <out_dir>/candidates.json and <out_dir>/sheet.html (4 candidates per key).
Only licences that allow reuse with attribution are kept (CC0, Public domain, CC BY, CC BY-SA).
"""
import json, sys, urllib.parse, urllib.request, urllib.error, html, re, time, os
API = "https://commons.wikimedia.org/w/api.php"
UA = {"User-Agent": "rasoi-recipe-site/1.0 (personal, non-commercial)"}
OK = re.compile(r"^(CC0|Public domain|CC BY(-SA)? [0-9.]+)", re.I)
out_dir = sys.argv[1]
res = json.load(open(out_dir + "/candidates.json")) if os.path.exists(out_dir + "/candidates.json") else {}
for arg in sys.argv[2:]:
    key, q = arg.split("=", 1)
    if res.get(key): continue
    p = {"action": "query", "format": "json", "generator": "search", "gsrnamespace": 6, "gsrlimit": 15,
         "gsrsearch": q + " filetype:bitmap", "prop": "imageinfo", "iiprop": "url|extmetadata|size", "iiurlwidth": 640}
    for wait in (0, 20, 60, 120):
        time.sleep(wait or 4)
        try:
            data = json.load(urllib.request.urlopen(urllib.request.Request(API + "?" + urllib.parse.urlencode(p), headers=UA), timeout=30)); break
        except urllib.error.HTTPError as e:
            if e.code != 429: raise
    else:
        continue
    pages = sorted(data.get("query", {}).get("pages", {}).values(), key=lambda x: x.get("index", 99))
    keep = []
    for pg in pages:
        ii = (pg.get("imageinfo") or [{}])[0]; md = ii.get("extmetadata", {})
        lic = md.get("LicenseShortName", {}).get("value", "")
        if not OK.match(lic) or ii.get("width", 0) < 500: continue
        artist = re.sub("<[^>]+>", "", md.get("Artist", {}).get("value", "")).strip()
        keep.append({"title": pg["title"], "thumb": ii.get("thumburl"), "page": ii.get("descriptionurl"), "license": lic, "artist": artist[:80]})
        if len(keep) == 4: break
    res[key] = keep
    print(key, len(keep), flush=True)
    json.dump(res, open(out_dir + "/candidates.json", "w"), indent=1)
json.dump(res, open(out_dir + "/candidates.json", "w"), indent=1)
cells = []
for key, ks in res.items():
    cells.append('<div class="row"><b>%s</b>%s</div>' % (key, "".join('<figure><img src="%s"><figcaption>%d</figcaption></figure>' % (html.escape(k["thumb"]), n) for n, k in enumerate(ks))))
open(out_dir + "/sheet.html", "w").write('<html><body style="font:14px sans-serif;margin:0"><style>.row{display:flex;align-items:center;gap:6px;border-bottom:1px solid #ccc;height:150px}.row b{width:130px}figure{margin:0;position:relative}img{height:140px;width:190px;object-fit:cover}figcaption{position:absolute;top:2px;left:4px;background:#fff;padding:0 4px;font-weight:bold}</style>' + "".join(cells) + "</body></html>")
