"""The parts of the notebook that differ on Google Colab (used by build_notebook.py)."""
INTRO = """# SortSure: train the third photo AI (Google Colab)

**Before running:**
1. Upload **sortsure-dataset-v3.zip** to Google Drive (**My Drive**) and wait until the upload finishes.
2. Here, choose **Runtime > Change runtime type > T4 GPU > Save**.
3. Choose **Runtime > Run all**, and allow Google Drive access when asked.

Keep this tab open. At the end, **sortsure_results_v3.zip** downloads and a copy is saved in your Drive.

The notebook fine-tunes EfficientNet-B0 on 13 object types, makes its confidence scores honest,
and tests it on photos it has never seen. New this time: photos of **other** objects teach it to say \"I don't know\"."""

SETUP_MD = """## 0. Get the photos from Google Drive
Photos are copied to Colab's own disk first, because reading thousands of small files from Drive is very slow."""

SETUP = '''import os, pathlib, shutil, zipfile
import torch

if not torch.cuda.is_available() and os.environ.get("SORTSURE_SMOKE") != "1":
    raise RuntimeError("No GPU. Choose Runtime > Change runtime type > T4 GPU > Save, then Runtime > Run all.")

LOCAL, DRIVE = pathlib.Path("/content"), pathlib.Path("/content/drive/MyDrive")
DATA = LOCAL / "sortsure_v3"
if not (DATA / "split.csv").exists():
    zips = sorted(LOCAL.glob("sortsure-dataset-v3*.zip"))  # uploaded straight to Colab
    if not zips:
        from google.colab import drive
        drive.mount("/content/drive")
        zips = sorted(DRIVE.glob("sortsure-dataset-v3*.zip")) or sorted(DRIVE.rglob("sortsure-dataset-v3*.zip"))
    if not zips:
        raise RuntimeError("sortsure-dataset-v3.zip is not in your Google Drive. Upload it to My Drive, wait for it to finish, then Run all again.")
    print("Copying", zips[0])
    tmp_zip, tmp_dir = LOCAL / "photos.zip", LOCAL / "sortsure_tmp"
    shutil.copy(zips[0], tmp_zip)
    shutil.rmtree(tmp_dir, ignore_errors=True)
    try:
        with zipfile.ZipFile(tmp_zip) as z:
            z.extractall(tmp_dir)
    except zipfile.BadZipFile:
        raise RuntimeError("The zip is incomplete. Delete it from Drive, upload it again, and wait until it finishes.")
    tmp_dir.rename(DATA)
    tmp_zip.unlink()
os.environ["SORTSURE_INPUT"] = str(DATA)
os.environ["SORTSURE_WORK"] = str(LOCAL / "output")
print("Photos ready")'''

FINISH = '''result = WORK / "sortsure_results_v3.zip"
if DRIVE.exists():
    shutil.copy(result, DRIVE / result.name)
    print("Saved to Google Drive: My Drive/sortsure_results_v3.zip")
from google.colab import files
files.download(str(result))'''

# (Kaggle wording, Colab wording); build_notebook.py stops if one is not found
REPLACE = [
    ('WORK / "sortsure_results.zip"', 'WORK / "sortsure_results_v3.zip"'),
    ("Click 'Add Input' on the right and choose sortsure-dataset.", "Run step 0 first."),
    ("Choose 'GPU T4 x2' and run again.", "Choose Runtime > Change runtime type > T4 GPU."),
    ("Choose Session options > Accelerator > GPU T4 x2, then Run All again.", "Choose Runtime > Change runtime type > T4 GPU, then Run all again."),
    ("Download **sortsure_results.zip** from the Output panel and put it", "Put the downloaded **sortsure_results_v3.zip**"),
    ('print("Done. Download sortsure_results.zip from the Output panel on the right.")', 'print("Training finished.")'),
]
