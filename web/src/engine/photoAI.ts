/**
 * The photo AI in the browser. The photo never leaves the device: it is drawn on a canvas,
 * prepared exactly like the validation photos in training (shorter side to 224, centre crop,
 * ImageNet normalisation) and passed to the ONNX model, which returns calibrated probabilities.
 */
import * as ort from "onnxruntime-web/wasm";
import { resizeAndCrop } from "./resize";

export interface ModelInfo { classes: string[]; size: number; mean: number[]; std: number[] }

// absolute, because a relative base would be read relative to the script's own folder
const BASE = new URL(import.meta.env.BASE_URL, document.baseURI).href;
let ready: Promise<{ session: ort.InferenceSession; info: ModelInfo }> | null = null;

/**
 * Read a large file, and keep it on the device so it is downloaded only once and works without internet.
 * shortcut: these files have no version in their names, so raise the number in "ai-files-2" (and delete the old one) when they change
 */
async function largeFile(path: string): Promise<ArrayBuffer> {
  const store = await window.caches?.open("ai-files-2").catch(() => undefined); // missing without https, as in "npm run phone"
  const saved = await store?.match(BASE + path);
  if (saved) return saved.arrayBuffer();
  const file = await fetch(BASE + path);
  if (!file.ok) throw new Error(`${path}: ${file.status}`);
  await store?.put(BASE + path, file.clone()).catch(() => undefined); // storage full: carry on without a copy
  return file.arrayBuffer();
}

/** Start downloading the model (about 8 MB). */
export function loadModel() {
  if (!ready) {
    ort.env.wasm.wasmPaths = `${BASE}ort/`;
    ort.env.wasm.numThreads = 1; // threads need special server headers that free hosting lacks
    ready = Promise.all([
      Promise.all([largeFile("model/model.onnx"), largeFile("ort/ort-wasm-simd-threaded.wasm")]).then(([model, wasm]) => {
        ort.env.wasm.wasmBinary = wasm;
        return ort.InferenceSession.create(new Uint8Array(model), { executionProviders: ["wasm"] });
      }),
      fetch(`${BASE}model/model.json`).then((r) => r.json() as Promise<ModelInfo>),
    ]).then(([session, info]) => ({ session, info }));
    ready.catch(() => { ready = null; }); // allow a retry after a network error
  }
  return ready;
}

/** Prepare the photo exactly as in training: shorter side to 224 (Pillow-style bilinear), centre crop, normalise. */
export async function prepare(file: Blob, info: ModelInfo): Promise<{ input: Float32Array; preview: string }> {
  // "none": read the stored pixel values, as Pillow did in training, without colour-profile changes
  const bitmap = await createImageBitmap(file, { imageOrientation: "from-image", colorSpaceConversion: "none", premultiplyAlpha: "none" });
  // iPhones cannot draw a canvas above about 16 million pixels, so only larger photos are shrunk by the browser first
  const shrink = Math.min(1, Math.sqrt(16e6 / (bitmap.width * bitmap.height)));
  const w = Math.max(1, Math.floor(bitmap.width * shrink)), h = Math.max(1, Math.floor(bitmap.height * shrink));
  const full = document.createElement("canvas");
  full.width = w; full.height = h;
  const g = full.getContext("2d", { willReadFrequently: true })!;
  g.fillStyle = "#fff"; // transparent areas become white
  g.fillRect(0, 0, w, h);
  g.drawImage(bitmap, 0, 0, w, h);
  bitmap.close();
  const rgb = resizeAndCrop(g.getImageData(0, 0, w, h).data, w, h, info.size);
  full.width = full.height = 0; // free the memory on phones
  const n = info.size * info.size;
  const input = new Float32Array(3 * n);
  const preview = new ImageData(info.size, info.size);
  for (let i = 0; i < n; i++) {
    for (let ch = 0; ch < 3; ch++) {
      const v = rgb[i * 3 + ch]!;
      input[ch * n + i] = (v / 255 - info.mean[ch]!) / info.std[ch]!;
      preview.data[i * 4 + ch] = v;
    }
    preview.data[i * 4 + 3] = 255;
  }
  const c = document.createElement("canvas");
  c.width = c.height = info.size;
  c.getContext("2d")!.putImageData(preview, 0, 0);
  return { input, preview: c.toDataURL("image/jpeg", 0.85) };
}

export async function classify(file: Blob) {
  const { session, info } = await loadModel();
  const { input, preview } = await prepare(file, info);
  const t0 = performance.now();
  const result = await session.run({ photo: new ort.Tensor("float32", input, [1, 3, info.size, info.size]) });
  const probs = Array.from(result.probs!.data as Float32Array);
  (globalThis as { __sortsureLast?: number[] }).__sortsureLast = probs; // read by the browser test
  return { probs, classes: info.classes, preview, ms: Math.round(performance.now() - t0) };
}
