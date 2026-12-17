"""Write calibrated photo-AI probabilities for validation and test photos to data/results_blend/probs.json,
so the Spark Check engine (web/) can be tuned and checked without re-running the model."""
import json, pathlib
import numpy as np

R = pathlib.Path(__file__).resolve().parent.parent / "data" / "results_blend"
m = json.load(open(R / "model.json"))
d = np.load(R / "logits.npz")
out = {"classes": m["classes"]}
for split in ("val", "test"):
    z = d[split] / m["temperature"]
    p = np.exp(z - z.max(1, keepdims=True))
    p /= p.sum(1, keepdims=True)
    out[split] = {"p": np.round(p, 6).tolist(), "y": d[split + "_y"].tolist()}
json.dump(out, open(R / "probs.json", "w"))
print(R / "probs.json", {s: len(out[s]["y"]) for s in ("val", "test")})
