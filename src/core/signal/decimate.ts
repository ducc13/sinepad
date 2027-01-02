export interface DecimateOptions {
  xValues: number[];
  yValues: number[];
  discontinuityIndices?: number[];
  xMin?: number;
  xMax?: number;
  maxBuckets?: number;
}

export interface DecimatedSeries {
  x: Array<number | null>;
  y: Array<number | null>;
  wasDecimated: boolean;
}

function lowerBound(arr: number[], target: number): number {
  let lo = 0;
  let hi = arr.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (arr[mid] < target) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

function upperBound(arr: number[], target: number): number {
  let lo = 0;
  let hi = arr.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (arr[mid] <= target) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

/**
 * Min-max envelope decimation across pixel columns that:
 * 1) Preserves extreme positive/negative peaks and 1-sample narrow pulses inside each bucket;
 * 2) Splits segments cleanly across `discontinuityIndices` and non-finite samples so jumps never bridge.
 */
export function decimateSeriesMinMax(opts: DecimateOptions): DecimatedSeries {
  const { xValues, yValues } = opts;
  const n = Math.min(xValues.length, yValues.length);
  if (n === 0) return { x: [], y: [], wasDecimated: false };

  const xMin = opts.xMin ?? xValues[0];
  const xMax = opts.xMax ?? xValues[n - 1];
  const maxBuckets = Math.max(32, Math.floor(opts.maxBuckets ?? 1200));

  const startIdx = Math.max(0, lowerBound(xValues, xMin) - 1);
  const endIdx = Math.min(n - 1, upperBound(xValues, xMax));
  if (endIdx < startIdx) return { x: [], y: [], wasDecimated: false };

  const breakSet = new Set(opts.discontinuityIndices ?? []);
  const visibleCount = endIdx - startIdx + 1;

  if (visibleCount <= maxBuckets * 2) {
    const outX: Array<number | null> = [];
    const outY: Array<number | null> = [];
    for (let i = startIdx; i <= endIdx; i++) {
      const xv = xValues[i];
      const yv = yValues[i];
      if (!Number.isFinite(xv) || !Number.isFinite(yv)) {
        if (outX.length > 0 && outX[outX.length - 1] !== null) {
          outX.push(null);
          outY.push(null);
        }
        continue;
      }
      outX.push(xv);
      outY.push(yv);
      if (breakSet.has(i) && i < endIdx) {
        outX.push(null);
        outY.push(null);
      }
    }
    return { x: outX, y: outY, wasDecimated: false };
  }

  // Group visible samples into continuous (discontinuity-free, finite) runs
  const runs: Array<{ s: number; e: number }> = [];
  let runStart = -1;
  for (let i = startIdx; i <= endIdx; i++) {
    const valid = Number.isFinite(xValues[i]) && Number.isFinite(yValues[i]);
    if (!valid) {
      if (runStart !== -1) {
        runs.push({ s: runStart, e: i - 1 });
        runStart = -1;
      }
      continue;
    }
    if (runStart === -1) runStart = i;
    if (breakSet.has(i)) {
      runs.push({ s: runStart, e: i });
      runStart = -1;
    }
  }
  if (runStart !== -1) {
    runs.push({ s: runStart, e: endIdx });
  }

  const xSpan = Math.max(1e-12, xValues[endIdx] - xValues[startIdx]);
  const outX: Array<number | null> = [];
  const outY: Array<number | null> = [];

  for (let r = 0; r < runs.length; r++) {
    const { s, e } = runs[r];
    if (r > 0 && outX.length > 0 && outX[outX.length - 1] !== null) {
      outX.push(null);
      outY.push(null);
    }

    const runLen = e - s + 1;
    if (runLen <= 4) {
      for (let i = s; i <= e; i++) {
        outX.push(xValues[i]);
        outY.push(yValues[i]);
      }
      continue;
    }

    const runSpan = Math.max(1e-12, xValues[e] - xValues[s]);
    const runBuckets = Math.max(4, Math.min(runLen, Math.round((runSpan / xSpan) * maxBuckets)));

    if (runLen <= runBuckets * 2) {
      for (let i = s; i <= e; i++) {
        outX.push(xValues[i]);
        outY.push(yValues[i]);
      }
      continue;
    }

    // Emit start vertex, min/max per bucket in X order, then end vertex
    outX.push(xValues[s]);
    outY.push(yValues[s]);
    let lastPushedIdx = s;

    for (let b = 0; b < runBuckets; b++) {
      const bStart = s + Math.floor((b * runLen) / runBuckets);
      const bEnd = Math.min(e, s + Math.floor(((b + 1) * runLen) / runBuckets) - 1);
      if (bEnd < bStart) continue;

      let minIdx = bStart;
      let maxIdx = bStart;
      let minVal = yValues[bStart];
      let maxVal = yValues[bStart];

      for (let i = bStart + 1; i <= bEnd; i++) {
        const yv = yValues[i];
        if (yv < minVal) {
          minVal = yv;
          minIdx = i;
        }
        if (yv > maxVal) {
          maxVal = yv;
          maxIdx = i;
        }
      }

      const first = minIdx <= maxIdx ? minIdx : maxIdx;
      const second = minIdx <= maxIdx ? maxIdx : minIdx;

      if (first !== lastPushedIdx) {
        outX.push(xValues[first]);
        outY.push(yValues[first]);
        lastPushedIdx = first;
      }
      if (second !== first && second !== lastPushedIdx) {
        outX.push(xValues[second]);
        outY.push(yValues[second]);
        lastPushedIdx = second;
      }
    }

    if (lastPushedIdx !== e) {
      outX.push(xValues[e]);
      outY.push(yValues[e]);
    }
  }

  return { x: outX, y: outY, wasDecimated: true };
}
