/**
 * Shrink an RGBA image exactly like Pillow's bilinear resize (as used by torchvision in training),
 * so the browser sees the same pixels the model was trained and tested on. The canvas's own
 * smoothing differs between browsers, so it is not used. Two passes (horizontal, then vertical),
 * each rounded to 0-255 like Pillow's 8-bit pipeline.
 */

function coefficients(inSize: number, outSize: number) {
  const scale = inSize / outSize;
  const filterScale = Math.max(scale, 1);
  const support = 1 * filterScale; // bilinear (triangle) filter has support 1
  const starts = new Int32Array(outSize), counts = new Int32Array(outSize), weights: Float64Array[] = [];
  for (let i = 0; i < outSize; i++) {
    const center = (i + 0.5) * scale;
    const lo = Math.max(Math.trunc(center - support + 0.5), 0);
    const hi = Math.min(Math.trunc(center + support + 0.5), inSize);
    const w = new Float64Array(hi - lo);
    let sum = 0;
    for (let x = 0; x < w.length; x++) {
      const t = Math.abs((x + lo - center + 0.5) / filterScale);
      w[x] = t < 1 ? 1 - t : 0;
      sum += w[x]!;
    }
    if (sum !== 0) for (let x = 0; x < w.length; x++) w[x]! /= sum;
    starts[i] = lo; counts[i] = w.length; weights.push(w);
  }
  return { starts, counts, weights };
}

const clamp8 = (v: number) => (v <= 0 ? 0 : v >= 255 ? 255 : Math.round(v));

/** RGBA in, RGB out (3 bytes per pixel), w x h to outW x outH. */
export function resizeBilinear(rgba: Uint8ClampedArray, w: number, h: number, outW: number, outH: number): Uint8Array {
  const cx = coefficients(w, outW), cy = coefficients(h, outH);
  const tmp = new Uint8Array(outW * h * 3);
  for (let y = 0; y < h; y++) {
    for (let i = 0; i < outW; i++) {
      const lo = cx.starts[i]!, k = cx.weights[i]!;
      let r = 0, g = 0, b = 0;
      for (let x = 0; x < k.length; x++) {
        const p = ((y * w) + lo + x) * 4, wt = k[x]!;
        r += rgba[p]! * wt; g += rgba[p + 1]! * wt; b += rgba[p + 2]! * wt;
      }
      const o = (y * outW + i) * 3;
      tmp[o] = clamp8(r); tmp[o + 1] = clamp8(g); tmp[o + 2] = clamp8(b);
    }
  }
  const out = new Uint8Array(outW * outH * 3);
  for (let j = 0; j < outH; j++) {
    const lo = cy.starts[j]!, k = cy.weights[j]!;
    for (let i = 0; i < outW; i++) {
      let r = 0, g = 0, b = 0;
      for (let y = 0; y < k.length; y++) {
        const p = ((lo + y) * outW + i) * 3, wt = k[y]!;
        r += tmp[p]! * wt; g += tmp[p + 1]! * wt; b += tmp[p + 2]! * wt;
      }
      const o = (j * outW + i) * 3;
      out[o] = clamp8(r); out[o + 1] = clamp8(g); out[o + 2] = clamp8(b);
    }
  }
  return out;
}

/** torchvision Resize(size) then CenterCrop(size): returns the crop as RGB bytes. */
export function resizeAndCrop(rgba: Uint8ClampedArray, w: number, h: number, size: number): Uint8Array {
  const [rw, rh] = w <= h ? [size, Math.trunc((size * h) / w)] : [Math.trunc((size * w) / h), size];
  const small = rw === w && rh === h ? dropAlpha(rgba) : resizeBilinear(rgba, w, h, rw, rh);
  const top = roundHalfEven((rh - size) / 2), left = roundHalfEven((rw - size) / 2);
  const out = new Uint8Array(size * size * 3);
  for (let y = 0; y < size; y++) out.set(small.subarray(((top + y) * rw + left) * 3, ((top + y) * rw + left + size) * 3), y * size * 3);
  return out;
}

/** Python's round(), which torchvision's CenterCrop uses: halves go to the even number. */
function roundHalfEven(v: number) {
  const f = Math.floor(v), d = v - f;
  return d > 0.5 ? f + 1 : d < 0.5 ? f : f % 2 === 0 ? f : f + 1;
}

function dropAlpha(rgba: Uint8ClampedArray) {
  const out = new Uint8Array((rgba.length / 4) * 3);
  for (let i = 0, j = 0; i < rgba.length; i += 4, j += 3) { out[j] = rgba[i]!; out[j + 1] = rgba[i + 1]!; out[j + 2] = rgba[i + 2]!; }
  return out;
}
