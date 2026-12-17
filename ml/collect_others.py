"""Collect photos of objects OUTSIDE the 13 types, so the photo AI can learn to say "I don't know this".

    python collect_others.py <label_dir>

label_dir as in collect_waste.py, plus Open Images' class-descriptions-boxable.csv saved as classes.csv.
Output: data/other/<type>/*.jpg and manifest.csv. NEW types are never used for training: they test what
happens with objects the AI has truly never seen. Safe to re-run; exits with an error if any photo failed.
"""
import collections, csv, io, json, random, sys, threading, zipfile
from concurrent.futures import ThreadPoolExecutor
from PIL import Image, ImageOps
import collect_waste as W
import fetch_etid as E

OUT = W.OUT = W.DATA / "other"
TRAIN = {
    "coco": "laptop,cell phone,keyboard,tv,clock,hair drier,microwave,oven,chair,couch,potted plant,person,dog,cat,handbag,backpack,tie,bicycle,bed,toilet",
    "oi": "Printer,Computer monitor,Telephone,Tablet computer,Footwear,Hat,Pillow,Picture frame,Glasses,Musical keyboard,Guitar,Curtain,Drawer,Tap",
    "etid": "mobile,laptop,keyboard,charger adaptor,cable,pcb,light bulb"}
NEW = {
    "coco": "umbrella,suitcase,scissors,refrigerator,skateboard,baseball glove",
    "oi": "Camera,Lamp,Watch,Drill (Tool)",
    "etid": "blood pressure monitor,flashdrive,smoke detector"}
CAP = {"coco": 70, "oi": 50, "etid": 70}
NEW_CAP = 40
# a photo that also shows one of the 13 types would teach the AI the wrong thing
OURS_COCO = set("mouse,remote,toothbrush,bottle,wine glass,cup,bowl,banana,apple,orange,carrot,sandwich,broccoli,hot dog,pizza,donut,cake,teddy bear,book,fork,spoon,knife,dining table".split(","))
OURS_OI = set("Computer mouse,Remote control,Toothbrush,Headphones,Toy,Teddy bear,Doll,Bottle,Beer,Wine glass,Tin can,Box,Plastic bag,Book,Paper towel,Food,Fruit,Vegetable,Drink,Balloon,Mug,Coffee cup,Bowl,Plate".split(","))
WANT = {src: [(t, False) for t in TRAIN[src].split(",")] + [(t, True) for t in NEW[src].split(",")] for src in TRAIN}
folder = lambda t: t.lower().split(" (")[0].replace(" ", "_")


def coco(used):
    with zipfile.ZipFile(W.LABELS / "annotations_trainval2017.zip") as z:
        d = json.load(z.open("annotations/instances_train2017.json"))
    names, imgs = {c["id"]: c["name"] for c in d["categories"]}, {i["id"]: i for i in d["images"]}
    lic = {l["id"]: l["name"] for l in d["licenses"]}
    skip = {a["image_id"] for a in d["annotations"] if names[a["category_id"]] in OURS_COCO}
    want, best = dict(WANT["coco"]), {}
    for a in d["annotations"]:
        im, t = imgs[a["image_id"]], names[a["category_id"]]
        if t in want and not a["iscrowd"] and im["license"] in W.COCO_OK and max(a["bbox"][2:]) >= 110 \
                and a["image_id"] not in skip and f"coco_{a['image_id']}" not in used:
            # the photo goes to its rarest type, so common ones (people) do not swallow the others
            key = (t == "person", -a["area"])
            if a["image_id"] not in best or key < best[a["image_id"]][0]:
                best[a["image_id"]] = (key, t, a)
    for iid, (_, t, a) in best.items():
        im, (x, y, w, h) = imgs[iid], a["bbox"]
        yield dict(cls=folder(t), src="coco", id=f"coco_{iid}", url=W.COCO_URL + im["file_name"], shape=None, new=want[t],
                   box=(x/im["width"], y/im["height"], (x+w)/im["width"], (y+h)/im["height"]), licence=lic[im["license"]])


def open_images(used):
    name = dict(csv.reader(open(W.LABELS / "classes.csv", encoding="utf-8")))
    want = dict(WANT["oi"])
    missing = (want.keys() | OURS_OI) - set(name.values())
    assert not missing, missing
    for f, split in (("bv.csv", "validation"), ("bt.csv", "test")):
        best, skip = {}, set()
        for r in csv.DictReader(open(W.LABELS / f, newline="")):
            t = name.get(r["LabelName"])
            if t in OURS_OI:
                skip.add(r["ImageID"])
            if t not in want or r["IsGroupOf"] == "1" or r["IsDepiction"] == "1":
                continue
            b = tuple(float(r[k]) for k in ("XMin", "YMin", "XMax", "YMax"))
            area = (b[2]-b[0]) * (b[3]-b[1])
            if area > 0.05 and (r["ImageID"] not in best or area > best[r["ImageID"]][0]):
                best[r["ImageID"]] = (area, b, t)
        for iid, (_, b, t) in best.items():
            if iid not in skip and f"oi_{iid}" not in used:
                yield dict(cls=folder(t), src="oi", id=f"oi_{iid}", url=f"{W.OI_URL}{split}/{iid}.jpg", box=b, shape=None, new=want[t],
                           licence="CC BY 2.0 (as listed by Open Images)")


def etid():
    want = dict(WANT["etid"])
    for i in E.open_zip().infolist():
        t = E.label(i.filename)
        if t in want and i.filename.lower().endswith(E.IMG) and "__MACOSX" not in i.filename and i.file_size < 3_000_000:
            yield dict(cls=folder(t), src="etid", id=f"etid_{i.CRC:08x}", url=E.URL, zip=i, new=want[t], licence="CC BY 4.0 (ETID-v2)")


local = threading.local()


def fetch(c):
    if "zip" not in c:
        return W.fetch(c)
    dst = OUT / c["cls"] / (c["id"] + ".jpg")
    if dst.exists():
        return c, "ok"
    try:
        if not hasattr(local, "z"):
            local.z = E.open_zip()
        im = ImageOps.exif_transpose(Image.open(io.BytesIO(local.z.read(c["zip"])))).convert("RGB")
        im.thumbnail((W.SAVE_MAX, W.SAVE_MAX))
        dst.parent.mkdir(parents=True, exist_ok=True)
        tmp = dst.with_suffix(".tmp")
        im.save(tmp, "JPEG", quality=90)
        tmp.replace(dst)
        return c, "ok"
    except Exception as e:
        local.__dict__.pop("z", None)
        return c, f"{type(e).__name__}: {e}"


def main():
    used = {p.stem for d in ("objects", "waste") for p in (W.DATA / d).rglob("*.jpg")}
    by = collections.defaultdict(list)
    for c in (*coco(used), *open_images(used), *etid()):
        by[c["src"], c["cls"], c["new"]].append(c)
    todo = []
    for (src, cls, new), items in sorted(by.items()):
        items.sort(key=lambda c: c["id"])
        random.Random(7).shuffle(items)
        cap = NEW_CAP if new else CAP[src]
        print(f"{src:5} {cls:22} {'NEW' if new else 'train':5} {len(items):5} found, taking {min(cap, len(items))}", flush=True)
        todo += items[:cap]
    ok, bad = [], []
    with ThreadPoolExecutor(8) as ex:
        for n, (c, res) in enumerate(ex.map(fetch, todo), 1):
            (ok if res == "ok" else bad).append((c, res))
            if n % 200 == 0:
                print(n, "of", len(todo), flush=True)
    with open(OUT / "manifest.csv", "w", newline="", encoding="utf-8") as f:
        w = csv.writer(f)
        w.writerow(["type", "file", "source", "new_type", "source_url", "licence"])
        w.writerows([c["cls"], f"{c['cls']}/{c['id']}.jpg", c["src"], int(c["new"]), c["url"], c["licence"]] for c, _ in ok)
    print("saved", len(ok))
    for c, res in bad:
        print("FAILED", c["id"], res[:80])
    sys.exit(1 if bad else 0)


main()
