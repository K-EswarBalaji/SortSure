"""Fetch only chosen classes from the 5.3 GB ETID-v2 zip using HTTP range requests.

    python fetch_etid.py list     show class counts and save the README
    python fetch_etid.py get      download the chosen classes to data/etid/<class>/
"""
import collections, io, pathlib, random, sys, threading, urllib.request, zipfile
from concurrent.futures import ThreadPoolExecutor
from PIL import Image, ImageOps

URL = "https://data.mendeley.com/public-files/datasets/bndsgcspbx/files/859daed8-c21c-453f-a1c9-a9f02e80ad72/file_downloaded"
OUT = pathlib.Path(__file__).resolve().parent.parent / "data" / "etid"
WANT = {"headphone": "headphones", "mouse": "computer_mouse", "remote": "remote_control", "battery": "battery"}
CAP, SAVE_MAX = 400, 512
IMG = (".jpg", ".jpeg", ".png")


class Remote(io.RawIOBase):
    def __init__(self):
        self.pos, self.url = 0, URL
        with self._open("bytes=0-0") as r:
            self.url = r.geturl()
            self.size = int(r.headers["Content-Range"].split("/")[1])

    def _open(self, rng):
        for attempt in range(4):
            try:
                r = urllib.request.urlopen(urllib.request.Request(
                    self.url, headers={"Range": rng, "User-Agent": "dataset-fetch/1.0"}), timeout=90)
                if r.status != 206:
                    r.close()
                    raise SystemExit(f"server ignored the range request (status {r.status})")
                return r
            except OSError as e:
                if attempt == 3:
                    raise
                self.url = URL  # a signed link may have expired

    def seekable(self): return True
    def readable(self): return True
    def tell(self): return self.pos

    def seek(self, off, whence=0):
        self.pos = off + (0 if whence == 0 else self.pos if whence == 1 else self.size)
        return self.pos

    def readinto(self, b):
        n = min(len(b), self.size - self.pos)
        if n <= 0:
            return 0
        with self._open(f"bytes={self.pos}-{self.pos+n-1}") as r:
            data = r.read()
        b[:len(data)] = data
        self.pos += len(data)
        return len(data)


def open_zip():
    return zipfile.ZipFile(io.BufferedReader(Remote(), buffer_size=512 * 1024))


def label(name):
    return pathlib.PurePosixPath(name).parent.name.lower()


def main():
    z = open_zip()
    imgs = [i for i in z.infolist() if i.filename.lower().endswith(IMG) and "__MACOSX" not in i.filename]
    if sys.argv[1] == "list":
        print(len(imgs), dict(collections.Counter(label(i.filename) for i in imgs)))
        for i in z.infolist():
            if "readme" in i.filename.lower():
                OUT.mkdir(parents=True, exist_ok=True)
                dst = OUT / pathlib.PurePosixPath(i.filename).name
                dst.write_bytes(z.read(i))
                print("saved", dst)
        return
    todo = []
    for src, cls in WANT.items():
        # skip huge originals: they cost far more to download than they add
        m = sorted((i for i in imgs if label(i.filename) == src and i.file_size < 3_000_000), key=lambda i: i.filename)
        random.Random(7).shuffle(m)
        todo += [(cls, k, i) for k, i in enumerate(m[:CAP])]
    local = threading.local()

    def get(t):
        cls, k, i = t
        dst = OUT / cls / f"etid_{i.CRC:08x}.jpg"
        if dst.exists():
            return cls, "ok"
        try:
            if not hasattr(local, "z"):
                local.z = open_zip()
            im = ImageOps.exif_transpose(Image.open(io.BytesIO(local.z.read(i)))).convert("RGB")
            im.thumbnail((SAVE_MAX, SAVE_MAX))
            dst.parent.mkdir(parents=True, exist_ok=True)
            tmp = dst.with_suffix(f".{k}.tmp")
            im.save(tmp, "JPEG", quality=90)
            tmp.replace(dst)
            return cls, "ok"
        except Exception as e:
            local.__dict__.pop("z", None)
            return cls, f"{type(e).__name__}: {e}"[:80]

    c = collections.Counter()
    with ThreadPoolExecutor(4) as ex:
        for r in ex.map(get, todo):
            c[r] += 1
    print(dict(c))
    if any(k[1] != "ok" for k in c):
        raise SystemExit("some photos failed; run again to fetch the rest")


if __name__ == "__main__":
    main()
