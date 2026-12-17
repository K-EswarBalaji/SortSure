"""Export the chosen photo AI (data/results_blend) for the browser and check it still gives the same answers.

    python export_onnx.py

Writes web/public/model/model.onnx and model.json. The graph takes a 1x3x224x224 normalized photo and
returns calibrated probabilities (temperature and softmax are built in). Weights are stored as float16
and turned back into float32 inside the graph, which halves the download while the maths stays float32.
"""
import json, pathlib, sys
import numpy as np
import onnx
import onnxruntime as ort
import torch
from onnx import helper, numpy_helper
from torch import nn
from torchvision.models import efficientnet_b0

ROOT = pathlib.Path(__file__).resolve().parent.parent
SRC, OUT = ROOT / "data" / "results_blend", ROOT / "web" / "public" / "model"
OUT.mkdir(parents=True, exist_ok=True)
meta = json.load(open(SRC / "model.json"))


class Calibrated(nn.Module):
    def __init__(self, net, temperature):
        super().__init__()
        self.net, self.t = net, temperature

    def forward(self, x):
        return torch.softmax(self.net(x) / self.t, dim=1)


net = efficientnet_b0(weights=None)
net.classifier[1] = nn.Linear(net.classifier[1].in_features, len(meta["classes"]))
net.load_state_dict(torch.load(SRC / "model.pt", map_location="cpu", weights_only=True))
model = Calibrated(net, meta["temperature"]).eval()

full = OUT / "model_fp32.onnx"
torch.onnx.export(model, torch.zeros(1, 3, 224, 224), full, input_names=["photo"], output_names=["probs"],
                  opset_version=17, dynamo=False,
                  dynamic_axes={"photo": {0: "batch"}, "probs": {0: "batch"}})

# float16 storage: replace each large float32 weight with a float16 copy plus a Cast node
g = onnx.load(full)
cast_nodes, kept = [], []
for init in g.graph.initializer:
    w = numpy_helper.to_array(init)
    if w.dtype == np.float32 and w.size >= 1024:
        half = numpy_helper.from_array(w.astype(np.float16), init.name + "_fp16")
        kept.append(half)
        cast_nodes.append(helper.make_node("Cast", [half.name], [init.name], to=onnx.TensorProto.FLOAT))
    else:
        kept.append(init)
del g.graph.initializer[:]
g.graph.initializer.extend(kept)
nodes = cast_nodes + list(g.graph.node)
del g.graph.node[:]
g.graph.node.extend(nodes)
onnx.checker.check_model(g)
small = OUT / "model.onnx"
onnx.save(g, small)
full.unlink()

# same answers? compare with PyTorch on every validation and test photo, prepared the same way
probs = json.load(open(SRC / "probs.json"))
from PIL import Image
from torchvision import transforms as T
import csv

tf = T.Compose([T.Resize(224), T.CenterCrop(224), T.ToTensor(), T.Normalize(meta["mean"], meta["std"])])
rows = [r for r in csv.DictReader(open(ROOT / "data" / "kaggle" / "split.csv", encoding="utf-8")) if r["split"] in ("val", "test")]
sess = ort.InferenceSession(str(small), providers=["CPUExecutionProvider"])
diff, agree, n = 0.0, 0, 0
with torch.no_grad():
    for i in range(0, len(rows), 64):
        x = torch.stack([tf(Image.open(ROOT / "data" / "dataset" / r["file"]).convert("RGB")) for r in rows[i:i+64]])
        a = model(x).numpy()
        b = sess.run(None, {"photo": x.numpy()})[0]
        diff = max(diff, float(np.abs(a - b).max()))
        agree += int((a.argmax(1) == b.argmax(1)).sum())
        n += len(x)
json.dump({"classes": meta["classes"], "size": meta["size"], "mean": meta["mean"], "std": meta["std"],
           "resize": meta["resize"], "input": "photo", "output": "probs (calibrated)", "source": "data/results_blend"},
          open(OUT / "model.json", "w"), indent=1)
print(f"{small}  {small.stat().st_size / 1e6:.1f} MB")
print(f"{n} photos: same top answer {agree}/{n}, largest probability difference {diff:.5f}")
# float16 weights shift scores slightly; a rare flip between two near-equal types is acceptable
sys.exit(0 if agree >= 0.995 * n and diff < 0.01 else 1)
