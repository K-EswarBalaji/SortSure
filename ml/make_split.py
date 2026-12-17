"""Split data/dataset into train/val/test and package it for Kaggle.

    python make_split.py

Photos that look like the same object (similar pretrained features) stay in the same split, so
the scores are not inflated by near-copies. Photos from the first model keep their split, so both models
can be compared on the same test photos. Writes data/kaggle/sortsure-dataset-v2.zip.
"""
import collections, csv, pathlib, random, zipfile
import numpy as np
import torch
from PIL import Image
from torchvision.models import EfficientNet_B0_Weights, efficientnet_b0

ROOT = pathlib.Path(__file__).resolve().parent.parent
DATA, OUT = ROOT / "data" / "dataset", ROOT / "data" / "kaggle"
SIMILAR = 0.80
FIRST = ROOT / "data" / "results_v1" / "split_v1.csv"
SHARE = {"val": 0.15, "test": 0.15}


def main():
    rows = list(csv.DictReader(open(DATA / "manifest.csv", encoding="utf-8")))
    weights = EfficientNet_B0_Weights.IMAGENET1K_V1
    net = efficientnet_b0(weights=weights)
    OUT.mkdir(parents=True, exist_ok=True)
    torch.save(net.state_dict(), OUT / "efficientnet_b0.pth")
    net.classifier = torch.nn.Identity()
    net.eval()
    tf, feats = weights.transforms(), []
    with torch.inference_mode():
        for i in range(0, len(rows), 64):
            x = torch.stack([tf(Image.open(DATA / r["file"]).convert("RGB")) for r in rows[i:i+64]])
            feats.append(torch.nn.functional.normalize(net(x), dim=1))
            if i % 1280 == 0:
                print("features", i, flush=True)
    feats = torch.cat(feats)

    old = {r["file"]: r["split"] for r in csv.DictReader(open(FIRST, encoding="utf-8"))}
    dropped = 0
    classes = sorted({r["class"] for r in rows})
    for cls in classes:
        idx = [i for i, r in enumerate(rows) if r["class"] == cls]
        sim = (feats[idx] @ feats[idx].T).numpy() >= SIMILAR
        group, n = [-1] * len(idx), 0
        for a in range(len(idx)):  # connected components
            if group[a] < 0:
                stack = [a]
                group[a] = n
                while stack:
                    for b in np.flatnonzero(sim[stack.pop()]):
                        if group[b] < 0:
                            group[b] = n
                            stack.append(int(b))
                n += 1
        members = collections.defaultdict(list)
        for i, g in zip(idx, group):
            members[g].append(i)
        groups = []
        for g in members.values():
            fixed = {old[rows[i]["file"]] for i in g if rows[i]["file"] in old}
            for i in g:
                if rows[i]["file"] in old:
                    rows[i]["split"] = old[rows[i]["file"]]
                elif len(fixed) == 1:
                    rows[i]["split"] = next(iter(fixed))
                elif fixed:  # resembles photos in two splits
                    rows[i]["split"] = "drop"
                    dropped += 1
            if not fixed:
                groups.append(g)
        new = sum(map(len, groups))
        biggest = max(map(len, members.values()))
        random.Random(7).shuffle(groups)
        # very large groups go to train so they cannot dominate a small val/test set
        left = {s: round(new * p) for s, p in SHARE.items()}
        big = max(5, new // 50)
        for g in groups:
            s = next((s for s in ("test", "val") if len(g) <= big and len(g) <= left[s]), "train")
            if s != "train":
                left[s] -= len(g)
            for i in g:
                rows[i]["split"] = s
        c = collections.Counter(rows[i]["split"] for i in idx)
        print(f"{cls:15} {dict(c)}  groups {n}, biggest {biggest}")
        assert all(c[s] > 0 for s in ("train", "val", "test"))

    rows = [r for r in rows if r["split"] != "drop"]
    print("dropped for resembling two splits:", dropped)
    with open(OUT / "split.csv", "w", newline="", encoding="utf-8") as f:
        w = csv.DictWriter(f, ["class", "file", "source", "split"])
        w.writeheader()
        w.writerows(rows)
    dst = OUT / "sortsure-dataset-v2.zip"
    with zipfile.ZipFile(dst, "w", zipfile.ZIP_STORED) as z:
        z.write(OUT / "split.csv", "split.csv")
        z.write(OUT / "efficientnet_b0.pth", "efficientnet_b0.pth")
        for r in rows:
            z.write(DATA / r["file"], "photos/" + r["file"])
    print(dst, round(dst.stat().st_size / 1e6), "MB")


main()
