# SortSure

**Which bin does it go in, and is there a battery hidden inside?**

SortSure is a website that helps people in India sort household waste. Take a photo or type the item's name, and it shows the right bin. If the item may contain a battery, it asks a quick question first, because a battery crushed in a garbage truck can catch fire.

The photo AI runs in your browser, so your photos are never uploaded.

![SortSure home page on a laptop](docs/screenshots/14_home_laptop.png)

## Screenshots

| Home | Battery question | Battery warning |
|:---:|:---:|:---:|
| <img src="docs/screenshots/1_home.png" width="240" alt="Home page with buttons to take a photo, choose a photo or type an item"> | <img src="docs/screenshots/2_question.png" width="240" alt="The AI recognises a toothbrush and asks if it is electric"> | <img src="docs/screenshots/3_warning.png" width="240" alt="Warning not to put the item in the bin because it may contain a battery"> |
| **Bin result** | **Search by name** | **Not sure, so no guess** |
| <img src="docs/screenshots/5_bin.png" width="240" alt="Cardboard goes in the blue bin for dry waste"> | <img src="docs/screenshots/6_search.png" width="240" alt="Search finds plastic bottle even when it is misspelled"> | <img src="docs/screenshots/15_not_sure.png" width="240" alt="The site does not recognise the item, so it offers search or a battery question"> |

More pictures, including dark mode, are in [docs/screenshots](docs/screenshots).

## What it does

- **Sorts from a photo.** The AI knows 13 types: battery, cardboard, computer mouse, food waste, glass, headphones, metal, paper, plastic, remote control, toothbrush, toy and trash.
- **Checks for hidden batteries.** A photo can't show whether a toothbrush is electric, so SortSure asks.
- **Doesn't guess.** If the AI is unsure, it says so and offers a name search or a bin guide.
- **Searches by name.** It covers 133 items, including common Hindi words, and copes with spelling mistakes.
- **Follows India's national rules.** They were checked on 14 December 2026. Your city's rules may differ.
- **Works offline** after the first visit.

## How it works

1. The browser resizes the photo and runs the AI model on it.
2. If the AI clearly sees plain waste, such as cardboard, you get the bin straight away.
3. If the item may hide a battery, you answer one or two questions.
4. You then see either the right bin or a warning with safe steps for handing the item over.

The model is an EfficientNet-B0, trained in PyTorch and exported to ONNX (about 8 MB).

## Run it on your computer

You need [Node.js](https://nodejs.org) 20 or newer. The trained model is included, so you don't need to train anything.

```bash
git clone https://github.com/K-EswarBalaji/SortSure.git
cd SortSure/web
npm ci
npm run dev
```

Open the address it prints, usually `http://localhost:5173`.

| Command (run inside `web`) | What it does |
|---|---|
| `npm test` | Runs the tests |
| `npm run build` | Builds the website into `web/dist` |
| `npm run phone` | Lets a phone on the same Wi-Fi open the site |
| `npm run simulate` | Tests the question logic with simulated answers |

## Results

**Photo AI (current model):** 90.5% of 1,188 test photos correct. These come from the same public sources as the training photos, so expect lower accuracy on your own photos.

**Final test (14 December 2026):** an earlier version was tested once on 158 new photos, 29 from a phone and 129 from the internet. It met 2 of its 5 targets.

| What was measured | Result |
|---|---|
| Items with a battery that were missed | 4 of 56 (7.1%; the target was 5%) |
| False battery warnings | 0 of 82 |
| Average questions per item | 0.92 |
| Score across the 13 types (macro F1) | 0.745 (the target was 0.80) |
| Unknown items it recognised as unknown | 12 of 20 (60%; the target was 80%) |

The answers to the questions were filled in from the type of object, not collected from real users. All four missed items were loose batteries, so the site now also asks "Is it a battery?". The model and questions have changed since then, and the current version still needs a test on new photos.

## Limits

- SortSure is a student project and can be wrong. When in doubt, keep the item out of the bin.
- The AI knows only 13 types. For anything else, search by name.
- The bin rules are national, not city by city.

## Built with

- **Website:** React, TypeScript, Vite, ONNX Runtime Web
- **AI training:** Python, PyTorch, Google Colab, Kaggle
- **Testing:** Vitest, Playwright

## Project folders

| Folder | What's inside |
|---|---|
| [web](web) | The website, the question logic, the bin rules and the trained model |
| [ml](ml) | Scripts that collect photos, train the model and export it |
| [data](data) | Test results and the Colab training notebook |
| [docs](docs) | Screenshots and the source of the PDFs |

For more detail, read the [project design](SortSure_Project_Design.pdf) or the [step-by-step guide](SortSure_Step_by_Step.pdf).

## Photo sources

The training photos are not in this repo, so the training scripts won't run without collecting them first. They came from TrashNet, Garbage v2, [TACO](http://tacodataset.org), [ETID-v2](https://data.mendeley.com/datasets/bndsgcspbx/2), [XBAT+](https://zenodo.org/records/18022530), [COCO 2017](https://cocodataset.org) and [Open Images](https://storage.googleapis.com/openimages/web/index.html). Some of the COCO photos allow non-commercial use only, so SortSure is a non-commercial project.

**Bin rules:** Solid Waste Management Rules 2026, CPHEEO Guidelines for Source Segregation (September 2026), E-Waste (Management) Rules 2022 and Battery Waste Management Rules 2022.
