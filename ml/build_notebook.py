"""Turn train.py into the Kaggle and Google Colab notebooks:  python build_notebook.py"""
import json, pathlib
import colab_cells as colab

HERE = pathlib.Path(__file__).resolve().parent
DATA = HERE.parent / "data"


def read_cells():
    out = []
    for part in ("\n" + (HERE / "train.py").read_text(encoding="utf-8")).split("\n# %%")[1:]:
        head, _, body = part.partition("\n")
        md = "[markdown]" in head
        lines = body.strip("\n").split("\n")
        if md:
            lines = [l[2:] if l.startswith("# ") else l.lstrip("#") for l in lines]
        out.append((md, "\n".join(lines)))
    return out


def save(path, parts, extra):
    cells = []
    for md, text in parts:
        c = {"cell_type": "markdown" if md else "code", "id": f"c{len(cells)}", "metadata": {},
             "source": text.splitlines(keepends=True)}
        if not md:
            compile(text, f"cell {len(cells)}", "exec")
            c |= {"execution_count": None, "outputs": []}
        cells.append(c)
    path.parent.mkdir(parents=True, exist_ok=True)
    meta = {"kernelspec": {"display_name": "Python 3", "language": "python", "name": "python3"},
            "language_info": {"name": "python"}} | extra
    path.write_text(json.dumps({"cells": cells, "metadata": meta, "nbformat": 4, "nbformat_minor": 5}, indent=1), encoding="utf-8")
    print(path, len(cells), "cells")


parts = read_cells()
save(DATA / "kaggle" / "sortsure-train.ipynb", parts, {})

body = parts[1:]
for old, new in colab.REPLACE:
    assert sum(old in t for _, t in body) == 1, old
    body = [(m, t.replace(old, new)) for m, t in body]
save(DATA / "colab" / "sortsure-train-colab.ipynb",
     [(True, colab.INTRO), (True, colab.SETUP_MD), (False, colab.SETUP), *body, (False, colab.FINISH)],
     {"accelerator": "GPU", "colab": {"gpuType": "T4", "provenance": []}})
