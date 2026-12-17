"""Add the photos from collect_others.py to the second dataset and package it for Colab.

    python add_others.py

The 13 types keep the same photos and split, so the new model can be compared fairly with the old one.
Other objects go 80/10/10 into train/val/test. Kinds marked new_type go only into the "new" split.
Writes data/kaggle/split_v3.csv and sortsure-dataset-v3.zip. Photos listed in exclude_others.txt are left out.
"""
import collections, csv, pathlib, random, zipfile

ROOT = pathlib.Path(__file__).resolve().parent.parent
KAGGLE, OTHER = ROOT / "data" / "kaggle", ROOT / "data" / "other"
rows = list(csv.DictReader(open(KAGGLE / "split.csv", encoding="utf-8")))
assert not any(r["class"] == "other" for r in rows)
out = {l.split("#")[0].strip() for l in open(ROOT / "ml" / "exclude_others.txt", encoding="utf-8")} - {""}
others = [r for r in csv.DictReader(open(OTHER / "manifest.csv", encoding="utf-8")) if r["file"] not in out]
random.Random(7).shuffle(others)
n = collections.Counter()
for r in others:
    n[r["type"]] += 1
    split = "new" if r["new_type"] == "1" else {0: "val", 5: "test"}.get(n[r["type"]] % 10, "train")
    rows.append({"class": "other", "file": "other/" + r["file"], "source": r["source"], "split": split})
new = {r["type"] for r in others if r["new_type"] == "1"}
assert not new & {r["type"] for r in others if r["new_type"] == "0"}, "a never-seen kind is also in training"
print(collections.Counter(("other" if r["class"] == "other" else "13 types", r["split"]) for r in rows))
with open(KAGGLE / "split_v3.csv", "w", newline="", encoding="utf-8") as f:
    w = csv.DictWriter(f, ["class", "file", "source", "split"])
    w.writeheader()
    w.writerows(rows)
dst = KAGGLE / "sortsure-dataset-v3.zip"
with zipfile.ZipFile(dst, "w", zipfile.ZIP_STORED) as z:
    z.write(KAGGLE / "split_v3.csv", "split.csv")
    z.write(KAGGLE / "efficientnet_b0.pth", "efficientnet_b0.pth")
    for r in rows:
        z.write(ROOT / "data" / ("" if r["class"] == "other" else "dataset") / r["file"], "photos/" + r["file"])
print(dst, round(dst.stat().st_size / 1e6), "MB")
