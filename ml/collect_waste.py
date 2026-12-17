"""Collect waste photos with real-life backgrounds, so a background no longer gives away the type.

    python collect_waste.py <label_dir>

TACO gives outdoor litter (labels in data/raw/taco/annotations.json). COCO and Open Images, which also
supply most Spark Check photos, give indoor scenes (label_dir as in collect_objects.py).
Output: data/waste/<class>/*.jpg and manifest.csv. "bottle" has no material label: its photos are sorted
by eye in ml/bottle_labels.csv. Safe to re-run; exits with an error if any photo failed.
"""
import collections, csv, io, json, pathlib, random, sys, urllib.request, zipfile
from concurrent.futures import ThreadPoolExecutor
from PIL import Image, ImageOps

LABELS = pathlib.Path(sys.argv[1])
DATA = pathlib.Path(__file__).resolve().parent.parent / "data"
OUT = DATA / "waste"
MARGIN, SAVE_MAX = 0.15, 512
COCO_URL = "https://s3.amazonaws.com/images.cocodataset.org/train2017/"
OI_URL = "https://open-images-dataset.s3.amazonaws.com/"
COCO_OK = {4, 5, 7, 8}  # no NonCommercial or NoDerivatives licences
TACO = {"plastic": "Clear plastic bottle,Other plastic bottle,Disposable plastic cup,Disposable food container,Other plastic container,Spread tub,Tupperware,Single-use carrier bag,Polypropylene bag",
        "glass": "Glass bottle,Glass jar,Glass cup", "metal": "Drink can,Food Can,Scrap metal,Metal lid,Aluminium foil",
        "cardboard": "Corrugated carton,Other carton,Meal carton,Egg carton,Pizza box,Toilet tube",
        "paper": "Normal paper,Magazine paper,Paper bag,Wrapping paper", "trash": "Crisp packet,Other plastic wrapper,Tissues,Styrofoam piece"}
COCO = {"wine glass": "glass", "bottle": "bottle", "banana": "food_waste", "apple": "food_waste", "orange": "food_waste", "carrot": "food_waste"}
OI = {"/m/02jnhm": "metal", "/m/09tvcd": "glass", "/m/025dyy": "cardboard", "/m/05gqfk": "plastic", "/m/0frqm": "paper", "/m/0bt_c3": "paper", "/m/04dr76w": "bottle"}
CAP = {"taco": 180, "coco": 100, "oi": 150}
CAP_BOTTLE = 220


def taco():
    d = json.load(open(DATA / "raw" / "taco" / "annotations.json"))
    cls_of = {n: c for c, names in TACO.items() for n in names.split(",")}
    names, imgs = {c["id"]: c["name"] for c in d["categories"]}, {i["id"]: i for i in d["images"]}
    # one object per photo, so one scene never lands in two groups; scarce types choose first
    rank = {c: i for i, c in enumerate(("glass", "paper", "cardboard", "metal", "trash", "plastic"))}
    best = {}
    for a in d["annotations"]:
        cls = cls_of.get(names[a["category_id"]])
        side = max(a["bbox"][2:])
        if cls and side >= 120:
            key = (rank[cls], -side)
            if a["image_id"] not in best or key < best[a["image_id"]][0]:
                best[a["image_id"]] = (key, cls, a)
    for iid, (_, cls, a) in best.items():
        im = imgs[iid]
        x, y, w, h = a["bbox"]
        big = max(w, h) * 640 / max(im["width"], im["height"]) >= 110  # the small copy is enough
        yield dict(cls=cls, src="taco", id=f"taco_{iid}", url=im["flickr_640_url"] if big and im["flickr_640_url"] else im["flickr_url"],
                   box=(x/im["width"], y/im["height"], (x+w)/im["width"], (y+h)/im["height"]), shape=(im["width"], im["height"]),
                   licence=im["license"] or "not listed per photo; dataset is CC BY 4.0")


def coco():
    with zipfile.ZipFile(LABELS / "annotations_trainval2017.zip") as z:
        d = json.load(z.open("annotations/instances_train2017.json"))
    names, imgs = {c["id"]: c["name"] for c in d["categories"]}, {i["id"]: i for i in d["images"]}
    lic, best = {l["id"]: l["name"] for l in d["licenses"]}, {}
    for a in d["annotations"]:
        im = imgs[a["image_id"]]
        cls = COCO.get(names[a["category_id"]])
        if cls and not a["iscrowd"] and im["license"] in COCO_OK and max(a["bbox"][2:]) >= 110:
            if a["image_id"] not in best or a["area"] > best[a["image_id"]][1]["area"]:
                best[a["image_id"]] = (cls, a)
    for iid, (cls, a) in best.items():
        im = imgs[iid]
        x, y, w, h = a["bbox"]
        yield dict(cls=cls, src="coco", id=f"coco_{iid}", url=COCO_URL + im["file_name"], shape=None,
                   box=(x/im["width"], y/im["height"], (x+w)/im["width"], (y+h)/im["height"]), licence=lic[im["license"]])


def open_images():
    for f, split in (("bv.csv", "validation"), ("bt.csv", "test")):
        best = {}
        for r in csv.DictReader(open(LABELS / f, newline="")):
            cls = OI.get(r["LabelName"])
            if not cls or r["IsGroupOf"] == "1" or r["IsDepiction"] == "1":
                continue
            b = tuple(float(r[k]) for k in ("XMin", "YMin", "XMax", "YMax"))
            area = (b[2]-b[0]) * (b[3]-b[1])
            if area > 0.05 and (r["ImageID"] not in best or area > best[r["ImageID"]][0]):
                best[r["ImageID"]] = (area, b, cls)
        for iid, (_, b, cls) in best.items():
            yield dict(cls=cls, src="oi", id=f"oi_{iid}", url=f"{OI_URL}{split}/{iid}.jpg", box=b, shape=None,
                       licence="CC BY 2.0 (as listed by Open Images)")


def fetch(c):
    dst = OUT / c["cls"] / (c["id"] + ".jpg")
    if dst.exists():
        return c, "ok"
    for attempt in range(4):
        try:
            req = urllib.request.Request(c["url"], headers={"User-Agent": "dataset-fetch/1.0"})
            with urllib.request.urlopen(req, timeout=90) as r:
                im = Image.open(io.BytesIO(r.read()))
                im.load()
            break
        except Exception as e:
            err = f"{type(e).__name__}: {e}"
    else:
        return c, err
    if c["shape"]:
        want = c["shape"][0] / c["shape"][1]
        if abs(im.width / im.height - want) > 0.03:
            im = ImageOps.exif_transpose(im)
        if abs(im.width / im.height - want) > 0.03:
            return c, "shape differs from its label"
    im = im.convert("RGB")
    x0, y0, x1, y1 = c["box"]
    side = max((x1-x0)*im.width, (y1-y0)*im.height) * (1 + 2*MARGIN)  # square, as in collect_objects.py
    w, h = int(min(side, im.width)), int(min(side, im.height))
    left = int(min(max(0, (x0+x1)/2*im.width - w/2), im.width - w))
    top = int(min(max(0, (y0+y1)/2*im.height - h/2), im.height - h))
    im = im.crop((left, top, left + w, top + h))
    im.thumbnail((SAVE_MAX, SAVE_MAX))
    dst.parent.mkdir(parents=True, exist_ok=True)
    tmp = dst.with_suffix(".tmp")
    im.save(tmp, "JPEG", quality=90)
    tmp.replace(dst)
    return c, "ok"


def main():
    used = {p.stem for p in (DATA / "objects").rglob("*.jpg")}  # never reuse a Spark Check scene
    by = collections.defaultdict(list)
    for c in (*taco(), *coco(), *open_images()):
        if c["id"] not in used:
            by[c["cls"], c["src"]].append(c)
    todo = []
    for (cls, src), items in sorted(by.items()):
        items.sort(key=lambda c: c["id"])
        random.Random(7).shuffle(items)
        cap = CAP_BOTTLE if cls == "bottle" else CAP[src]
        print(f"{cls:11} {src:5} {len(items):4} found, taking {min(cap, len(items))}", flush=True)
        todo += items[:cap]
    ok, bad = [], []
    with ThreadPoolExecutor(8) as ex:
        for n, (c, res) in enumerate(ex.map(fetch, todo), 1):
            (ok if res == "ok" else bad).append((c, res))
            if n % 200 == 0:
                print(n, "of", len(todo), flush=True)
    with open(OUT / "manifest.csv", "w", newline="", encoding="utf-8") as f:
        w = csv.writer(f)
        w.writerow(["class", "file", "source_url", "licence"])
        w.writerows([c["cls"], f"{c['cls']}/{c['id']}.jpg", c["url"], c["licence"]] for c, _ in ok)
    print("saved", dict(collections.Counter(c["cls"] for c, _ in ok)))
    for c, res in bad:
        print("FAILED", c["id"], c["url"], res[:80])
    sys.exit(1 if bad else 0)


if __name__ == "__main__":
    main()
