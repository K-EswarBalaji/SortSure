"""Step 16, photo part.
    python final_test.py prepare   copies the chosen photos to final_test/images, writes labels.csv, checks for copies of training photos
    python final_test.py run       runs the website's AI on them once -> probs.json (then: npx tsx scripts/final-test.ts in web/)
Labels are fixed in `prepare`, before `run`. Run refuses to overwrite earlier results."""
import csv, hashlib, json, pathlib, shutil, sys
import numpy as np
from PIL import Image, ImageOps

ROOT = pathlib.Path(__file__).resolve().parent.parent
FT = ROOT / "data" / "final_test"
COLS = ["file", "source", "type", "has_battery", "charge", "active", "cable", "parts", "final_check", "original"]

# True answers implied by the kind of object (charge, active, cable, parts, final_check). Written from what the
# object is, NOT answered by a person holding it. A loose battery or remote honestly gets "no" to the final check.
ANS = {
 ("battery", "yes"): "not_sure no n/a no no", ("remote_control", "yes"): "yes no n/a yes no",
 ("computer_mouse", "yes"): "yes no yes yes no", ("computer_mouse", "no"): "no no no no no",
 ("headphones", "yes"): "yes yes yes yes yes", ("headphones", "no"): "no no no no no",
 ("toothbrush", "yes"): "yes yes n/a yes yes", ("toy", "yes"): "yes yes n/a yes yes", ("unknown", "yes"): "yes yes n/a yes yes",
}

def photo(f): return ImageOps.exif_transpose(Image.open(f)).convert("RGB")
def dhash(f):
    a = np.asarray(photo(f).convert("L").resize((17, 16)), int)
    return (a[:, :-1] > a[:, 1:]).ravel()

def prepare():
    picks = list(csv.reader(open(FT / "picks.csv", encoding="utf-8")))[1:]  # group, source, names, answers override
    out = FT / "images"; shutil.rmtree(out, ignore_errors=True); out.mkdir()
    rows, seen = [], set()
    for typ, bat, source, names, override in picks:
        ans = (override or ANS.get((typ, bat), "no no n/a no no")).split()
        for name in names.split("|"):
            src = FT / ("photos" if "." in name else "web_candidates") / (name if "." in name else name + ".jpg")
            h = hashlib.md5(src.read_bytes()).hexdigest(); assert h not in seen, name; seen.add(h)
            n = sum(r["type"] == typ and r["has_battery"] == bat for r in rows) + 1
            file = f"{typ}_{bat[0]}{n:02d}.png"; photo(src).save(out / file)
            rows.append(dict(zip(COLS, [file, source, typ, bat, *ans, name])))
    with open(FT / "labels.csv", "w", newline="", encoding="utf-8") as f:
        w = csv.DictWriter(f, COLS); w.writeheader(); w.writerows(rows)
    old = [p for d in (ROOT / "data" / "dataset", ROOT / "data" / "phone_check") for p in d.rglob("*") if p.suffix.lower() in (".jpg", ".jpeg", ".png")]
    H = np.array([dhash(p) for p in old]); new = [dhash(out / r["file"]) for r in rows]
    for r, h in zip(rows, new):
        d = (H != h).sum(1); k = int(d.argmin())
        if d[k] < 45: print("CHECK possible copy:", r["file"], r["original"], "~", old[k], int(d[k]))
    print(len(rows), "photos;", len(old), "earlier photos compared")

def run():
    import onnxruntime as ort, torchvision.transforms as T
    dst = FT / "probs.json"
    if dst.exists(): sys.exit("probs.json exists: the final test was already run")
    m = json.load(open(ROOT / "web/public/model/model.json"))
    tf = T.Compose([T.Resize(m["size"]), T.CenterCrop(m["size"]), T.ToTensor(), T.Normalize(m["mean"], m["std"])])
    s = ort.InferenceSession(str(ROOT / "web/public/model/model.onnx"), providers=["CPUExecutionProvider"])
    rows = list(csv.DictReader(open(FT / "labels.csv", encoding="utf-8")))
    p = {r["file"]: s.run(None, {"photo": tf(photo(FT / "images" / r["file"]))[None].numpy()})[0][0].tolist() for r in rows}
    json.dump({"classes": m["classes"], "p": p}, open(dst, "w"))
    C, known = m["classes"], [r for r in rows if r["type"] != "unknown"]
    for name, set_ in [("all", known), *((x, [r for r in known if r["source"] == x]) for x in ("phone", "web"))]:
        y, g = [r["type"] for r in set_], [C[int(np.argmax(p[r["file"]]))] for r in set_]
        f1 = {c: 2 * sum(a == b == c for a, b in zip(y, g)) / (y.count(c) + g.count(c)) for c in C if c in y}
        print(f"{name}: {sum(a == b for a, b in zip(y, g))}/{len(y)} correct, macro F1 {np.mean(list(f1.values())):.3f}", {c: round(v, 2) for c, v in f1.items()})
        if name == "all": print([f"{r['file']}({r['original']})->{b} {max(p[r['file']]):.2f}" for r, b in zip(set_, g) if r["type"] != b])

{"prepare": prepare, "run": run}[sys.argv[1]]()
