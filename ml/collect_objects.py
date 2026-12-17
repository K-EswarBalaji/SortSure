"""Collect cropped photos for the Spark Check object families.

    python collect_objects.py <label_dir>

label_dir holds these label files (they are not kept in the project):
  COCO 2017          annotations_trainval2017.zip
  Open Images V5     bv.csv, bt.csv      validation/test boxes
Output: data/objects/<class>/*.jpg and data/objects/manifest.csv. Safe to re-run.
"""
import collections, csv, io, json, pathlib, random, sys, urllib.request, zipfile
from concurrent.futures import ThreadPoolExecutor
from PIL import Image

LABELS = pathlib.Path(sys.argv[1])
OUT = pathlib.Path(__file__).resolve().parent.parent / "data" / "objects"
CAP, MIN_SIDE, MARGIN, SAVE_MAX = 400, 80, 0.15, 512
COCO_URL = "https://s3.amazonaws.com/images.cocodataset.org/"
OI_URL = "https://open-images-dataset.s3.amazonaws.com/"
# COCO licence ids without NonCommercial/NoDerivatives limits: BY, BY-SA, no known restrictions, US Gov
COCO_OK = {4, 5, 7, 8}
# Toothbrush photos are scarce, so BY-NC-SA and BY-NC are also used there. The project owner confirmed
# SortSure is non-commercial; drop these before any commercial use. NoDerivatives is never used (we crop).
COCO_NC = {1, 2}
OI_BOX = {"/m/012xff": "toothbrush", "/m/0138tl": "toy", "/m/01b7fy": "headphones", "/m/0qjjc": "remote_control"}


def candidates():
    """Yield one dict per image and class; box is x0,y0,x1,y1 as fractions (None = whole image)."""
    with zipfile.ZipFile(LABELS / "annotations_trainval2017.zip") as z:
        for split in ("train2017", "val2017"):
            d = json.load(z.open(f"annotations/instances_{split}.json"))
            names = {c["id"]: c["name"] for c in d["categories"]}
            lic = {l["id"]: l["name"] for l in d["licenses"]}
            imgs = {i["id"]: i for i in d["images"]}
            best = {}
            for a in d["annotations"]:
                cls = {"toothbrush": "toothbrush", "remote": "remote_control", "mouse": "computer_mouse"}.get(names[a["category_id"]])
                if not cls or a["iscrowd"]:
                    continue
                k = (cls, a["image_id"])
                if k not in best or a["area"] > best[k]["area"]:
                    best[k] = a
            for (cls, iid), a in best.items():
                im = imgs[iid]
                x, y, w, h = a["bbox"]
                if im["license"] not in (COCO_OK | COCO_NC if cls == "toothbrush" else COCO_OK) or max(w, h) < MIN_SIDE:
                    continue
                yield dict(cls=cls, id=f"coco_{iid}", url=f"{COCO_URL}{split}/{im['file_name']}",
                           box=(x/im["width"], y/im["height"], (x+w)/im["width"], (y+h)/im["height"]),
                           licence=lic[im["license"]], page=im.get("flickr_url", ""), prio=0)
    for f, split in (("bv.csv", "validation"), ("bt.csv", "test")):
        best = {}
        for r in csv.DictReader(open(LABELS / f, newline="")):
            cls = OI_BOX.get(r["LabelName"])
            if not cls or r["IsGroupOf"] == "1" or r["IsDepiction"] == "1":
                continue
            b = tuple(float(r[k]) for k in ("XMin", "YMin", "XMax", "YMax"))
            area, k = (b[2]-b[0])*(b[3]-b[1]), (cls, r["ImageID"])
            if area > 0.05 and (k not in best or area > best[k][0]):
                best[k] = (area, b)
        for (cls, iid), (_, b) in best.items():
            yield dict(cls=cls, id=f"oi_{iid}", url=f"{OI_URL}{split}/{iid}.jpg", box=b,
                       licence="CC BY 2.0 (as listed by Open Images)", page="", prio=0)


def fetch(c):
    dst = OUT / c["cls"] / (c["id"] + ".jpg")
    if dst.exists():
        return c, "ok"
    for attempt in range(3):
        try:
            with urllib.request.urlopen(c["url"], timeout=60) as r:
                im = Image.open(io.BytesIO(r.read())).convert("RGB")
            break
        except Exception as e:
            err = f"{type(e).__name__}: {e}"
    else:
        return c, err
    if c["box"]:
        x0, y0, x1, y1 = c["box"]
        # Square crops: tight ones would let the model learn "narrow picture = toothbrush"
        side = max((x1-x0)*im.width, (y1-y0)*im.height) * (1 + 2*MARGIN)
        w, h = int(min(side, im.width)), int(min(side, im.height))
        left = int(min(max(0, (x0+x1)/2*im.width - w/2), im.width - w))
        top = int(min(max(0, (y0+y1)/2*im.height - h/2), im.height - h))
        im = im.crop((left, top, left + w, top + h))
        if max(im.size) < MIN_SIDE:
            return c, "too small"
    im.thumbnail((SAVE_MAX, SAVE_MAX))
    dst.parent.mkdir(parents=True, exist_ok=True)
    tmp = dst.with_suffix(".tmp")
    im.save(tmp, "JPEG", quality=90)
    tmp.replace(dst)
    return c, "ok"


def main():
    by = collections.defaultdict(dict)
    for c in candidates():
        by[c["cls"]].setdefault(c["id"], c)
    todo = []
    for cls in sorted(by):
        items = sorted(by[cls].values(), key=lambda c: c["id"])
        random.Random(7).shuffle(items)
        print(f"{cls}: {len(items)} candidates", flush=True)
        todo += items[:CAP]
    ok, bad = [], collections.Counter()
    with ThreadPoolExecutor(8) as ex:
        for c, res in ex.map(fetch, todo):
            if res == "ok":
                ok.append(c)
            else:
                bad[(c["cls"], res[:60])] += 1
    OUT.mkdir(parents=True, exist_ok=True)
    with open(OUT / "manifest.csv", "w", newline="", encoding="utf-8") as f:
        w = csv.writer(f)
        w.writerow(["class", "file", "source_url", "flickr_url", "licence"])
        for c in ok:
            w.writerow([c["cls"], f"{c['cls']}/{c['id']}.jpg", c["url"], c["page"], c["licence"]])
    print("saved", dict(collections.Counter(c["cls"] for c in ok)))
    print("failed", dict(bad))


main()
