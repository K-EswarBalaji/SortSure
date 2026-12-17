# %% [markdown]
# # SortSure: train the photo AI
#
# **Before running:**
# 1. **Add Input** (right panel): choose your uploaded **sortsure-dataset**.
# 2. **Session options > Accelerator: GPU T4 x2**. Internet is not needed.
# 3. Click **Run All**. When it ends, download **sortsure_results.zip** from **Output**.
#
# The notebook fine-tunes EfficientNet-B0 on 13 object types, makes its confidence scores honest,
# and tests it on photos it has never seen. It also sees photos of **other** objects (laptops, chairs, pets)
# and learns to be **unsure** about them, so the website can say "I don't recognise this item".

# %% [markdown]
# ## 1. Find the data and check the GPU

# %%
import csv, json, os, pathlib, random, time, zipfile
import matplotlib
import matplotlib.pyplot as plt
import numpy as np
import torch
from PIL import Image
from torch import nn
from torch.utils.data import DataLoader, Dataset
from torchvision import transforms as T
from torchvision.models import efficientnet_b0

SMOKE = os.environ.get("SORTSURE_SMOKE") == "1"  # tiny test run on a laptop
IN = pathlib.Path(os.environ.get("SORTSURE_INPUT", "/kaggle/input"))
WORK = pathlib.Path(os.environ.get("SORTSURE_WORK", "/kaggle/working"))
OUT = WORK / "results"
OUT.mkdir(parents=True, exist_ok=True)
random.seed(7); np.random.seed(7); torch.manual_seed(7)

found = sorted(IN.rglob("split.csv"))
if not found:  # Kaggle normally unzips uploads; do it here if it did not
    zips = sorted(IN.rglob("sortsure-dataset*.zip"))
    if not zips:
        raise SystemExit("Dataset not found. Click 'Add Input' on the right and choose sortsure-dataset.")
    zipfile.ZipFile(zips[0]).extractall("/tmp/sortsure")
    found = [pathlib.Path("/tmp/sortsure/split.csv")]
ROOT = found[0].parent
rows = list(csv.DictReader(open(ROOT / "split.csv", encoding="utf-8")))
missing = [r["file"] for r in rows if not (ROOT / "photos" / r["file"]).exists()]
if missing:
    raise SystemExit(f"{len(missing)} photos are missing, e.g. {missing[0]}. Upload the dataset again.")

device = "cuda" if torch.cuda.is_available() else "cpu"
if device == "cuda":
    try:
        (torch.ones(8, 8, device="cuda") @ torch.ones(8, 8, device="cuda")).sum().item()
    except RuntimeError as e:
        raise SystemExit(f"This GPU does not work with PyTorch. Choose 'GPU T4 x2' and run again.\n{e}")
elif not SMOKE:
    raise SystemExit("No GPU. Choose Session options > Accelerator > GPU T4 x2, then Run All again.")
CLASSES = sorted({r["class"] for r in rows} - {"other"})  # "other" is not a type: those photos only teach doubt
SPARK = {"battery", "computer_mouse", "headphones", "remote_control", "toothbrush", "toy"}
assert len(CLASSES) == 13 and SPARK <= set(CLASSES)
if SMOKE:
    count = {}
    small = []
    for r in rows:
        k = (r["class"], r["split"])
        count[k] = count.get(k, 0) + 1
        if count[k] <= 6:
            small.append(r)
    rows = small
by = {s: [r for r in rows if r["split"] == s and r["class"] != "other"] for s in ("train", "val", "test")}
# "new" holds whole kinds of objects (umbrellas, cameras...) that are never used for training
by |= {"other_" + s: [r for r in rows if r["split"] == s and r["class"] == "other"] for s in ("train", "val", "test", "new")}
print("device:", torch.cuda.get_device_name(0) if device == "cuda" else "cpu")
print({s: len(v) for s, v in by.items()}, "photos,", len(CLASSES), "types")

# %% [markdown]
# ## 2. Prepare the photos
# Training photos are randomly cropped, flipped, recolored and blurred to look more like phone photos.
# Validation and test photos only get resized and center-cropped, **exactly as the website will do**.

# %%
SIZE, BATCH = 224, 8 if SMOKE else 64
MEAN, STD = [0.485, 0.456, 0.406], [0.229, 0.224, 0.225]
train_tf = T.Compose([
    T.RandomResizedCrop(SIZE, scale=(0.5, 1.0), ratio=(0.75, 1.33)),
    T.RandomHorizontalFlip(), T.RandomVerticalFlip(0.2), T.RandomRotation(25),
    T.ColorJitter(0.35, 0.35, 0.3, 0.04), T.RandomGrayscale(0.05),
    T.RandomApply([T.GaussianBlur(5, (0.1, 2.0))], 0.2),
    T.ToTensor(), T.Normalize(MEAN, STD), T.RandomErasing(0.2, scale=(0.02, 0.15))])
eval_tf = T.Compose([T.Resize(SIZE), T.CenterCrop(SIZE), T.ToTensor(), T.Normalize(MEAN, STD)])


class Photos(Dataset):
    def __init__(self, rows, tf):
        self.rows, self.tf = rows, tf

    def __len__(self):
        return len(self.rows)

    def __getitem__(self, i):
        r = self.rows[i]
        with Image.open(ROOT / "photos" / r["file"]) as im:
            return self.tf(im.convert("RGB")), CLASSES.index(r["class"]) if r["class"] != "other" else -1


workers = 0 if os.name == "nt" else min(4, os.cpu_count() or 2)
load = {s: DataLoader(Photos(by[s] + (by["other_train"] if s == "train" else []), train_tf if s == "train" else eval_tf), BATCH,
                      shuffle=s == "train", num_workers=workers, pin_memory=device == "cuda") for s in by if s != "other_train"}

counts = np.bincount([CLASSES.index(r["class"]) for r in by["train"]], minlength=13)
weight = torch.tensor(counts.sum() / (13 * counts), dtype=torch.float32, device=device)
for c, n in zip(CLASSES, counts):
    print(f"{c:15} {n:4} training photos")
print(f"{'other':15} {len(by['other_train']):4} training photos, to learn doubt")

# %% [markdown]
# ## 3. Train
# First only the new last layer learns, then the whole network is fine-tuned gently.
# For a photo of another object, the goal is an equal score for all 13 types: "I don't know".
# The version with the best balance of right answers and honest doubt on validation photos is kept.

# %%
net = efficientnet_b0(weights=None)
net.load_state_dict(torch.load(ROOT / "efficientnet_b0.pth", map_location="cpu", weights_only=True))
net.classifier[1] = nn.Linear(net.classifier[1].in_features, 13)
net.to(device)
OTHER_WEIGHT = 0.5  # how much doubt matters next to right answers


def loss_fn(out, y):
    """Normal loss for the 13 types; for other objects, the distance from an equal score for every type."""
    known = y >= 0
    total = out.new_zeros(())
    if known.any():
        total = total + nn.functional.cross_entropy(out[known], y[known], weight=weight) * known.sum()
    if (~known).any():
        doubt = -nn.functional.log_softmax(out[~known], 1).mean(1) - np.log(13)
        total = total + OTHER_WEIGHT * doubt.sum()
    return total / len(y)


scaler = torch.amp.GradScaler(device, enabled=device == "cuda")


def f1_scores(true, pred):
    out = []
    for k in range(13):
        tp = np.sum((true == k) & (pred == k))
        out.append(2 * tp / max(1, np.sum(true == k) + np.sum(pred == k)))
    return np.array(out)


@torch.no_grad()
def get_logits(split):
    net.eval()
    ls, ys = [], []
    for x, y in load[split]:
        with torch.amp.autocast(device, enabled=device == "cuda"):
            ls.append(net(x.to(device)).float().cpu())
        ys.append(y)
    return torch.cat(ls), torch.cat(ys)


def train_stage(name, epochs, params, lr, freeze):
    global best
    opt = torch.optim.AdamW(params, lr=lr, weight_decay=0.01)
    sched = torch.optim.lr_scheduler.CosineAnnealingLR(opt, max(1, epochs * len(load["train"])))
    for e in range(epochs):
        t0, total, seen = time.time(), 0.0, 0
        net.train()
        if freeze:
            net.features.eval()  # keep the pretrained batch statistics
        for x, y in load["train"]:
            x, y = x.to(device), y.to(device)
            opt.zero_grad(set_to_none=True)
            with torch.amp.autocast(device, enabled=device == "cuda"):
                out = net(x)
            loss = loss_fn(out.float(), y)
            scaler.scale(loss).backward()
            scaler.step(opt)
            scaler.update()
            sched.step()
            total += loss.item() * len(y)
            seen += len(y)
        lo, ys = get_logits("val")
        f1_val = f1_scores(ys.numpy(), lo.argmax(1).numpy()).mean()
        doubt = (get_logits("other_val")[0].softmax(1).amax(1) < 0.6).float().mean().item()
        score = f1_val + doubt / 4  # right answers matter most; an early model that doubts everything must not win
        acc = (lo.argmax(1) == ys).float().mean().item()
        history.append((total / seen, f1_val))
        mark = ""
        if score > best:
            best, mark = score, "  <- best so far"
            torch.save(net.state_dict(), OUT / "model.pt")
        print(f"{name} {e+1:2}/{epochs}  loss {total/seen:.3f}  val accuracy {acc:.3f}  val macro F1 {f1_val:.3f}  unsure about other objects {doubt:.3f}  {time.time()-t0:.0f}s{mark}", flush=True)


best, history = -1.0, []  # best = F1 score + a quarter of the share of doubt
for q in net.features.parameters():
    q.requires_grad_(False)
train_stage("last layer ", 1 if SMOKE else 3, net.classifier.parameters(), 1e-3, True)
for q in net.parameters():
    q.requires_grad_(True)
train_stage("fine-tuning", 1 if SMOKE else 15, net.parameters(), 3e-4, False)
net.load_state_dict(torch.load(OUT / "model.pt", map_location=device, weights_only=True))

fig, ax = plt.subplots(1, 2, figsize=(10, 3.2))
ax[0].plot([h[0] for h in history]); ax[0].set(title="Training loss", xlabel="epoch")
ax[1].plot([h[1] for h in history]); ax[1].set(title="Validation macro F1", xlabel="epoch")
plt.tight_layout(); plt.savefig(OUT / "training.png", dpi=110); plt.show()

# %% [markdown]
# ## 4. Make the confidence scores honest (calibration)
# One number, the temperature, is chosen on validation photos so that "80% sure" is right about 80% of the time.

# %%
val_lo, val_y = get_logits("val")
# try many temperatures and keep the one with the lowest validation loss (1 = no change)
grid = np.round(np.exp(np.linspace(np.log(0.25), np.log(8), 200)), 4).tolist() + [1.0]
nll = [nn.functional.cross_entropy(val_lo / t, val_y).item() for t in grid]
temperature = grid[int(np.argmin(nll))]
print(f"temperature {temperature:.2f}, validation loss {nll[-1]:.3f} -> {min(nll):.3f}")


def ece(p, y, bins=10):
    """Average gap between confidence and accuracy (0 is perfect)."""
    conf, ok = p.max(1), p.argmax(1) == y
    b = np.minimum((conf * bins).astype(int), bins - 1)
    return float(sum(abs(ok[b == k].mean() - conf[b == k].mean()) * (b == k).mean() for k in range(bins) if (b == k).any()))


# %% [markdown]
# ## 5. Test on photos the model has never seen
# These are public photos. The real final test comes later, on your own phone photos.

# %%
lo, y = get_logits("test")
y = y.numpy()
p_raw, p = lo.softmax(1).numpy(), (lo / temperature).softmax(1).numpy()
pred = p.argmax(1)
f1 = f1_scores(y, pred)
cm = np.zeros((13, 13), int)
np.add.at(cm, (y, pred), 1)
recall, precision = cm.diagonal() / np.maximum(1, cm.sum(1)), cm.diagonal() / np.maximum(1, cm.sum(0))
spark = np.array([c in SPARK for c in CLASSES])
is_spark = spark[y]
missed = int((is_spark & ~spark[pred]).sum())
sources = np.array([r["source"] for r in by["test"]])

print(f"TEST  accuracy {np.mean(pred == y):.3f}   macro F1 {f1.mean():.3f}   (target 0.80)   {len(y)} photos")
print(f"Confidence gap: {ece(p_raw, y):.3f} before calibration, {ece(p, y):.3f} after   (temperature {temperature:.2f})")
print(f"Battery-check objects mistaken for ordinary waste: {missed} of {int(is_spark.sum())}\n")
print(f"{'type':15} {'photos':>6} {'recall':>7} {'precision':>9} {'F1':>6}   most confused with")
for k in np.argsort(f1):
    off = cm[k].copy(); off[k] = 0
    w = f"{CLASSES[off.argmax()]} ({off.max()})" if off.max() else "-"
    print(f"{CLASSES[k]:15} {cm[k].sum():6} {recall[k]:7.2f} {precision[k]:9.2f} {f1[k]:6.2f}   {w}")
print("\nAccuracy by source (a big gap can mean the model learned the background):")
for s in sorted(set(sources)):
    m = sources == s
    print(f"  {s:10} {np.mean(pred[m] == y[m]):.3f}   {m.sum()} photos")

fig, ax = plt.subplots(figsize=(8.5, 7.5))
ax.imshow(cm / np.maximum(1, cm.sum(1, keepdims=True)), cmap="Greens", vmin=0, vmax=1)
ax.set_xticks(range(13), CLASSES, rotation=60, ha="right"); ax.set_yticks(range(13), CLASSES)
ax.set(xlabel="Predicted", ylabel="Actual", title="Confusion matrix (test photos)")
for a in range(13):
    for b in range(13):
        if cm[a, b]:
            ax.text(b, a, cm[a, b], ha="center", va="center", fontsize=8,
                    color="white" if cm[a, b] > 0.6 * cm[a].sum() else "black")
plt.tight_layout(); plt.savefig(OUT / "confusion.png", dpi=110); plt.show()

# %% [markdown]
# ## 6. Does it know what it doesn't know?
# The website shows a bin **without any question** when it is at least 90% sure. For objects outside the 13 types, that should be rare.
# The most important line is **never-seen kinds**: whole kinds of objects that were kept out of training.

# %%
DRY = [CLASSES.index(c) for c in ("cardboard", "paper", "plastic", "glass", "metal", "trash")]
FOOD = CLASSES.index("food_waste")
no_question = lambda q: np.maximum(q[:, DRY].sum(1), q[:, FOOD]) >= 0.9
other = {}
for s, text in (("other_test", "kinds seen in training"), ("other_new", "never-seen kinds")):
    other[s] = get_logits(s)[0]
    q = (other[s] / temperature).softmax(1).numpy()
    print(f"{text:23} {len(q):4} photos: straight to a bin {no_question(q).mean():.1%}, warned of a battery at once {np.mean(q[:, CLASSES.index('battery')] >= 0.9):.1%}, below 60% sure {np.mean(q.max(1) < 0.6):.1%}")
    kinds = np.array([r["file"].split("/")[1] for r in by[s]])
    for k in sorted(set(kinds)) if s == "other_new" else []:
        print(f"    {k:24} {no_question(q)[kinds == k].sum():3} of {np.sum(kinds == k)} straight to a bin")
plain = ~spark[y]
print(f"\nOrdinary waste that still gets its bin with no question: {no_question(p)[plain].mean():.1%}")
print(f"Battery-check objects wrongly sent straight to a bin: {int(no_question(p)[is_spark].sum())} of {int(is_spark.sum())}")

# %% [markdown]
# ## 7. Look at the most confident mistakes

# %%
wrong = np.flatnonzero(pred != y)
wrong = wrong[np.argsort(-p[wrong].max(1))][:24]
fig, axes = plt.subplots(4, 6, figsize=(14, 10.5))
for ax in axes.ravel():
    ax.axis("off")
for ax, i in zip(axes.ravel(), wrong):
    ax.imshow(Image.open(ROOT / "photos" / by["test"][i]["file"]).convert("RGB"))
    ax.set_title(f"is {CLASSES[y[i]]}\nsaid {CLASSES[pred[i]]} {p[i].max():.0%}", fontsize=9)
plt.tight_layout(); plt.savefig(OUT / "mistakes.png", dpi=80); plt.show()

# %% [markdown]
# ## 8. Save everything
# Download **sortsure_results.zip** from the Output panel and put it in `C:\Projects\3-sortsure\data\kaggle`.

# %%
json.dump({"classes": CLASSES, "temperature": temperature, "size": SIZE, "mean": MEAN, "std": STD,
           "resize": "shorter side to size, then center crop"}, open(OUT / "model.json", "w"), indent=1)
json.dump({"smoke_test": SMOKE, "best_val_score": float(best), "test_accuracy": float(np.mean(pred == y)),
           "test_macro_f1": float(f1.mean()), "ece_before": ece(p_raw, y), "ece_after": ece(p, y),
           "spark_as_waste": missed, "spark_total": int(is_spark.sum()),
           "by_class": {c: {"photos": int(cm[k].sum()), "recall": float(recall[k]), "precision": float(precision[k]),
                            "f1": float(f1[k])} for k, c in enumerate(CLASSES)},
           "by_source": {s: float(np.mean(pred[sources == s] == y[sources == s])) for s in sorted(set(sources))},
           "confusion": cm.tolist(), "split_sizes": {s: len(v) for s, v in by.items()},
           "history": [[float(a), float(b)] for a, b in history]}, open(OUT / "metrics.json", "w"), indent=1)
np.savez_compressed(OUT / "logits.npz", val=val_lo.numpy(), val_y=val_y.numpy(), test=lo.numpy(), test_y=y,
                    **{s: v.numpy() for s, v in other.items()}, other_new_files=np.array([r["file"] for r in by["other_new"]]))
with zipfile.ZipFile(WORK / "sortsure_results.zip", "w", zipfile.ZIP_DEFLATED) as z:
    for f in sorted(OUT.iterdir()):
        z.write(f, f.name)
print("Done. Download sortsure_results.zip from the Output panel on the right.")
