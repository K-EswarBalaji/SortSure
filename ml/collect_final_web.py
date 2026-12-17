"""Get internet candidates for the final test from Wikimedia Commons (free licences, recorded in candidates.csv).
Photos imported from Flickr are skipped: COCO and Open Images (training data) come from Flickr."""
import csv, io, json, pathlib, re, time, urllib.parse, urllib.request
from PIL import Image

OUT = pathlib.Path(__file__).resolve().parent.parent / "data" / "final_test" / "web_candidates"
Q = {
 "battery_b": ["AA battery", "coin cell battery", "9V battery", "AAA batteries", "18650 battery cell"],
 "remote_control_b": ["remote control television handheld", "air conditioner remote control"],
 "computer_mouse_b": ["wireless computer mouse", "bluetooth mouse computer"],
 "computer_mouse_n": ["USB computer mouse wired", "optical mouse cable PS/2"],
 "headphones_n": ["wired earphones 3.5 mm", "wired headphones cable jack"],
 "headphones_b": ["true wireless earbuds charging case", "bluetooth headphones"],
 "toothbrush_b": ["electric toothbrush"],
 "toothbrush_n": ["manual toothbrush", "toothbrush plastic bristles"],
 "toy_b": ["radio controlled toy car", "battery operated toy robot"],
 "cardboard_n": ["empty cardboard box", "corrugated cardboard box", "egg carton"],
 "food_waste_n": ["banana peel", "orange peel", "vegetable peelings", "apple core", "egg shells kitchen waste"],
 "paper_n": ["crumpled paper", "newspaper folded", "paper bag", "envelope letter"],
 "trash_n": ["chips packet empty", "candy wrapper litter", "snack wrapper litter", "chocolate wrapper"],
 "headphones_n2": ["earphones", "in-ear headphones", "headphones", "headset cable"],
 "computer_mouse_n2": ["computer mouse", "optical mouse", "USB mouse"],
 "toothbrush_b2": ["Oral-B toothbrush rechargeable", "sonic toothbrush", "electric toothbrush Braun"],
 "unknown_b": ["LED flashlight", "pocket calculator", "power bank USB", "vape pen electronic cigarette"],
 "remote_control_b2": ["TV remote control", "infrared remote control", "television remote"],
 "toy_b2": ["RC car toy", "toy robot electronic", "toy drone quadcopter"],
 "glass_n": ["empty glass bottle", "empty glass jar", "beer bottle empty"],
 "food_waste_n2": ["food waste", "food scraps compost kitchen", "rotten fruit", "leftover food plate"],
 "trash_n2": ["crisp packet", "plastic food wrapper", "cigarette packet litter", "wrapper"],
 "unknown_n": ["ceramic mug", "old shoe", "wooden comb"],
}
def get(url, tries=4):
    for k in range(tries):
        try:
            return urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": "image-dataset-script/1.0"}), timeout=40).read()
        except Exception as e:
            err = e; time.sleep(5 * (k + 1))
    print("  failed", err); return None
strip = lambda h: re.sub(r"<[^>]+>|\s+", " ", h or "").strip()

rows, seen = [], set()
if (OUT / "candidates.csv").exists():  # resume: finished groups are skipped
    rows = list(csv.reader(open(OUT / "candidates.csv", encoding="utf-8")))[1:]
done, pages_seen = {r[0].rsplit("_", 1)[0] for r in rows}, {r[2] for r in rows}
for group, queries in Q.items():
    if group in done: continue
    n = 0
    for q in queries:
        raw = get("https://commons.wikimedia.org/w/api.php?" + urllib.parse.urlencode({
            "action": "query", "format": "json", "generator": "search", "gsrnamespace": 6, "gsrlimit": 25,
            "gsrsearch": q + " filemime:image/jpeg", "prop": "imageinfo", "iiprop": "url|extmetadata|size", "iiurlwidth": 960}))
        pages = sorted(json.loads(raw).get("query", {}).get("pages", {}).values(), key=lambda p: p["index"]) if raw else []
        kept = 0
        for pg in pages:
            i = pg["imageinfo"][0]; m = {k: strip(str(v["value"])) for k, v in i["extmetadata"].items()}
            if kept >= 24 // len(queries) + 1: break
            if pg["pageid"] in seen or i["descriptionurl"] in pages_seen or min(i["width"], i["height"]) < 500 or "flickr" in json.dumps(i["extmetadata"]).lower(): continue
            seen.add(pg["pageid"]); data = get(i["thumburl"]); time.sleep(0.6)
            if not data: continue
            n += 1; kept += 1; name = f"{group}_{n:02d}.jpg"
            Image.open(io.BytesIO(data)).convert("RGB").save(OUT / name, quality=92)
            rows.append([name, pg["title"], i["descriptionurl"], m.get("LicenseShortName", ""), m.get("Artist", ""), m.get("ImageDescription", "")[:300]])
    print(group, n, flush=True)
    with open(OUT / "candidates.csv", "w", newline="", encoding="utf-8") as f:
        w = csv.writer(f); w.writerow(["file", "title", "page", "licence", "author", "description"]); w.writerows(rows)
