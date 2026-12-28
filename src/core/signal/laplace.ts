import { evaluateSignal } from './evaluate';
import {
  C0,
  C1,
  cAdd,
  cDiv,
  cMul,
  cPowInt,
  cScale,
  cSub,
  evalPolyDesc,
  expandRootEntries,
  findPolynomialRootsDesc,
  parsePolynomialCoeffList,
  polyDescFromRoots,
  roundRootCoord,
  solveComplexLinearSystem,
  type ComplexRootEntry,
  type Cpx,
  type ExpandedComplexRoot,
} from './polynomials';
import type { SignalDefinition, SignalMetadata } from './types';

export type LaplaceRootEntry = ComplexRootEntry;
export type ExpandedLaplaceRoot = ExpandedComplexRoot;
export type LaplaceRocMode = 'causal' | 'anticausal' | 'two-sided';

export interface LaplaceConfig {
  id: string;
  name: string;
  gain: number;
  zeros: LaplaceRootEntry[];
  poles: LaplaceRootEntry[];
  rocMode: LaplaceRocMode;
  /** Index i means vertical strip sigmas[i] < Re(s) < sigmas[i + 1] when rocMode === 'two-sided' */
  rocStripIndex: number;
  tMin: number;
  tMax: number;
  omegaMax: number;
  metadata?: SignalMetadata;
}

export interface LaplaceResult {
  config: LaplaceConfig;
  expandedZeros: ExpandedLaplaceRoot[];
  expandedPoles: ExpandedLaplaceRoot[];
  /** Rational coefficients in descending powers of s: H(s) = sum(b[k] s^(M-k)) / sum(a[k] s^(N-k)) */
  numCoeffsDesc: number[];
  denCoeffsDesc: number[];
  rocLeft: number;
  rocRight: number;
  rocLabel: string;
  availableStrips: Array<{ left: number; right: number; label: string }>;
  isJOmegaInRoc: boolean;
  isCausal: boolean;
  isBiboStable: boolean;
  isProper: boolean;
  isAllZeroPoly: boolean;
  /** Weight of symbolic Dirac impulse delta(t) at t = 0 when M === N (direct feedthrough) */
  directDeltaWeight: number;
  /** Distinct pole real parts sorted ascending */
  uniquePoleSigmas: number[];
  /** Imaginary-axis evaluation H(j*omega) over [-omegaMax, omegaMax] */
  omegaValues: number[];
  freqMag: number[];
  freqMagDb: number[];
  freqPhase: number[];
  freqPhaseBreaks: number[];
  /** Inverse Laplace regular part h(t) over [tMin, tMax] */
  tValues: number[];
  hRe: number[];
  hIm: number[];
  hDiscontinuityIndices: number[];
  hIsComplex: boolean;
  peakMag: number;
  peakOmega: number;
  warnings: string[];
}

export const LAPLACE_PRESETS: LaplaceConfig[] = [
  {
    id: 'causal-1st-lpf',
    name: '1st-Order LHP Pole',
    gain: 2,
    zeros: [],
    poles: [{ id: 'p1', re: -2, im: 0, conjugatePair: false }],
    rocMode: 'causal',
    rocStripIndex: 0,
    tMin: -1,
    tMax: 5,
    omegaMax: 12,
    metadata: {
      title: '1st-Order Causal Exponential (LHP Pole at s = −2)',
      latex: String.raw`H(s) = \frac{2}{s + 2} \;\xleftrightarrow{\;\mathcal{L}\;}\; 2\,e^{-2t}\,u(t), \qquad \text{ROC: } \operatorname{Re}(s) > -2`,
      whatsHappening:
        'A single pole in the open left half-plane at s = −2 creates a causal decaying exponential 2·e^(−2t)u(t) whose ROC Re(s) > −2 safely contains the jω-axis.',
      why: 'The pole real part σ = −2 governs the decay rate e^(σt), while evaluating H(s) along Re(s) = 0 yields the Lorentzian CTFT |H(jω)| = 2/√(ω² + 4).',
      whatToNotice:
        'Drag the pole toward Re(s) = 0: decay slows down and the CTFT peak rises; push past Re(s) = 0 into the RHP and causal h(t) blows up exponentially!',
      misconception:
        'A pole at s = +2 does NOT automatically mean an exploding system—switching the ROC to Re(s) < +2 yields a bounded anti-causal left-sided signal −2·e^(2t)u(−t).',
    },
  },
  {
    id: 'underdamped-rlc',
    name: 'Underdamped RLC Pair',
    gain: 5,
    zeros: [],
    poles: [{ id: 'p1', re: -1, im: 2.5, conjugatePair: true }],
    rocMode: 'causal',
    rocStripIndex: 0,
    tMin: -1,
    tMax: 6,
    omegaMax: 12,
    metadata: {
      title: 'Complex-Conjugate LHP Poles → Damped Oscillation',
      latex: String.raw`p_{1,2} = \sigma \pm j\omega_d \;(\sigma = -1,\; \omega_d = 2.5) \;\implies\; h(t) \propto e^{\sigma t}\sin(\omega_d t)\,u(t)`,
      whatsHappening:
        'A conjugate pole pair at −1 ± j2.5 creates a decaying sinusoidal impulse response and a smooth resonant peak in |H(jω)| near ω = 2.5 rad/s.',
      why: 'Real-axis position σ sets exponential decay e^(σt) while vertical offset ω_d sets the ringing frequency in rad/s.',
      whatToNotice:
        'Drag the pole horizontally toward the jω-axis (σ → 0⁻): ringing lasts much longer and the Fig. 2 spectral resonance sharpens sharply!',
      misconception:
        'Complex poles with conjugate partners combine via Euler’s formula to produce purely real time-domain waveforms h(t).',
    },
  },
  {
    id: 'rhp-anticausal',
    name: 'RHP Pole: Causal vs Anti-Causal',
    gain: 1,
    zeros: [],
    poles: [{ id: 'p1', re: 1.2, im: 0, conjugatePair: false }],
    rocMode: 'anticausal',
    rocStripIndex: 0,
    tMin: -5,
    tMax: 3,
    omegaMax: 10,
    metadata: {
      title: 'Right-Half-Plane Pole at s = +1.2 with Left-Sided ROC',
      latex: String.raw`H(s) = \frac{1}{s - 1.2} \implies \begin{cases} \operatorname{Re}(s) > 1.2:\; e^{1.2t}u(t) \text{ (unstable)}\\ \operatorname{Re}(s) < 1.2:\; -e^{1.2t}u(-t) \text{ (BIBO stable)} \end{cases}`,
      whatsHappening:
        'With a pole at s = +1.2 in the right half-plane, the Anti-Causal ROC Re(s) < 1.2 encloses the jω-axis—giving a stable left-sided exponential −e^(1.2t)u(−t).',
      why: 'Algebraic H(s) never uniquely determines h(t) without specifying a vertical ROC strip; BIBO stability holds iff Re(s) = 0 lies inside that strip.',
      whatToNotice:
        'Click the Causal ROC button Re(s) > 1.2: the exact same transfer function flips from bounded left-sided decay to exploding causal growth e^(1.2t)u(t)!',
      misconception:
        'LHP poles are only required for stability when causality is also required.',
    },
  },
  {
    id: 'two-sided-strip',
    name: 'Two-Sided ROC Strip',
    gain: 1,
    zeros: [],
    poles: [
      { id: 'p1', re: -1, im: 0, conjugatePair: false },
      { id: 'p2', re: 1.5, im: 0, conjugatePair: false },
    ],
    rocMode: 'two-sided',
    rocStripIndex: 0,
    tMin: -5,
    tMax: 5,
    omegaMax: 10,
    metadata: {
      title: 'Two-Sided System with Strip ROC (−1 < Re(s) < 1.5)',
      latex: String.raw`\text{ROC: } -1 < \operatorname{Re}(s) < 1.5 \;\ni\; \{j\omega\} \implies \text{BIBO Stable, Non-Causal}`,
      whatsHappening:
        'Poles at s = −1 and s = +1.5 split the s-plane into three vertical regions; choosing the middle strip −1 < Re(s) < 1.5 includes the jω-axis and produces a bounded two-sided impulse response.',
      why: 'The LHP pole (−1) drives the causal t ≥ 0 exponential decay while the RHP pole (+1.5) drives the anti-causal t < 0 decay.',
      whatToNotice:
        'Compare Causal, Anti-Causal, and Two-Sided on these exact two poles: only the middle vertical strip produces a bounded h(t) at both t → −∞ and t → +∞.',
      misconception:
        'A two-sided ROC is bounded by vertical lines Re(s) = σ_left and Re(s) = σ_right—unlike Z-transform ROCs, which are concentric rings.',
    },
  },
  {
    id: 'marginal-oscillator',
    name: 'Marginal jω Oscillator',
    gain: 1,
    zeros: [{ id: 'z1', re: 0, im: 0, conjugatePair: false }],
    poles: [{ id: 'p1', re: 0, im: 2, conjugatePair: true }],
    rocMode: 'causal',
    rocStripIndex: 0,
    tMin: -1,
    tMax: 8,
    omegaMax: 10,
    metadata: {
      title: 'Poles Directly on jω-Axis → Undamped Cosine (Marginal)',
      latex: String.raw`H(s) = \frac{s}{s^2 + 4} \;\xleftrightarrow{\;\mathcal{L}\;}\; \cos(2t)\,u(t), \qquad \text{ROC: } \operatorname{Re}(s) > 0`,
      whatsHappening:
        'A zero at s = 0 paired with conjugate poles right on the imaginary axis at ±j2 yields a sustained causal cosine h(t) = cos(2t)u(t).',
      why: 'Because the ROC Re(s) > 0 only touches Re(s) = 0 at its boundary rather than enclosing it strictly, the system is NOT BIBO stable (driving at ω = 2 causes resonant blow-up ~ t·sin(2t)).',
      whatToNotice:
        'Inspect |H(jω)| in Fig. 2: the denominator vanishes at ω = ±2 rad/s, creating an infinite spectral asymptote spike.',
      misconception:
        'A bounded impulse response (like cos(2t)u(t) or u(t)) does NOT make an LTI system BIBO stable—its L¹ integral ∫|h(t)|dt still diverges!',
    },
  },
  {
    id: 'allpass-1st',
    name: '1st-Order All-Pass',
    gain: 1,
    zeros: [{ id: 'z1', re: 1.5, im: 0, conjugatePair: false }],
    poles: [{ id: 'p1', re: -1.5, im: 0, conjugatePair: false }],
    rocMode: 'causal',
    rocStripIndex: 0,
    tMin: -1,
    tMax: 4,
    omegaMax: 10,
    metadata: {
      title: '1st-Order All-Pass System: Flat |H(jω)| = 1 & Pure Phase',
      latex: String.raw`H(s) = \frac{s - 1.5}{s + 1.5} = 1 - \frac{3}{s + 1.5} \;\leftrightarrow\; \delta(t) - 3\,e^{-1.5t}u(t)`,
      whatsHappening:
        'Reflecting the pole s = −1.5 across the jω-axis to a mirror RHP zero at s = +1.5 keeps |jω − 1.5| = |jω + 1.5| everywhere along the imaginary axis, flattening |H(jω)| = 1.',
      why: 'Because numerator and denominator share equal degree (M = N = 1), polynomial division extracts a direct feedthrough Dirac impulse δ(t) at t = 0 alongside −3·e^(−1.5t)u(t).',
      whatToNotice:
        'Look at Fig. 2 (perfectly flat |H(jω)| = 1 while phase lags from −π to 0 or 0 to −π) and Fig. 3 (symbolic δ(t) arrow at t = 0).',
      misconception:
        'Right-half-plane ZEROS do NOT destabilize a causal system (stability depends only on poles)—but they introduce extra non-minimum-phase lag!',
    },
  },
];

export function createDefaultLaplaceConfig(): LaplaceConfig {
  return structuredClone(LAPLACE_PRESETS[0]);
}

function fmtS(v: number): string {
  return Number(v.toFixed(3)).toString();
}

function binomFloat(n: number, k: number): number {
  if (k <= 0) return 1;
  let res = 1;
  for (let i = 1; i <= k; i++) res = (res * (n - k + i)) / i;
  return res;
}

/** Evaluates H(s) pole–zero placement, ROC strip boundaries, jω slice, and analytic h(t). */
export function evaluateLaplace(config: LaplaceConfig): LaplaceResult {
  const expandedZeros = expandRootEntries(config.zeros);
  const expandedPoles = expandRootEntries(config.poles);
  const warnings: string[] = [];

  const safeGain = Number.isFinite(config.gain) ? config.gain : 1;
  const rawNumC = polyDescFromRoots(expandedZeros).map((c) => cScale(c, safeGain));
  const rawDenC = polyDescFromRoots(expandedPoles);
  const hasUnpairedComplex =
    rawNumC.some((c) => Math.abs(c.im) > 1e-6) || rawDenC.some((c) => Math.abs(c.im) > 1e-6);
  if (hasUnpairedComplex) {
    warnings.push(
      'Unpaired complex pole/zero detected — real-coefficient B(s)/A(s) display omits imaginary parts; enable conjugate pairs for real impulse responses.'
    );
  }
  const numCoeffsDesc = rawNumC.map((c) => c.re);
  const denCoeffsDesc = rawDenC.map((c) => c.re);
  const isAllZeroPoly = expandedPoles.length === 0;
  const isProper = expandedZeros.length <= expandedPoles.length;

  // Unique real parts sorted ascending
  const sortedSigmas = [...expandedPoles].map((p) => p.re).sort((a, b) => a - b);
  const uniquePoleSigmas: number[] = [];
  for (const s of sortedSigmas) {
    if (uniquePoleSigmas.length === 0 || Math.abs(s - uniquePoleSigmas[uniquePoleSigmas.length - 1]) > 1e-4) {
      uniquePoleSigmas.push(s);
    }
  }

  const availableStrips: Array<{ left: number; right: number; label: string }> = [];
  for (let i = 0; i + 1 < uniquePoleSigmas.length; i++) {
    availableStrips.push({
      left: uniquePoleSigmas[i],
      right: uniquePoleSigmas[i + 1],
      label: `${fmtS(uniquePoleSigmas[i])} < Re(s) < ${fmtS(uniquePoleSigmas[i + 1])}`,
    });
  }

  let rocLeft = -Infinity;
  let rocRight = Infinity;
  let effectiveMode: LaplaceRocMode = config.rocMode;
  if (effectiveMode === 'two-sided' && availableStrips.length === 0) {
    effectiveMode = 'causal';
    warnings.push(
      'A two-sided vertical strip ROC requires at least two distinct pole real parts σ; showing Causal ROC instead.'
    );
  }

  if (effectiveMode === 'causal') {
    rocLeft = uniquePoleSigmas.length > 0 ? uniquePoleSigmas[uniquePoleSigmas.length - 1] : -Infinity;
    rocRight = Infinity;
  } else if (effectiveMode === 'anticausal') {
    rocLeft = -Infinity;
    rocRight = uniquePoleSigmas.length > 0 ? uniquePoleSigmas[0] : Infinity;
  } else {
    const idx = Math.max(0, Math.min(availableStrips.length - 1, config.rocStripIndex));
    rocLeft = availableStrips[idx].left;
    rocRight = availableStrips[idx].right;
  }

  const rocLabel =
    rocLeft === -Infinity && rocRight === Infinity
      ? 'Entire s-plane'
      : rocRight === Infinity
        ? `Re(s) > ${fmtS(rocLeft)}`
        : rocLeft === -Infinity
          ? `Re(s) < ${fmtS(rocRight)}`
          : `${fmtS(rocLeft)} < Re(s) < ${fmtS(rocRight)}`;

  const isJOmegaInRoc = rocLeft < -1e-6 && rocRight > 1e-6;
  const isCausal = effectiveMode === 'causal' || isAllZeroPoly;
  const isBiboStable = isJOmegaInRoc && isProper;

  if (!isProper) {
    warnings.push(
      'Improper transfer function (zero count > pole count): contains derivative terms δ⁽ᵏ⁾(t) and is NOT BIBO stable.'
    );
  }
  if (!isJOmegaInRoc) {
    const onBoundary = Math.abs(rocLeft) <= 1e-3 || Math.abs(rocRight) <= 1e-3;
    warnings.push(
      onBoundary
        ? 'A pole sits directly on Re(s) = 0 (the jω-axis) — system is NOT BIBO stable (marginally unstable / oscillatory).'
        : 'The imaginary axis Re(s) = 0 lies outside the active ROC — system is NOT BIBO stable and H(jω) is algebraic only.'
    );
  }

  // ---- Evaluate H(j*omega) along the imaginary axis ----
  const wLim = Number.isFinite(config.omegaMax) ? Math.max(1, Math.min(200, Math.abs(config.omegaMax))) : 12;
  const nFreq = 501;
  const omegaValues = new Array<number>(nFreq);
  const freqMag = new Array<number>(nFreq);
  const freqMagDb = new Array<number>(nFreq);
  const freqPhase = new Array<number>(nFreq);
  const freqPhaseBreaks: number[] = [];
  const freqRe = new Array<number>(nFreq);
  const freqIm = new Array<number>(nFreq);
  const dW = (2 * wLim) / (nFreq - 1);

  let peakMag = 0;
  let peakOmega = 0;

  for (let k = 0; k < nFreq; k++) {
    const w = k === nFreq - 1 ? wLim : -wLim + k * dW;
    omegaValues[k] = w;
    const jw: Cpx = { re: 0, im: w };
    let num: Cpx = { re: safeGain, im: 0 };
    for (const z of expandedZeros) {
      num = cMul(num, cSub(jw, { re: z.re, im: z.im }));
    }
    let den: Cpx = C1;
    let onPole = false;
    for (const p of expandedPoles) {
      const fac = cSub(jw, { re: p.re, im: p.im });
      if (Math.hypot(fac.re, fac.im) < 1e-8) {
        onPole = true;
        break;
      }
      den = cMul(den, fac);
    }
    if (onPole) {
      freqRe[k] = NaN;
      freqIm[k] = NaN;
      freqMag[k] = NaN;
      continue;
    }
    const val = cDiv(num, den);
    freqRe[k] = val.re;
    freqIm[k] = val.im;
    const m = Math.hypot(val.re, val.im);
    freqMag[k] = m;
    if (Number.isFinite(m) && m > peakMag) {
      peakMag = m;
      peakOmega = w;
    }
  }

  const refFloor = Math.max(1e-12, peakMag * 1e-5);
  const magFloor = Math.max(1e-6, peakMag * 5e-4);
  for (let k = 0; k < nFreq; k++) {
    const m = freqMag[k];
    freqMagDb[k] = Number.isFinite(m) ? 20 * Math.log10(Math.max(m, refFloor)) : NaN;
    if (!Number.isFinite(m) || m < magFloor) {
      freqPhase[k] = NaN;
      continue;
    }
    const cleanIm = Math.abs(freqIm[k]) <= Math.max(1e-9, m * 1e-6) ? 0 : freqIm[k];
    const cleanRe = Math.abs(freqRe[k]) <= Math.max(1e-9, m * 1e-6) ? 0 : freqRe[k];
    const ph = Math.atan2(cleanIm, cleanRe);
    freqPhase[k] = ph;
    if (k > 0 && Number.isFinite(freqPhase[k - 1]) && Math.abs(ph - freqPhase[k - 1]) > 1.45 * Math.PI) {
      freqPhaseBreaks.push(k);
    }
  }

  // ---- Analytic Inverse Laplace h(t) via Long Division + Partial Fractions ----
  const rawTMin = Number.isFinite(config.tMin) ? config.tMin : -1;
  const rawTMax = Number.isFinite(config.tMax) ? config.tMax : 5;
  const tLo = Math.min(rawTMin, rawTMax);
  const tHi = Math.max(rawTMin, rawTMax) <= tLo ? tLo + 4 : Math.max(rawTMin, rawTMax);
  const count = 481;
  const dt = (tHi - tLo) / (count - 1);
  const tValues = new Array<number>(count);
  const hRe = new Array<number>(count).fill(0);
  const hIm = new Array<number>(count).fill(0);
  for (let i = 0; i < count; i++) {
    tValues[i] = i === count - 1 ? tHi : tLo + i * dt;
  }

  let directDeltaWeight = 0;
  const M = rawNumC.length - 1;
  const N = rawDenC.length - 1;

  if (N === 0) {
    // Polynomial only: H(s) = gain * prod(s - z_i); constant gives directDeltaWeight * delta(t)
    if (M === 0) {
      directDeltaWeight = safeGain;
    } else {
      warnings.push('Derivative terms s^k (k ≥ 1) produce distributional impulse derivatives δ⁽ᵏ⁾(t) omitted from the finite plot.');
    }
  } else {
    // Long division B(s)/A(s) = Q(s) + R(s)/A(s) in descending powers of s
    const rem = rawNumC.map((c) => ({ ...c }));
    const degDiff = M - N;
    const quotient = degDiff >= 0 ? new Array<Cpx>(degDiff + 1).fill(C0) : [];

    for (let qIdx = 0; qIdx <= degDiff; qIdx++) {
      const factor = cDiv(rem[qIdx], rawDenC[0]);
      quotient[qIdx] = factor;
      for (let d = 0; d <= N; d++) {
        rem[qIdx + d] = cSub(rem[qIdx + d], cMul(factor, rawDenC[d]));
      }
    }

    if (degDiff === 0 && quotient.length === 1) {
      directDeltaWeight = Math.abs(quotient[0].re) < 1e-10 ? 0 : quotient[0].re;
    } else if (degDiff > 0) {
      directDeltaWeight = Math.abs(quotient[quotient.length - 1].re) < 1e-10 ? 0 : quotient[quotient.length - 1].re;
      warnings.push(
        `Highest numerator power s^${M} exceeds denominator s^${N}; impulse derivatives δ⁽¹⁾…δ⁽${degDiff}⁾(t) are omitted.`
      );
    }

    // Reduced strictly-proper remainder R(s) has degree <= N - 1 (last N coeffs of rem)
    const remDesc = rem.slice(Math.max(0, degDiff + 1));

    // Cluster poles within 1e-4 to handle repeated multiplicity cleanly
    const poleGroups: Array<{ pole: Cpx; mult: number }> = [];
    for (const p of expandedPoles) {
      const existing = poleGroups.find((g) => Math.hypot(g.pole.re - p.re, g.pole.im - p.im) < 1e-4);
      if (existing) existing.mult += 1;
      else poleGroups.push({ pole: { re: p.re, im: p.im }, mult: 1 });
    }

    const basisCols: Array<{ pole: Cpx; mult: number; isRightSided: boolean }> = [];
    for (const g of poleGroups) {
      const isRightSided = g.pole.re <= rocLeft + 1e-6;
      for (let m = 1; m <= g.mult; m++) {
        basisCols.push({ pole: g.pole, mult: m, isRightSided });
      }
    }

    let pfCoeffs: Cpx[] | null = null;
    if (basisCols.length === N && N > 0) {
      const maxPoleMag = Math.max(1, ...poleGroups.map((g) => Math.hypot(g.pole.re, g.pole.im)));
      const probeR = maxPoleMag + 1.75;
      const mat: Cpx[][] = [];
      const rhs: Cpx[] = [];
      for (let r = 0; r < N; r++) {
        const theta = (2 * Math.PI * r) / N + 0.137;
        const sProbe: Cpx = { re: probeR * Math.cos(theta), im: probeR * Math.sin(theta) };
        const rVal = evalPolyDesc(remDesc, sProbe);
        const aVal = evalPolyDesc(rawDenC, sProbe);
        rhs.push(cDiv(rVal, aVal));
        const row: Cpx[] = [];
        for (const col of basisCols) {
          const factor = cSub(sProbe, col.pole);
          row.push(cDiv(C1, cPowInt(factor, col.mult)));
        }
        mat.push(row);
      }
      pfCoeffs = solveComplexLinearSystem(mat, rhs);
    }

    const fact = (k: number): number => {
      let f = 1;
      for (let i = 2; i <= k; i++) f *= i;
      return f;
    };

    const evalSidesAt = (t: number, rightActive: boolean, leftActive: boolean): Cpx => {
      if (!pfCoeffs) return C0;
      let acc = C0;
      for (let b = 0; b < basisCols.length; b++) {
        const coeff = pfCoeffs[b];
        const { pole, mult, isRightSided } = basisCols[b];
        if (isRightSided && !rightActive) continue;
        if (!isRightSided && !leftActive) continue;
        const sign = isRightSided ? 1 : -1;
        const expArgRe = Math.max(-700, Math.min(700, pole.re * t));
        const expMag = Math.exp(expArgRe);
        const phase = pole.im * t;
        const expVal: Cpx = { re: expMag * Math.cos(phase), im: expMag * Math.sin(phase) };
        const tPow = mult === 1 ? 1 : Math.pow(t, mult - 1) / fact(mult - 1);
        const term = cScale(cMul(coeff, expVal), sign * tPow);
        acc = cAdd(acc, term);
      }
      return acc;
    };

    for (let i = 0; i < count; i++) {
      const t = tValues[i];
      let val: Cpx;
      if (Math.abs(t) <= 1e-9) {
        // CT u(0) = 0.5 convention: average right & left limits cleanly
        const rLim = evalSidesAt(0, true, false);
        const lLim = evalSidesAt(0, false, true);
        val = { re: 0.5 * (rLim.re + lLim.re), im: 0.5 * (rLim.im + lLim.im) };
      } else if (t > 0) {
        val = evalSidesAt(t, true, false);
      } else {
        val = evalSidesAt(t, false, true);
      }
      hRe[i] = Math.abs(val.re) < 1e-11 ? 0 : val.re;
      hIm[i] = Math.abs(val.im) < 1e-11 ? 0 : val.im;
    }
  }

  // Detect jump discontinuities (especially at t = 0 when h(0+) != h(0-))
  const hDiscontinuityIndices: number[] = [];
  for (let i = 1; i < count; i++) {
    const crossedZero =
      (tValues[i - 1] < -1e-9 && tValues[i] > 1e-9) ||
      (Math.abs(tValues[i]) <= 1e-9 && Math.abs(hRe[i] - hRe[i - 1]) > 1e-3) ||
      (Math.abs(tValues[i - 1]) <= 1e-9 && Math.abs(hRe[i] - hRe[i - 1]) > 1e-3);
    if (crossedZero && Math.hypot(hRe[i] - hRe[i - 1], hIm[i] - hIm[i - 1]) > 1e-3) {
      hDiscontinuityIndices.push(i);
    }
  }

  let hIsComplex = false;
  for (let i = 0; i < count; i++) {
    if (Math.abs(hIm[i]) > 1e-7) {
      hIsComplex = true;
      break;
    }
  }

  void binomFloat;

  return {
    config,
    expandedZeros,
    expandedPoles,
    numCoeffsDesc,
    denCoeffsDesc,
    rocLeft,
    rocRight,
    rocLabel,
    availableStrips,
    isJOmegaInRoc,
    isCausal,
    isBiboStable,
    isProper,
    isAllZeroPoly,
    directDeltaWeight,
    uniquePoleSigmas,
    omegaValues,
    freqMag,
    freqMagDb,
    freqPhase,
    freqPhaseBreaks,
    tValues,
    hRe,
    hIm,
    hDiscontinuityIndices,
    hIsComplex,
    peakMag,
    peakOmega,
    warnings,
  };
}

/**
 * Fits 0th/1st/2nd-order causal CT Playground expressions (e.g. exp(-a*t)*cos(2*pi*f*t)*u(t))
 * into an s-plane rational transfer function H(s). Returns null when non-rational or unsupported.
 */
export function trySignalToLaplace(
  sig: SignalDefinition
): { config: LaplaceConfig; summary: string } | null {
  if (sig.domain !== 'ct') return null;

  // Sample strictly after t = 0 so u(0) = 0.5 does not distort h(0+)
  const dt = 0.04;
  const nPts = 28;
  const res = evaluateSignal({
    ...sig,
    tMin: 1e-4,
    tMax: 1e-4 + (nPts - 1) * dt,
    numSamples: nPts,
  });

  if (res.error || res.isComplex || res.re.length !== nPts) return null;

  // Check pre-t=0 causality on [-1.5, -0.05]
  const preRes = evaluateSignal({
    ...sig,
    tMin: -1.5,
    tMax: -0.05,
    numSamples: 20,
  });
  if (preRes.error || preRes.isComplex) return null;

  const h = res.re;
  let maxAbs = 0;
  for (const v of h) {
    if (!Number.isFinite(v)) return null;
    maxAbs = Math.max(maxAbs, Math.abs(v));
  }
  if (maxAbs < 1e-8) return null;

  const preMax = Math.max(...preRes.re.map((v) => Math.abs(v)));
  const isCausalInput = preMax < 1e-5 * maxAbs;

  if (!isCausalInput) return null;

  // 1st-order causal: gain * exp(p*t) * u(t) -> gain / (s - p)
  if (Math.abs(h[0]) > 1e-6 * maxAbs && Math.abs(h[1]) > 1e-6 * maxAbs) {
    const ratio = h[1] / h[0];
    if (ratio > 1e-6 && ratio < 20) {
      const pRe = roundRootCoord(Math.log(ratio) / dt);
      let ok = true;
      for (let k = 0; k < nPts; k++) {
        const pred = h[0] * Math.exp(pRe * k * dt);
        if (Math.abs(h[k] - pred) > 1e-3 * Math.max(maxAbs, Math.abs(pred))) {
          ok = false;
          break;
        }
      }
      if (ok && Math.abs(pRe) <= 15) {
        const gain = roundRootCoord(h[0]);
        return {
          config: {
            id: 'from-playground-lp',
            name: sig.name || 'From Playground',
            gain,
            zeros: [],
            poles: [{ id: 'p1', re: pRe, im: 0, conjugatePair: false }],
            rocMode: 'causal',
            rocStripIndex: 0,
            tMin: -1,
            tMax: 5,
            omegaMax: 12,
          },
          summary: `1st-order pole at s = ${pRe} (ROC Re(s) > ${pRe})`,
        };
      }
    }
  }

  // 2nd-order sampled recurrence h[k] + a1*h[k-1] + a2*h[k-2] = 0 -> s-poles via ln(z)/dt
  const det = h[1] * h[1] - h[0] * h[2];
  if (Math.abs(det) > 1e-9 * maxAbs * maxAbs) {
    const a1 = (h[0] * h[3] - h[1] * h[2]) / det;
    const a2 = (h[2] * h[2] - h[1] * h[3]) / det;
    if (Number.isFinite(a1) && Number.isFinite(a2) && a2 > 1e-6 && a2 < 10) {
      let ok = true;
      for (let k = 2; k < nPts; k++) {
        const residual = h[k] + a1 * h[k - 1] + a2 * h[k - 2];
        const scale = Math.max(maxAbs, Math.abs(a1 * h[k - 1]) + Math.abs(a2 * h[k - 2]));
        if (Math.abs(residual) > 2e-3 * scale) {
          ok = false;
          break;
        }
      }
      if (ok) {
        // z^2 + a1 z + a2 = 0 -> z = -a1/2 +- sqrt((a1/2)^2 - a2)
        const disc = a1 * a1 - 4 * a2;
        if (disc < -1e-7) {
          const zRe = -a1 / 2;
          const zIm = Math.sqrt(-disc) / 2;
          const r = Math.hypot(zRe, zIm);
          const theta = Math.atan2(zIm, zRe);
          const sigma = roundRootCoord(Math.log(r) / dt);
          const wd = roundRootCoord(theta / dt);
          const hSlope0 = (-3 * h[0] + 4 * h[1] - h[2]) / (2 * dt);
          // Pure damped sine (h(0+) ≈ 0): H(s) = gain / ((s - sigma)^2 + wd^2) with h'(0+) = gain
          if (Math.abs(h[0]) <= 2e-2 * maxAbs && Math.abs(hSlope0) > 1e-5 * maxAbs) {
            return {
              config: {
                id: 'from-playground-lp',
                name: sig.name || 'From Playground',
                gain: roundRootCoord(hSlope0),
                zeros: [],
                poles: [{ id: 'p1', re: sigma, im: wd, conjugatePair: true }],
                rocMode: 'causal',
                rocStripIndex: 0,
                tMin: -1,
                tMax: 6,
                omegaMax: Math.max(12, Math.ceil(wd * 2)),
              },
              summary: `conjugate poles at s = ${sigma} ± j${wd} (ROC Re(s) > ${sigma})`,
            };
          }
          // Damped cosine + sin mix: H(s) = K * (s - z0) / ((s - sigma)^2 + wd^2)
          const gain = roundRootCoord(h[0]);
          const kVal = h[0];
          const b0 = hSlope0 - 2 * sigma * kVal;
          const z0 = Math.abs(kVal) > 1e-8 ? roundRootCoord(-b0 / kVal) : 0;
          const hasZero = Math.abs(z0) < 50;
          return {
            config: {
              id: 'from-playground-lp',
              name: sig.name || 'From Playground',
              gain,
              zeros: hasZero ? [{ id: 'z1', re: z0, im: 0, conjugatePair: false }] : [],
              poles: [{ id: 'p1', re: sigma, im: wd, conjugatePair: true }],
              rocMode: 'causal',
              rocStripIndex: 0,
              tMin: -1,
              tMax: 6,
              omegaMax: Math.max(12, Math.ceil(wd * 2)),
            },
            summary: `conjugate poles at s = ${sigma} ± j${wd} (ROC Re(s) > ${sigma})`,
          };
        }
      }
    }
  }

  return null;
}

/** Parses descending B(s)/A(s) polynomial coefficients into LaplaceConfig. */
export function polyCoeffsToLaplace(opts: {
  bRaw: string;
  aRaw: string;
  rocMode: LaplaceRocMode;
  rocStripIndex: number;
  tMin: number;
  tMax: number;
  omegaMax: number;
}): { config?: LaplaceConfig; error?: string } {
  const bParsed = parsePolynomialCoeffList(opts.bRaw);
  if (bParsed.error || !bParsed.coeffs) {
    return { error: `Numerator b: ${bParsed.error ?? 'invalid input'}` };
  }
  const aParsed = parsePolynomialCoeffList(opts.aRaw);
  if (aParsed.error || !aParsed.coeffs) {
    return { error: `Denominator a: ${aParsed.error ?? 'invalid input'}` };
  }

  const b = bParsed.coeffs;
  const a = aParsed.coeffs;
  if (Math.abs(a[0]) < 1e-12) {
    return { error: 'Leading denominator coefficient must be non-zero.' };
  }
  if (b.every((v) => Math.abs(v) < 1e-12)) {
    return { error: 'Numerator cannot be identically zero.' };
  }

  let leadB = 0;
  while (leadB < b.length - 1 && Math.abs(b[leadB]) < 1e-12) leadB++;
  const bClean = b.slice(leadB);

  const gain = Number((bClean[0] / a[0]).toFixed(5));
  const zeros = findPolynomialRootsDesc(bClean, 'zero', false);
  const poles = findPolynomialRootsDesc(a, 'pole', false);

  return {
    config: {
      id: 'from-coeffs-lp',
      name: 'Custom B(s)/A(s)',
      gain,
      zeros,
      poles,
      rocMode: opts.rocMode,
      rocStripIndex: opts.rocStripIndex,
      tMin: opts.tMin,
      tMax: opts.tMax,
      omegaMax: opts.omegaMax,
    },
  };
}
