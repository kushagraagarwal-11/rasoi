"""Make the Hindi audio files for the site.

Run:  tools/venv/bin/python tools/build_audio.py
It only makes files that are missing or whose text changed.
"""
import asyncio
import hashlib
import json
from pathlib import Path

import edge_tts

VOICE = "hi-IN-SwaraNeural"
RATE = "+8%"  # 1.2x of the earlier -10% speed (0.9 x 1.2 = 1.08), asked for on 7-Dec

ROOT = Path(__file__).resolve().parent.parent / "docs"
AUDIO = ROOT / "audio"
MANIFEST = AUDIO / "manifest.json"

UI = {
    "aaj": "यह आज का काम है। पहले वो काम करो जिनमें समय लगता है। फिर खाना बनाओ। जिस खाने की फोटो दबाओगी, उसे बनाने का तरीका सुनाई देगा। जाने से पहले कल की तैयारी कर दो।",
    "pehle": "सबसे पहले ये काम करो, इनमें समय लगता है।",
    "banana": "अब यह खाना बनाना है।",
    "baad": "खाना बनाने के बाद ये काम करो।",
    "jaane": "जाने से पहले ये काम करो।",
    "kal_saaman": "कल का सामान देख लो। जो नहीं है, वो बता दो।",
    "thaw_chicken": "कल के लिए चिकन का एक पैकेट फ़्रीज़र से निकाल कर फ़्रिज में रख दो। बाहर मत रखना, बाहर रखने से खराब हो जाता है। फ़्रिज में रात भर में धीरे पिघल जाता है।",
    "thaw2_chicken": "कल के लिए चिकन के दो पैकेट फ़्रीज़र से निकाल कर फ़्रिज में रख दो। बाहर मत रखना, बाहर रखने से खराब हो जाता है। फ़्रिज में रात भर में धीरे पिघल जाता है।",
    "thaw_keema": "कल के लिए कीमे का एक पैकेट फ़्रीज़र से निकाल कर फ़्रिज में रख दो। बाहर मत रखना, बाहर रखने से खराब हो जाता है। फ़्रिज में रात भर में धीरे पिघल जाता है।",
    "thaw2_keema": "कल के लिए कीमे के दो पैकेट फ़्रीज़र से निकाल कर फ़्रिज में रख दो। बाहर मत रखना, बाहर रखने से खराब हो जाता है। फ़्रिज में रात भर में धीरे पिघल जाता है।",
    "thaw_prawn": "कल के लिए झींगे का एक पैकेट फ़्रीज़र से निकाल कर फ़्रिज में रख दो। बाहर मत रखना, बाहर रखने से खराब हो जाता है। फ़्रिज में रात भर में धीरे पिघल जाता है।",
    "thaw2_prawn": "कल के लिए झींगे के दो पैकेट फ़्रीज़र से निकाल कर फ़्रिज में रख दो। बाहर मत रखना, बाहर रखने से खराब हो जाता है। फ़्रिज में रात भर में धीरे पिघल जाता है।",
    "check_chicken": "शाम के चिकन का पैकेट फ़्रिज में होना चाहिए। अगर अभी फ़्रीज़र में है, तो अभी निकाल कर फ़्रिज में रख दो।",
    "check_keema": "शाम के कीमे का पैकेट फ़्रिज में होना चाहिए। अगर अभी फ़्रीज़र में है, तो अभी निकाल कर फ़्रिज में रख दो।",
    "check_prawn": "शाम के झींगे का पैकेट फ़्रिज में होना चाहिए। अगर अभी फ़्रीज़र में है, तो अभी निकाल कर फ़्रिज में रख दो।",
    "kal": "कल यह खाना बनाना है। नीचे कल का सारा सामान है। जो सामान घर में नहीं है, उसके नाम पर दबाओ। फोटो दबाओगी तो बड़ी फोटो दिखेगी। फिर हरा बटन दबा कर व्हाट्सऐप पर भेज दो।",
    "khatam": "ऊपर से सामान का ग्रुप चुनो। जो सामान खत्म हो गया है या खत्म होने वाला है, उसके नाम पर दबाओ। फोटो दबाओगी तो बड़ी फोटो दिखेगी। फिर हरा बटन दबा कर व्हाट्सऐप पर भेज दो।",
    "sab": "यहाँ सारे खाने हैं। जिस खाने की फोटो दबाओगी, उसे बनाने का तरीका सुनाई देगा।",
    "thaw3_chicken": "कल के लिए चिकन के तीन पैकेट फ़्रीज़र से निकाल कर फ़्रिज में रख दो। बाहर मत रखना, बाहर रखने से खराब हो जाता है। फ़्रिज में रात भर में धीरे पिघल जाता है।",
    "thaw4_chicken": "कल के लिए चिकन के चार पैकेट फ़्रीज़र से निकाल कर फ़्रिज में रख दो। बाहर मत रखना, बाहर रखने से खराब हो जाता है। फ़्रिज में रात भर में धीरे पिघल जाता है।",
    "thaw3_keema": "कल के लिए कीमे के तीन पैकेट फ़्रीज़र से निकाल कर फ़्रिज में रख दो। बाहर मत रखना, बाहर रखने से खराब हो जाता है। फ़्रिज में रात भर में धीरे पिघल जाता है।",
    "thaw4_keema": "कल के लिए कीमे के चार पैकेट फ़्रीज़र से निकाल कर फ़्रिज में रख दो। बाहर मत रखना, बाहर रखने से खराब हो जाता है। फ़्रिज में रात भर में धीरे पिघल जाता है।",
    "thaw3_prawn": "कल के लिए झींगे के तीन पैकेट फ़्रीज़र से निकाल कर फ़्रिज में रख दो। बाहर मत रखना, बाहर रखने से खराब हो जाता है। फ़्रिज में रात भर में धीरे पिघल जाता है।",
    "thaw4_prawn": "कल के लिए झींगे के चार पैकेट फ़्रीज़र से निकाल कर फ़्रिज में रख दो। बाहर मत रखना, बाहर रखने से खराब हो जाता है। फ़्रिज में रात भर में धीरे पिघल जाता है।",
    "shuru": "इसे सबसे पहले शुरू करो, इसमें सबसे ज़्यादा टाइम लगता है।",
    "double": "चार लोगों के लिए बनाना है। हर चीज़ डबल करो, चिकन के दो पैकेट।",
    "khali": "आज का खाना अभी तय नहीं हुआ है। दीदी से पूछ लो।",
}


def load(name):
    return json.loads((ROOT / "data" / name).read_text("utf-8-sig"))["items"]


def jobs():
    out = {}
    for k, text in UI.items():
        out[f"ui/{k}.mp3"] = text
    menu = json.loads((ROOT / "data" / "menu.json").read_text("utf-8-sig"))
    for sh in menu.get("shifts", []):
        for n, line in enumerate(sh.get("after", []), 1):
            out[f"shift/{sh['id']}_{n}.mp3"] = line["s"]
    for n, rule in enumerate(load("rules.json"), 1):
        out[f"rule/{n}.mp3"] = rule["s"]
    for i in load("ingredients.json"):
        out[f"i/{i['id']}.mp3"] = i["say"]
    for r in load("recipes.json"):
        out[f"r/{r['id']}_name.mp3"] = r["say"]
        for n, p in enumerate(r.get("prep", []), 1):
            out[f"r/{r['id']}_prep{n}.mp3"] = p["s"]
        for n, step in enumerate(r["steps"], 1):
            out[f"r/{r['id']}_{n}.mp3"] = step["s"]
        if r.get("dabba"):
            out[f"r/{r['id']}_dabba.mp3"] = r["dabba"]["s"]
        if r.get("firsttime"):
            out[f"r/{r['id']}_first.mp3"] = r["firsttime"]["s"]
    mach = ROOT / "data" / "machines.json"
    if mach.exists():
        for m in json.loads(mach.read_text("utf-8"))["items"]:
            for n, step in enumerate(m["steps"], 1):
                out[f"m/{m['id']}_{n}.mp3"] = step["s"]
    return out


async def main():
    want = jobs()
    old = json.loads(MANIFEST.read_text("utf-8")) if MANIFEST.exists() else {}
    sem = asyncio.Semaphore(4)
    done = {}

    async def make(rel, text):
        h = hashlib.sha1(f"{VOICE}|{RATE}|{text}".encode("utf-8")).hexdigest()
        path = AUDIO / rel
        if old.get(rel) == h and path.exists():
            done[rel] = h
            return
        path.parent.mkdir(parents=True, exist_ok=True)
        err = None
        async with sem:
            for attempt in range(3):
                try:
                    await edge_tts.Communicate(text, VOICE, rate=RATE).save(str(path))
                    done[rel] = h
                    print("made", rel)
                    return
                except Exception as e:  # network hiccup: retry
                    err = e
                    await asyncio.sleep(2)
            print("FAILED", rel, err)

    await asyncio.gather(*(make(rel, text) for rel, text in want.items()))

    # remove audio that is no longer used
    for f in AUDIO.rglob("*.mp3"):
        rel = f.relative_to(AUDIO).as_posix()
        if rel not in want:
            f.unlink()
            print("removed", rel)

    MANIFEST.write_text(json.dumps(done, indent=1), "utf-8")
    print(f"{len(done)}/{len(want)} audio files ready")


asyncio.run(main())
