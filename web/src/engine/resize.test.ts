import { describe, expect, it } from "vitest";
import cases from "./fixtures/pil_resize.json";
import { resizeAndCrop } from "./resize";

// Expected values come from Pillow + torchvision (Resize then CenterCrop), as used in training.
describe("resizeAndCrop matches Pillow", () => {
  for (const c of cases) {
    it(`${c.w}x${c.h} to ${c.size}`, () => {
      const out = resizeAndCrop(new Uint8ClampedArray(c.rgba), c.w, c.h, c.size);
      expect(out.length).toBe(c.expected.length);
      let worst = 0;
      out.forEach((v, i) => { worst = Math.max(worst, Math.abs(v - c.expected[i]!)); });
      expect(worst).toBeLessThanOrEqual(1); // Pillow uses fixed-point maths, so rare 1-level rounding differences
    });
  }
});
