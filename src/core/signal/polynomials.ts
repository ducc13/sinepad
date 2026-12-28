/**
 * Shared complex-arithmetic, polynomial coefficient parsing, and Durand–Kerner root finding
 * helpers used by Z-Transform, Laplace Transform, and Bode modules.
 */

export interface Cpx {
  re: number;
  im: number;
}

export interface ComplexRootEntry {
  id: string;
  re: number;
  im: number;
  conjugatePair: boolean;
}

export interface ExpandedComplexRoot {
  id: string;
  re: number;
  im: number;
  mag: number;
}

export const C0: Cpx = { re: 0, im: 0 };
export const C1: Cpx = { re: 1, im: 0 };

export function cAdd(a: Cpx, b: Cpx): Cpx {
  return { re: a.re + b.re, im: a.im + b.im };
}

export function cSub(a: Cpx, b: Cpx): Cpx {
  return { re: a.re - b.re, im: a.im - b.im };
}

export function cMul(a: Cpx, b: Cpx): Cpx {
  return { re: a.re * b.re - a.im * b.im, im: a.re * b.im + a.im * b.re };
}

export function cScale(a: Cpx, s: number): Cpx {
  return { re: a.re * s, im: a.im * s };
}

export function cDiv(a: Cpx, b: Cpx): Cpx {
  const denom = b.re * b.re + b.im * b.im;
  if (denom < 1e-28) return { re: NaN, im: NaN };
  return {
    re: (a.re * b.re + a.im * b.im) / denom,
    im: (a.im * b.re - a.re * b.im) / denom,
  };
}

export function cPowInt(z: Cpx, n: number): Cpx {
  if (n === 0) return C1;
  if (n < 0) return cPowInt(cDiv(C1, z), -n);
  let res = C1;
  let base = z;
  let exp = n;
  while (exp > 0) {
    if (exp & 1) res = cMul(res, base);
    exp >>= 1;
    if (exp > 0) base = cMul(base, base);
  }
  return res;
}

export function evalPolyAsc(coeffs: Cpx[], w: Cpx): Cpx {
  let acc = C0;
  let pow = C1;
  for (const c of coeffs) {
    acc = cAdd(acc, cMul(c, pow));
    pow = cMul(pow, w);
  }
  return acc;
}

export function evalPolyDesc(coeffs: Cpx[], s: Cpx): Cpx {
  let acc = C0;
  for (const c of coeffs) {
    acc = cAdd(cMul(acc, s), c);
  }
  return acc;
}

/** Expand root entries (accounting for conjugate symmetry when Im != 0). */
export function expandRootEntries(entries: ComplexRootEntry[]): ExpandedComplexRoot[] {
  const out: ExpandedComplexRoot[] = [];
  for (const r of entries) {
    const mag = Math.hypot(r.re, r.im);
    out.push({ id: r.id, re: r.re, im: r.im, mag });
    if (r.conjugatePair && Math.abs(r.im) > 1e-6) {
      out.push({ id: `${r.id}-conj`, re: r.re, im: -r.im, mag });
    }
  }
  return out;
}

/** Multiply out prod(s - r_i) into descending powers c[0]*s^K + c[1]*s^(K-1) + ... + c[K]. */
export function polyDescFromRoots(roots: Array<{ re: number; im: number }>): Cpx[] {
  let coeffs: Cpx[] = [C1];
  for (const r of roots) {
    const next = new Array<Cpx>(coeffs.length + 1).fill(C0);
    const negR: Cpx = { re: -r.re, im: -r.im };
    for (let i = 0; i < coeffs.length; i++) {
      next[i] = cAdd(next[i], coeffs[i]); // * s
      next[i + 1] = cAdd(next[i + 1], cMul(coeffs[i], negR)); // * (-r)
    }
    coeffs = next;
  }
  return coeffs;
}

/** Gaussian elimination solve of N x N complex linear system M * x = rhs with partial pivoting. */
export function solveComplexLinearSystem(mat: Cpx[][], rhs: Cpx[]): Cpx[] | null {
  const n = rhs.length;
  if (n === 0) return [];
  const a = mat.map((row) => row.map((v) => ({ ...v })));
  const b = rhs.map((v) => ({ ...v }));

  for (let col = 0; col < n; col++) {
    let pivotRow = col;
    let pivotAbs = Math.hypot(a[col][col].re, a[col][col].im);
    for (let r = col + 1; r < n; r++) {
      const cand = Math.hypot(a[r][col].re, a[r][col].im);
      if (cand > pivotAbs) {
        pivotAbs = cand;
        pivotRow = r;
      }
    }
    if (pivotAbs < 1e-13) return null;

    if (pivotRow !== col) {
      [a[col], a[pivotRow]] = [a[pivotRow], a[col]];
      [b[col], b[pivotRow]] = [b[pivotRow], b[col]];
    }

    const diag = a[col][col];
    for (let c = col; c < n; c++) a[col][c] = cDiv(a[col][c], diag);
    b[col] = cDiv(b[col], diag);

    for (let r = 0; r < n; r++) {
      if (r === col) continue;
      const factor = a[r][col];
      if (Math.hypot(factor.re, factor.im) < 1e-15) continue;
      for (let c = col; c < n; c++) {
        a[r][c] = cSub(a[r][c], cMul(factor, a[col][c]));
      }
      b[r] = cSub(b[r], cMul(factor, b[col]));
    }
  }
  return b;
}

export function roundRootCoord(v: number): number {
  const clean = Math.abs(v) < 1e-9 ? 0 : v;
  return Number(clean.toFixed(4));
}

/** Parses comma- or whitespace-separated finite polynomial coefficients (e.g. "1, 2, 5"). */
export function parsePolynomialCoeffList(raw: string): { coeffs?: number[]; error?: string } {
  const cleaned = raw.replace(/[[\]()]/g, ' ').trim();
  if (!cleaned) {
    return { error: 'Enter comma- or space-separated numbers (e.g. 1, 2, 5).' };
  }
  const tokens = cleaned.split(/[\s,;]+/).filter(Boolean);
  if (tokens.length > 9) {
    return { error: 'Up to 9 coefficients (8th-order polynomial) are supported.' };
  }
  const coeffs: number[] = [];
  for (const tok of tokens) {
    const val = Number(tok);
    if (!Number.isFinite(val)) {
      return { error: `Invalid number "${tok}".` };
    }
    coeffs.push(val);
  }
  return { coeffs };
}

/**
 * Finds all roots of c[0]*x^K + c[1]*x^(K-1) + ... + c[K] = 0 via Durand–Kerner.
 * When `trimTrailingZeros` is true (useful for z^-1 polynomials), trailing zero roots are stripped;
 * when false (for continuous s-domain polynomials), exact origin roots s = 0 are preserved.
 */
export function findPolynomialRootsDesc(
  coeffs: number[],
  kind: 'pole' | 'zero',
  trimTrailingZeros = true
): ComplexRootEntry[] {
  let effectiveCoeffs = [...coeffs];
  let leadingZeroIdx = 0;
  while (leadingZeroIdx < effectiveCoeffs.length - 1 && Math.abs(effectiveCoeffs[leadingZeroIdx]) < 1e-12) {
    leadingZeroIdx++;
  }
  if (leadingZeroIdx > 0) effectiveCoeffs = effectiveCoeffs.slice(leadingZeroIdx);

  if (Math.abs(effectiveCoeffs[0]) < 1e-12) return [];

  let zeroRootCount = 0;
  let end = effectiveCoeffs.length - 1;
  while (end > 0 && Math.abs(effectiveCoeffs[end]) < 1e-12) {
    end--;
    zeroRootCount++;
  }

  const tag = kind === 'pole' ? 'pc' : 'zc';
  let seq = 1;
  const out: ComplexRootEntry[] = [];

  if (!trimTrailingZeros) {
    for (let z = 0; z < zeroRootCount; z++) {
      out.push({ id: `${tag}-${seq++}`, re: 0, im: 0, conjugatePair: false });
    }
  }

  const deg = end;
  if (deg <= 0) return out;

  const monic = effectiveCoeffs.slice(0, deg + 1).map((v) => v / effectiveCoeffs[0]);

  if (deg === 1) {
    out.push({
      id: `${tag}-${seq++}`,
      re: roundRootCoord(-monic[1]),
      im: 0,
      conjugatePair: false,
    });
    return out;
  }

  let radiusBound = 1;
  for (let i = 1; i < monic.length; i++) {
    radiusBound = Math.max(radiusBound, Math.pow(Math.abs(monic[i]) + 0.25, 1 / i));
  }
  const rInit = Math.min(4.5, Math.max(0.45, radiusBound * 0.7));
  const roots: Cpx[] = Array.from({ length: deg }, (_, k) => {
    const ang = (2 * Math.PI * k) / deg + 0.193;
    return { re: rInit * Math.cos(ang), im: rInit * Math.sin(ang) };
  });

  const evalMonic = (z: Cpx): Cpx => {
    let acc: Cpx = { re: 1, im: 0 };
    for (let i = 1; i < monic.length; i++) {
      acc = cAdd(cMul(acc, z), { re: monic[i], im: 0 });
    }
    return acc;
  };

  for (let iter = 0; iter < 240; iter++) {
    let maxStep = 0;
    for (let i = 0; i < deg; i++) {
      let denom: Cpx = { re: 1, im: 0 };
      for (let j = 0; j < deg; j++) {
        if (i === j) continue;
        denom = cMul(denom, cSub(roots[i], roots[j]));
      }
      const step = cDiv(evalMonic(roots[i]), denom);
      if (!Number.isFinite(step.re) || !Number.isFinite(step.im)) continue;
      roots[i] = cSub(roots[i], step);
      maxStep = Math.max(maxStep, Math.hypot(step.re, step.im));
    }
    if (maxStep < 1e-12) break;
  }

  const used = new Array<boolean>(deg).fill(false);
  for (let i = 0; i < deg; i++) {
    if (used[i]) continue;
    const ri = roots[i];
    if (Math.abs(ri.im) < 5e-4) {
      used[i] = true;
      out.push({
        id: `${tag}-${seq++}`,
        re: roundRootCoord(ri.re),
        im: 0,
        conjugatePair: false,
      });
      continue;
    }

    let bestJ = -1;
    let bestDist = Infinity;
    for (let j = i + 1; j < deg; j++) {
      if (used[j]) continue;
      const dist = Math.hypot(roots[j].re - ri.re, roots[j].im + ri.im);
      if (dist < bestDist) {
        bestDist = dist;
        bestJ = j;
      }
    }

    if (bestJ !== -1 && bestDist < 1e-2) {
      used[i] = true;
      used[bestJ] = true;
      out.push({
        id: `${tag}-${seq++}`,
        re: roundRootCoord((ri.re + roots[bestJ].re) / 2),
        im: roundRootCoord(Math.abs(ri.im - roots[bestJ].im) / 2),
        conjugatePair: true,
      });
    } else {
      used[i] = true;
      out.push({
        id: `${tag}-${seq++}`,
        re: roundRootCoord(ri.re),
        im: roundRootCoord(ri.im),
        conjugatePair: false,
      });
    }
  }

  return out;
}
