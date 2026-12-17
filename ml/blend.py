"""Make the chosen photo AI: the plain average of the weights of the second and third model.

    python blend.py        writes data/results_blend (model.pt, model.json, logits.npz)

Both models started from the same ImageNet weights, so their average is a working model of the same size.
It keeps most of the third model's doubt about unknown objects without its loss on real-life photos.
"""
import csv, json, pathlib
import numpy as np
import torch
from PIL import Image
from torch import nn
from torchvision import transforms as T
from torchvision.models import efficientnet_b0

D = pathlib.Path(__file__).resolve().parent.parent / "data"
OUT = D / "results_blend"
OUT.mkdir(exist_ok=True)
meta = json.load(open(D / "results_v3" / "model.json"))
assert meta["classes"] == json.load(open(D / "results_v2" / "model.json"))["classes"]
a, b = (torch.load(D / v / "model.pt", map_location="cpu", weights_only=True) for v in ("results_v2", "results_v3"))
net = efficientnet_b0(weights=None)
net.classifier[1] = nn.Linear(net.classifier[1].in_features, len(meta["classes"]))
net.load_state_dict({k: (a[k] + b[k]) / 2 if a[k].is_floating_point() else a[k] for k in a})
net.eval()
torch.save(net.state_dict(), OUT / "model.pt")

tf = T.Compose([T.Resize(224), T.CenterCrop(224), T.ToTensor(), T.Normalize(meta["mean"], meta["std"])])
rows = list(csv.DictReader(open(D / "kaggle" / "split.csv", encoding="utf-8")))
out = {}
for split in ("val", "test"):
    part = [r for r in rows if r["split"] == split]
    with torch.no_grad():
        out[split] = torch.cat([net(torch.stack([tf(Image.open(D / "dataset" / r["file"]).convert("RGB")) for r in part[i:i + 64]]))
                                for i in range(0, len(part), 64)]).numpy()
    out[split + "_y"] = np.array([meta["classes"].index(r["class"]) for r in part])
np.savez_compressed(OUT / "logits.npz", **out)

# same calibration as train.py: the temperature with the lowest loss on validation photos
grid = np.round(np.exp(np.linspace(np.log(0.25), np.log(8), 200)), 4).tolist() + [1.0]
z, y = torch.tensor(out["val"]), torch.tensor(out["val_y"])
meta["temperature"] = min(grid, key=lambda t: nn.functional.cross_entropy(z / t, y).item())
json.dump(meta, open(OUT / "model.json", "w"), indent=1)
accuracy = float((out["test"].argmax(1) == out["test_y"]).mean())
print(f"temperature {meta['temperature']}, test accuracy {accuracy:.4f}")
assert accuracy > 0.886  # the rule fixed before training
