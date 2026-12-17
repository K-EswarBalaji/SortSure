"""Merge the downloaded sources into data/dataset/<class>/, dropping broken and duplicate photos.

    python build_dataset.py

Originals in data/raw, data/objects, data/etid and data/waste are never changed. Photos listed in
ml/exclude.txt (one class/file-stem per line) are left out. Writes data/dataset/manifest.csv.
"""
import collections, csv, io, pathlib, random, shutil, zipfile
import numpy as np
from PIL import Image, ImageOps

ROOT = pathlib.Path(__file__).resolve().parent.parent
DATA, OUT = ROOT / "data", ROOT / "data" / "dataset"
CAP, SIZE, MIN_LONG, MIN_SHORT, NEAR = 700, 384, 80, 24, 4  # thin objects such as toothbrushes are fine
IMG = (".jpg", ".jpeg", ".png")
SORTING = {"paper": "paper", "cardboard": "cardboard", "plastic": "plastic", "glass": "glass",
           "metal": "metal", "trash": "trash", "biological": "food_waste", "battery": "battery"}
SPARK = ("battery", "toothbrush", "toy", "headphones", "remote_control", "computer_mouse")
# XBAT+ class ids follow the alphabetical category list in its README
BOTTLES = {r["file"]: r["class"] for r in csv.DictReader(open(ROOT / "ml" / "bottle_labels.csv"))}  # sorted by eye
XBAT = {3: "toothbrush", 8: "toy", 13: "remote_control"}


def sources():
    """Yield (class, source, stem, function returning bytes)."""
    for zname, prefix, src in (("trashnet-resized.zip", "dataset-resized/", "trashnet"),
                               ("garbage-v2.zip", "original/", "garbagev2")):
        z = zipfile.ZipFile(DATA / "raw" / zname)
        for n in sorted(z.namelist()):
            parts = n.split("/")
            if n.startswith(prefix) and n.lower().endswith(IMG) and parts[1] in SORTING:
                yield SORTING[parts[1]], src, f"{src}_{parts[1]}_{pathlib.PurePosixPath(n).stem}", lambda z=z, n=n: z.read(n)
    for src in ("objects", "etid"):
        for cls in SPARK:
            for f in sorted((DATA / src / cls).glob("*.jpg")):
                yield cls, src, f.stem, f.read_bytes
    for part in ("train", "test"):
        z = zipfile.ZipFile(DATA / "raw" / "xbat" / f"res_XBAT+_v1.0_RGB_{part}.zip")
        names = set(z.namelist())
        for n in sorted(names):
            if not (n.lower().endswith(IMG) and "/images/" in n):
                continue
            t = n.replace("/images/", "/labels/").rsplit(".", 1)[0] + ".txt"
            ids = {int(l.split()[0]) for l in z.read(t).decode().splitlines() if l.strip()} if t in names else set()
            if len(ids) == 1 and (c := XBAT.get(next(iter(ids)))):
                yield c, "xbat", "xbat_" + pathlib.PurePosixPath(n).stem.split("_jpg")[0] + "_" + part, lambda z=z, n=n, t=t: xbat_crop(z, n, t)


def real_waste():
    """Waste with real-life backgrounds (collect_waste.py): photos named taco_* or, indoors, coco_*/oi_*."""
    for f in sorted((DATA / "waste").glob("*/*.jpg")):
        cls = BOTTLES.get(f.stem) if f.parent.name == "bottle" else f.parent.name
        if cls:
            yield cls, "taco" if f.stem.startswith("taco") else "home", f.stem, f.read_bytes


def xbat_crop(z, n, t):
    """Crop to the labelled object: every XBAT+ photo shares one background, which is a shortcut."""
    im = Image.open(io.BytesIO(z.read(n))).convert("RGB")
    # YOLO boxes are "class cx cy w h"; polygons are "class x1 y1 x2 y2 ..."
    xs, ys = [], []
    for l in z.read(t).decode().splitlines():
        v = [float(x) for x in l.split()[1:]]
        if len(v) == 4:
            xs += [v[0]-v[2]/2, v[0]+v[2]/2]
            ys += [v[1]-v[3]/2, v[1]+v[3]/2]
        elif v:
            xs += v[0::2]
            ys += v[1::2]
    # square, like the crops in collect_objects.py
    side = max((max(xs)-min(xs))*im.width, (max(ys)-min(ys))*im.height) * 1.2
    w, h = int(min(side, im.width)), int(min(side, im.height))
    left = int(min(max(0, (min(xs)+max(xs))/2*im.width - w/2), im.width - w))
    top = int(min(max(0, (min(ys)+max(ys))/2*im.height - h/2), im.height - h))
    im = im.crop((left, top, left + w, top + h))
    b = io.BytesIO()
    im.save(b, "PNG")
    return b.getvalue()


def dhash(im):
    a = np.asarray(im.convert("L").resize((9, 8), Image.LANCZOS), dtype=np.int16)
    return np.packbits((a[:, 1:] > a[:, :-1]).ravel())


def main():
    ex = ROOT / "ml" / "exclude.txt"
    exclude = set(ex.read_text().split()) if ex.exists() else set()
    if OUT.exists():
        shutil.rmtree(OUT)  # generated folder only
    items = list(sources())
    random.Random(7).shuffle(items)
    items = list(real_waste()) + items  # first, so the cap drops plain-background photos instead
    # rarest first, so a duplicate shared by two classes is judged against everything already kept
    kept, hashes, owner, drop = collections.defaultdict(list), [], [], collections.Counter()
    conflicts = []
    for cls, src, stem, read in items:
        if f"{cls}/{stem}" in exclude:
            drop[cls, "excluded by hand"] += 1
            continue
        if len(kept[cls]) >= CAP:
            drop[cls, "over cap"] += 1
            continue
        try:
            im = ImageOps.exif_transpose(Image.open(io.BytesIO(read()))).convert("RGB")
        except Exception:
            drop[cls, "broken"] += 1
            continue
        if max(im.size) < MIN_LONG or min(im.size) < MIN_SHORT:
            drop[cls, "too small"] += 1
            continue
        if np.asarray(im.convert("L").resize((64, 64))).std() < 8:
            drop[cls, "nearly blank"] += 1
            continue
        h = dhash(im)
        if hashes:
            d = np.bitwise_count(np.asarray(hashes) ^ h).sum(1)
            j = int(d.argmin())
            if d[j] <= NEAR:
                same = owner[j][0] == cls
                drop[cls, "duplicate" if same else "looks like another class"] += 1
                if not same:
                    conflicts.append((stem, cls, *owner[j], int(d[j])))
                continue
        hashes.append(h)
        owner.append((cls, stem))
        im.thumbnail((SIZE, SIZE))
        dst = OUT / cls / f"{stem}.jpg"
        dst.parent.mkdir(parents=True, exist_ok=True)
        im.save(dst, "JPEG", quality=90)
        kept[cls].append((stem, src))
    with open(OUT / "manifest.csv", "w", newline="", encoding="utf-8") as f:
        w = csv.writer(f)
        w.writerow(["class", "file", "source"])
        for cls in sorted(kept):
            for stem, src in sorted(kept[cls]):
                w.writerow([cls, f"{cls}/{stem}.jpg", src])
    for cls in sorted(kept):
        print(f"{cls:15} {len(kept[cls]):4}  {dict(collections.Counter(s for _, s in kept[cls]))}"
              f"  dropped {({k[1]: v for k, v in drop.items() if k[0] == cls})}")
    print("cross-class lookalikes:", len(conflicts), conflicts[:6])


main()
