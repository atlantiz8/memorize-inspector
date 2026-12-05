/**
 * Pure TypedArray Document Scanner Image Enhancer & Textbook Main-Article Auto-Cropper.
 *
 * 1) `enhanceDocumentPixels`: Local Illumination Normalization (shadow removal via
 *    background division) + S-curve contrast stretch + 5-tap unsharp mask (~20ms, 0 WASM).
 * 2) `suggestArticleCropFromPixels`: X/Y text-edge projection analyzer that trims
 *    book-spine shadows, facing-page bleed, running headers/footers, and narrow
 *    left/right margin side-notes (`旁批 / 生词注释`) while keeping the main article intact.
 */

/**
 * Normalize uneven lighting/shadows and sharpen ink strokes in-place on a copy of `rgba`.
 * Returns a new `Uint8ClampedArray` of length `width * height * 4`.
 */
export function enhanceDocumentPixels(rgba, width, height) {
  const numPixels = width * height;
  const lum = new Uint8Array(numPixels);

  for (let i = 0, p = 0; i < numPixels; i++, p += 4) {
    lum[i] = (77 * rgba[p] + 150 * rgba[p + 1] + 29 * rgba[p + 2]) >> 8;
  }

  // Step 1: Estimate local paper background brightness on an 8x8 downsampled grid
  // using block maximums (so dark character strokes don't pull down paper brightness)
  const BLOCK = 8;
  const gw = Math.max(1, Math.ceil(width / BLOCK));
  const gh = Math.max(1, Math.ceil(height / BLOCK));
  let bgGrid = new Float32Array(gw * gh);

  for (let gy = 0; gy < gh; gy++) {
    const y0 = gy * BLOCK;
    const y1 = Math.min(height, y0 + BLOCK);
    for (let gx = 0; gx < gw; gx++) {
      const x0 = gx * BLOCK;
      const x1 = Math.min(width, x0 + BLOCK);
      let maxVal = 0;
      for (let y = y0; y < y1; y++) {
        const rowOff = y * width;
        for (let x = x0; x < x1; x++) {
          const v = lum[rowOff + x];
          if (v > maxVal) maxVal = v;
        }
      }
      bgGrid[gy * gw + gx] = Math.max(65, maxVal);
    }
  }

  // Step 2: Two passes of separable 1D box blur (radius = 3 grid cells ~= 24px)
  const RADIUS = 3;
  const tempGrid = new Float32Array(gw * gh);

  for (let pass = 0; pass < 2; pass++) {
    // Horizontal pass
    for (let gy = 0; gy < gh; gy++) {
      const rowOff = gy * gw;
      for (let gx = 0; gx < gw; gx++) {
        let sum = 0;
        let cnt = 0;
        const k0 = Math.max(0, gx - RADIUS);
        const k1 = Math.min(gw - 1, gx + RADIUS);
        for (let k = k0; k <= k1; k++) {
          sum += bgGrid[rowOff + k];
          cnt++;
        }
        tempGrid[rowOff + gx] = sum / cnt;
      }
    }
    // Vertical pass
    for (let gx = 0; gx < gw; gx++) {
      for (let gy = 0; gy < gh; gy++) {
        let sum = 0;
        let cnt = 0;
        const k0 = Math.max(0, gy - RADIUS);
        const k1 = Math.min(gh - 1, gy + RADIUS);
        for (let k = k0; k <= k1; k++) {
          sum += tempGrid[k * gw + gx];
          cnt++;
        }
        bgGrid[gy * gw + gx] = sum / cnt;
      }
    }
  }

  // Step 3: Bilinear background division + contrast stretch into clean white paper & dark ink
  const stretched = new Uint8Array(numPixels);
  const BLACK_PT = 118;
  const WHITE_PT = 236;
  const RANGE = WHITE_PT - BLACK_PT;

  for (let y = 0; y < height; y++) {
    const fy = Math.min(gh - 1, Math.max(0, (y + 0.5) / BLOCK - 0.5));
    const gy0 = Math.floor(fy);
    const gy1 = Math.min(gh - 1, gy0 + 1);
    const wy = fy - gy0;
    const rowOff = y * width;

    for (let x = 0; x < width; x++) {
      const fx = Math.min(gw - 1, Math.max(0, (x + 0.5) / BLOCK - 0.5));
      const gx0 = Math.floor(fx);
      const gx1 = Math.min(gw - 1, gx0 + 1);
      const wx = fx - gx0;

      const b00 = bgGrid[gy0 * gw + gx0];
      const b10 = bgGrid[gy0 * gw + gx1];
      const b01 = bgGrid[gy1 * gw + gx0];
      const b11 = bgGrid[gy1 * gw + gx1];

      const top = b00 + (b10 - b00) * wx;
      const bot = b01 + (b11 - b01) * wx;
      const localBg = Math.max(55, top + (bot - top) * wy);

      const norm = (lum[rowOff + x] * 250) / localBg;
      let val;
      if (norm >= WHITE_PT) {
        val = 255;
      } else if (norm <= BLACK_PT) {
        val = Math.max(8, Math.round((norm / BLACK_PT) * 28));
      } else {
        val = Math.round(28 + ((norm - BLACK_PT) / RANGE) * (255 - 28));
      }
      stretched[rowOff + x] = val;
    }
  }

  // Step 4: Mild 5-tap unsharp mask so faint hollow periods '。' and thin strokes pop
  const out = new Uint8ClampedArray(numPixels * 4);
  for (let y = 0; y < height; y++) {
    const yUp = Math.max(0, y - 1) * width;
    const yCur = y * width;
    const yDn = Math.min(height - 1, y + 1) * width;

    for (let x = 0; x < width; x++) {
      const center = stretched[yCur + x];
      const left = stretched[yCur + Math.max(0, x - 1)];
      const right = stretched[yCur + Math.min(width - 1, x + 1)];
      const up = stretched[yUp + x];
      const dn = stretched[yDn + x];

      const avg4 = (left + right + up + dn) * 0.25;
      const sharp = Math.max(0, Math.min(255, Math.round(center + (center - avg4) * 0.42)));

      const p = (yCur + x) * 4;
      out[p] = sharp;
      out[p + 1] = sharp;
      out[p + 2] = sharp;
      out[p + 3] = 255;
    }
  }

  return out;
}

/**
 * Analyze local text-contrast density on an image to suggest a percentage crop box
 * `{ unit: '%', x, y, width, height, autoTrimmed }` around the primary article column,
 * excluding narrow margin side-notes (`旁批/注释`), facing-page bleed, and book-spine shadows.
 */
export function suggestArticleCropFromPixels(rgba, width, height) {
  const fullBox = { unit: '%', x: 0, y: 0, width: 100, height: 100, autoTrimmed: false };
  if (width < 80 || height < 80) return fullBox;

  // Build an ~160x200 grid of local ink-on-paper edge activity
  const gw = Math.min(200, Math.max(50, Math.round(width / 8)));
  const gh = Math.min(240, Math.max(50, Math.round(height / 8)));
  const cellW = width / gw;
  const cellH = height / gh;

  const edgeGrid = new Uint8Array(gw * gh);

  for (let gy = 0; gy < gh; gy++) {
    // Ignore outer 1.5% border artifacts
    if (gy < gh * 0.015 || gy > gh * 0.985) continue;
    const y0 = Math.floor(gy * cellH);
    const y1 = Math.min(height, Math.ceil((gy + 1) * cellH));

    for (let gx = 0; gx < gw; gx++) {
      if (gx < gw * 0.015 || gx > gw * 0.985) continue;
      const x0 = Math.floor(gx * cellW);
      const x1 = Math.min(width, Math.ceil((gx + 1) * cellW));

      let minL = 255;
      let maxL = 0;
      // Sample every 2nd pixel inside cell for speed
      for (let y = y0; y < y1; y += 2) {
        const rowOff = y * width;
        for (let x = x0; x < x1; x += 2) {
          const p = (rowOff + x) * 4;
          const l = (77 * rgba[p] + 150 * rgba[p + 1] + 29 * rgba[p + 2]) >> 8;
          if (l < minL) minL = l;
          if (l > maxL) maxL = l;
        }
      }

      // Genuine printed text has sharp dark-to-paper contrast AND paper brightness >= 85
      if (maxL >= 85 && maxL - minL >= 38) {
        edgeGrid[gy * gw + gx] = 1;
      }
    }
  }

  // Horizontal column projection to separate Main Article Column from Margin Side-Notes
  const rawCol = new Float32Array(gw);
  for (let gx = 0; gx < gw; gx++) {
    let sum = 0;
    for (let gy = 0; gy < gh; gy++) {
      sum += edgeGrid[gy * gw + gx];
    }
    rawCol[gx] = sum / gh;
  }

  // Smooth column profile with small 3-tap filter so character spacing within a column stays connected
  const smoothCol = new Float32Array(gw);
  for (let gx = 0; gx < gw; gx++) {
    const a = rawCol[Math.max(0, gx - 1)];
    const b = rawCol[gx];
    const c = rawCol[Math.min(gw - 1, gx + 1)];
    smoothCol[gx] = (a + b * 2 + c) / 4;
  }

  // Bridge small intra-article gaps (<= 2.2% of page width), split across real margin gutters (> 2.5%)
  const COL_THRESH = 0.035;
  const activeCol = new Uint8Array(gw);
  for (let gx = 0; gx < gw; gx++) {
    if (smoothCol[gx] >= COL_THRESH) activeCol[gx] = 1;
  }

  const maxBridgeCols = Math.max(1, Math.round(gw * 0.022));
  let gapRun = 0;
  for (let gx = 0; gx < gw; gx++) {
    if (activeCol[gx] === 0) {
      gapRun++;
    } else {
      if (gapRun > 0 && gapRun <= maxBridgeCols && gx - gapRun > 0) {
        for (let k = gx - gapRun; k < gx; k++) activeCol[k] = 1;
      }
      gapRun = 0;
    }
  }

  // Extract candidate horizontal column clusters [startX, endX]
  const colClusters = [];
  let cStart = -1;
  for (let gx = 0; gx < gw; gx++) {
    if (activeCol[gx] && cStart === -1) {
      cStart = gx;
    } else if (!activeCol[gx] && cStart !== -1) {
      colClusters.push(buildColCluster(cStart, gx - 1, rawCol));
      cStart = -1;
    }
  }
  if (cStart !== -1) {
    colClusters.push(buildColCluster(cStart, gw - 1, rawCol));
  }

  if (colClusters.length === 0) return fullBox;

  // Primary cluster = highest (spanWidth * mass) score
  colClusters.sort((a, b) => b.score - a.score);
  const primary = colClusters[0];

  let selX0 = primary.start;
  let selX1 = primary.end;

  // Keep genuinely co-equal multi-column body layouts (>= 58% of primary width),
  // while excluding narrow side-note columns (< 48% of primary width) and spine bleed!
  for (let i = 1; i < colClusters.length; i++) {
    const cand = colClusters[i];
    if (cand.span >= primary.span * 0.58 && cand.mass >= primary.mass * 0.45) {
      selX0 = Math.min(selX0, cand.start);
      selX1 = Math.max(selX1, cand.end);
    }
  }

  // Vertical row projection restricted to [selX0 .. selX1]
  const selSpan = Math.max(1, selX1 - selX0 + 1);
  const rowDensity = new Float32Array(gh);
  for (let gy = 0; gy < gh; gy++) {
    let sum = 0;
    const rowOff = gy * gw;
    for (let gx = selX0; gx <= selX1; gx++) {
      sum += edgeGrid[rowOff + gx];
    }
    rowDensity[gy] = sum / selSpan;
  }

  const ROW_THRESH = 0.03;
  const activeRow = new Uint8Array(gh);
  for (let gy = 0; gy < gh; gy++) {
    if (rowDensity[gy] >= ROW_THRESH) activeRow[gy] = 1;
  }

  // Bridge normal inter-paragraph vertical spacing (up to ~6.5% of page height, including Title -> Para 1),
  // while keeping distant running headers/footers/bottom note boxes separate if > 7% gap
  const maxBridgeRows = Math.max(2, Math.round(gh * 0.068));
  gapRun = 0;
  for (let gy = 0; gy < gh; gy++) {
    if (activeRow[gy] === 0) {
      gapRun++;
    } else {
      if (gapRun > 0 && gapRun <= maxBridgeRows && gy - gapRun > 0) {
        for (let k = gy - gapRun; k < gy; k++) activeRow[k] = 1;
      }
      gapRun = 0;
    }
  }

  const rowClusters = [];
  let rStart = -1;
  for (let gy = 0; gy < gh; gy++) {
    if (activeRow[gy] && rStart === -1) {
      rStart = gy;
    } else if (!activeRow[gy] && rStart !== -1) {
      rowClusters.push(buildColCluster(rStart, gy - 1, rowDensity));
      rStart = -1;
    }
  }
  if (rStart !== -1) {
    rowClusters.push(buildColCluster(rStart, gh - 1, rowDensity));
  }

  if (rowClusters.length === 0) return fullBox;

  rowClusters.sort((a, b) => b.score - a.score);
  const mainRow = rowClusters[0];
  let selY0 = mainRow.start;
  let selY1 = mainRow.end;

  // Include a title cluster right above mainRow if it's substantial (>= 2% height and within 10% gap),
  // while ignoring tiny 1-line edge page numbers/headers at top < 4% or bottom > 94%
  for (let i = 1; i < rowClusters.length; i++) {
    const rc = rowClusters[i];
    const isTinyEdgeStrip =
      rc.span <= gh * 0.035 && (rc.start <= gh * 0.05 || rc.end >= gh * 0.94);
    if (!isTinyEdgeStrip && rc.mass >= mainRow.mass * 0.12) {
      selY0 = Math.min(selY0, rc.start);
      selY1 = Math.max(selY1, rc.end);
    }
  }

  // Convert back to percentages with comfortable 2.4% safety padding so outer strokes never clip
  const PAD_X = 2.4;
  const PAD_Y = 2.2;

  const xPct = Math.max(0, Number(((selX0 / gw) * 100 - PAD_X).toFixed(1)));
  const yPct = Math.max(0, Number(((selY0 / gh) * 100 - PAD_Y).toFixed(1)));
  const rightPct = Math.min(100, Number((((selX1 + 1) / gw) * 100 + PAD_X).toFixed(1)));
  const bottomPct = Math.min(100, Number((((selY1 + 1) / gh) * 100 + PAD_Y).toFixed(1)));

  const widthPct = Number(Math.max(15, rightPct - xPct).toFixed(1));
  const heightPct = Number(Math.max(15, bottomPct - yPct).toFixed(1));

  const autoTrimmed = xPct >= 3 || yPct >= 3 || widthPct <= 94 || heightPct <= 94;

  return {
    unit: '%',
    x: xPct,
    y: yPct,
    width: widthPct,
    height: heightPct,
    autoTrimmed,
  };
}

function buildColCluster(start, end, densityArr) {
  const span = end - start + 1;
  let mass = 0;
  for (let i = start; i <= end; i++) {
    mass += densityArr[i];
  }
  return {
    start,
    end,
    span,
    mass,
    score: span * mass,
  };
}
