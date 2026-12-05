import { describe, it, expect } from 'vitest';
import {
  enhanceDocumentPixels,
  suggestArticleCropFromPixels,
} from '../imageEnhancer';

describe('Document Scanner Enhancer & Side-Note Auto-Cropper', () => {
  it('removes heavy bottom shadows while keeping ink strokes dark', () => {
    const w = 160;
    const h = 160;
    const rgba = new Uint8ClampedArray(w * h * 4);

    for (let y = 0; y < h; y++) {
      // Simulate smooth shadow gradient: bright 225 at top -> shadowed 125 at bottom
      const paperBg = Math.round(225 - (y / h) * 100);
      for (let x = 0; x < w; x++) {
        const isInk = y % 16 === 8 && x >= 20 && x <= 140 && x % 4 !== 0;
        const val = isInk ? Math.round(paperBg * 0.25) : paperBg;
        const p = (y * w + x) * 4;
        rgba[p] = val;
        rgba[p + 1] = val;
        rgba[p + 2] = val;
        rgba[p + 3] = 255;
      }
    }

    const out = enhanceDocumentPixels(rgba, w, h);

    // Sample shadowed bottom paper pixel (y = 148, x = 80) -> should become bright white!
    const bottomPaperIdx = (148 * w + 80) * 4;
    expect(out[bottomPaperIdx]).toBeGreaterThanOrEqual(245);

    // Sample shadowed bottom ink stroke pixel (y = 136, x = 41) -> should stay dark!
    const bottomInkIdx = (136 * w + 41) * 4;
    expect(out[bottomInkIdx]).toBeLessThanOrEqual(45);
  });

  it('auto-suggests crop around wide main article while excluding narrow side-notes', () => {
    const w = 300;
    const h = 400;
    const rgba = new Uint8ClampedArray(w * h * 4).fill(235);
    for (let i = 3; i < rgba.length; i += 4) rgba[i] = 255;

    // 1. Dark left book-binding shadow (x = 0..10, solid dark gray = 45, no paper contrast)
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < 10; x++) {
        const p = (y * w + x) * 4;
        rgba[p] = rgba[p + 1] = rgba[p + 2] = 45;
      }
    }

    // 2. Wide Main Article Column: x = 36..204 (12%..68%), y = 48..340 (12%..85%)
    for (let y = 48; y <= 340; y++) {
      if (y % 14 < 7) {
        for (let x = 36; x <= 204; x++) {
          if (x % 5 < 3) {
            const p = (y * w + x) * 4;
            rgba[p] = rgba[p + 1] = rgba[p + 2] = 30;
          }
        }
      }
    }

    // 3. Narrow Right Margin Side-Notes (`旁批 / 词语注释`): x = 237..282 (79%..94%)
    // separated by a clean whitespace gutter (68%..79%)
    for (let y = 90; y <= 290; y++) {
      if (y % 14 < 6) {
        for (let x = 237; x <= 282; x++) {
          if (x % 5 < 3) {
            const p = (y * w + x) * 4;
            rgba[p] = rgba[p + 1] = rgba[p + 2] = 40;
          }
        }
      }
    }

    const crop = suggestArticleCropFromPixels(rgba, w, h);

    expect(crop.autoTrimmed).toBe(true);
    // Includes main column (12%..68%)
    expect(crop.x).toBeGreaterThanOrEqual(7);
    expect(crop.x).toBeLessThanOrEqual(13);
    const rightEdge = crop.x + crop.width;
    expect(rightEdge).toBeGreaterThanOrEqual(67);
    // Excludes narrow right side-notes starting at 79%!
    expect(rightEdge).toBeLessThanOrEqual(76);
  });
});
