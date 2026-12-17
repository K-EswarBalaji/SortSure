// Copy the ONNX Runtime WebAssembly files into public/ort, so the site serves them itself.
import { copyFileSync, mkdirSync } from "node:fs";
const from = new URL("../node_modules/onnxruntime-web/dist/", import.meta.url);
const to = new URL("../public/ort/", import.meta.url);
mkdirSync(to, { recursive: true });
for (const f of ["ort-wasm-simd-threaded.wasm", "ort-wasm-simd-threaded.mjs"]) copyFileSync(new URL(f, from), new URL(f, to));
console.log("copied ONNX Runtime files to public/ort");
