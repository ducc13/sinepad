import {
  cDiv,
  evalPolyDesc,
  expandRootEntries,
  findPolynomialRootsDesc,
  parsePolynomialCoeffList,
  type Cpx,
  type ExpandedComplexRoot,
} from './polynomials';
import type { SignalMetadata } from './types';

export type BodeFreqUnit = 'rad' | 'hz';

export interface BodeCornerMarker {
  omega: number;
  freqDisplay: number;
  kind: 'pole' | 'zero';
  order: 1 | 2;
  zeta?: number;
  isRhp: boolean;
  label: string;
}

export interface BodeConfig {
  id: string;
  name: string;
  bRaw: string;
  aRaw: string;
  omegaMin: number;
  omegaMax: number;
  freqUnit: BodeFreqUnit;
  showAsymptotes: boolean;
  metadata?: SignalMetadata;
}

export interface BodeResult {
  config: BodeConfig;
  numCoeffsDesc: number[];
  denCoeffsDesc: number[];
  expandedZeros: ExpandedComplexRoot[];
  expandedPoles: ExpandedComplexRoot[];
  originOrder: number;
  bodeGainK: number;
  /** Frequency grid in canonical rad/s and display unit (rad/s or Hz) */
  omegaValues: number[];
  freqValues: number[];
  magDb: number[];
  magLinear: number[];
  phaseDeg: number[];
  asympMagDb: number[];
  asympPhaseDeg: number[];
  corners: BodeCornerMarker[];
  dcGainDb: number | null;
  peakMagDb: number;
  peakFreqDisplay: number;
  bandwidth3dBRad: number | null;
  gainCrossoverRad: number | null;
  phaseMarginDeg: number | null;
  phaseCrossoverRad: number | null;
  gainMarginDb: number | null;
  warnings: string[];
  error?: string;
}

export const BODE_PRESETS: BodeConfig[] = [
  {
    id: 'rc-lpf',
    name: '1st-Order RC Lowpass',
    bRaw: '10',
    aRaw: '1, 10',
    omegaMin: 0.1,
    omegaMax: 1000,
    freqUnit: 'rad',
    showAsymptotes: true,
    metadata: {
      title: '1st-Order Lowpass Bode Plot (Corner at ω_c = 10 rad/s)',
      latex: String.raw`H(s) = \frac{10}{s + 10} = \frac{1}{1 + s/10}`,
      whatsHappening:
        'Flat 0 dB passband below ω_c = 10 rad/s transitions to a −20 dB/decade roll-off above corner frequency ω_c, while phase slides smoothly from 0° through −45° (at ω_c) toward −90°.',
      why: 'In decibels, |1 / (1 + jω/ω_c)| = −10·log₁₀(1 + (ω/ω_c)²): for ω ≪ ω_c it approaches 0 dB; for ω ≫ ω_c it drops by 20 dB per 10× jump in frequency.',
      whatToNotice:
        'Compare the dashed straight-line asymptote to the solid curve at ω = 10 rad/s: the exact curve sits −3.01 dB below the corner break (half-power point)!',
      misconception:
        'The straight-line Bode magnitude is an asymptotic approximation—actual −3 dB attenuation already happens right at the break frequency ω_c.',
    },
  },
  {
    id: 'rlc-resonance',
    name: '2nd-Order Resonance',
    bRaw: '100',
    aRaw: '1, 4, 100',
    omegaMin: 0.5,
    omegaMax: 500,
    freqUnit: 'rad',
    showAsymptotes: true,
    metadata: {
      title: 'Underdamped 2nd-Order Resonance (ω_n = 10 rad/s, ζ = 0.2)',
      latex: String.raw`H(s) = \frac{100}{s^2 + 4s + 100} = \frac{1}{1 + 2\zeta(s/\omega_n) + (s/\omega_n)^2}`,
      whatsHappening:
        'With damping ratio ζ = 0.2 (< 1/√2), a +8.1 dB resonant bump appears near ω_n = 10 rad/s before rolling off steeply at −40 dB/decade with a −180° total phase shift.',
      why: 'Two complex-conjugate poles double the high-frequency roll-off slope (−40 dB/dec) and total phase lag (−180°), while low damping shrinks |H(jω)|’s denominator near ω_n.',
      whatToNotice:
        'Change damping coefficient a[1] from 4 toward 20 (ζ = 1) or 0.5 (ζ = 0.025) to watch the resonant spike rise or disappear relative to the flat asymptote!',
      misconception:
        'Straight-line asymptotes ignore ζ completely—real resonant peaks can sit tens of dB higher than the asymptotic corner!',
    },
  },
  {
    id: 'lead-compensator',
    name: 'Lead Compensator',
    bRaw: '5, 10',
    aRaw: '1, 20',
    omegaMin: 0.1,
    omegaMax: 1000,
    freqUnit: 'rad',
    showAsymptotes: true,
    metadata: {
      title: 'Phase-Lead Network: Zero at 2 rad/s, Pole at 20 rad/s',
      latex: String.raw`H(s) = \frac{5(s + 2)}{s + 20} = 0.5\,\frac{1 + s/2}{1 + s/20}`,
      whatsHappening:
        'Placing an LHP zero at ω = 2 rad/s before a pole at ω = 20 rad/s boosts gain from −6 dB to +14 dB and produces a positive phase lead hump centered around √(2·20) ≈ 6.32 rad/s.',
      why: 'Between the zero break (2 rad/s) and pole break (20 rad/s), slopes add (+20 dB/dec) and phase rises above 0° before the pole flattens both back down.',
      whatToNotice:
        'Look at the phase curve peak near ω = 6.32 rad/s (geometric mean of zero and pole corners)—control designers place this phase boost near gain crossover to improve Phase Margin.',
      misconception:
        'Lead compensators do NOT amplify DC—high frequencies receive more gain while DC stays at 20·log₁₀(0.5) ≈ −6.02 dB.',
    },
  },
  {
    id: 'bandpass-2nd',
    name: 'Bandpass (Origin Zero)',
    bRaw: '10, 0',
    aRaw: '1, 2, 100',
    omegaMin: 0.2,
    omegaMax: 500,
    freqUnit: 'rad',
    showAsymptotes: true,
    metadata: {
      title: '2nd-Order Bandpass Filter (Zero at s = 0)',
      latex: String.raw`H(s) = \frac{10s}{s^2 + 2s + 100}`,
      whatsHappening:
        'A zero at s = 0 forces +20 dB/decade low-frequency rise (+90° starting phase) up to the resonant peak at ω_n = 10 rad/s, followed by −20 dB/decade high-frequency roll-off (−90° ending phase).',
      why: 'Every factor s in the numerator starts with +20 dB/dec and +90°, until the conjugate pole pair flips slope by −40 dB/dec (net −20 dB/dec) and phase by −180°.',
      whatToNotice:
        'Notice phase passes right through 0° at the resonant center frequency ω_n = 10 rad/s!',
      misconception:
        'Because of the zero at s = 0, a bandpass filter has 0 DC gain (−∞ dB as ω → 0) rather than flattening at a constant.',
    },
  },
  {
    id: 'rhp-zero',
    name: 'Non-Min Phase (RHP Zero)',
    bRaw: '-1, 10',
    aRaw: '1, 10',
    omegaMin: 0.1,
    omegaMax: 1000,
    freqUnit: 'rad',
    showAsymptotes: true,
    metadata: {
      title: 'Non-Minimum-Phase All-Pass (RHP Zero at s = +10)',
      latex: String.raw`H(s) = \frac{10 - s}{s + 10} = \frac{1 - s/10}{1 + s/10}`,
      whatsHappening:
        'Magnitude |H(jω)| stays identically flat at 0 dB across every frequency, yet phase drops all the way from 0° to −180°!',
      why: 'A right-half-plane zero (1 − jω/10) contributes the exact same +20 dB/dec magnitude slope as an LHP zero, EXCEPT its phase lags by −90° instead of leading by +90°—adding constructively with the pole’s −90° lag!',
      whatToNotice:
        'Compare Lead Compensator / LHP zeros against this RHP zero: identical magnitude asymptotes can hide completely different phase responses.',
      misconception:
        'You CANNOT recover the sign of a zero (LHP vs RHP) from Bode magnitude |H(jω)| alone—only phase reveals non-minimum-phase delays!',
    },
  },
];

export function createDefaultBodeConfig(): BodeConfig {
  return structuredClone(BODE_PRESETS[0]);
}

function fmtFreq(v: number): string {
  return v >= 100 ? v.toFixed(0) : v >= 10 ? Number(v.toFixed(1)).toString() : Number(v.toFixed(2)).toString();
}

export function evaluateBode(config: BodeConfig): BodeResult {
  const emptyError = (error: string): BodeResult => ({
    config,
    numCoeffsDesc: [],
    denCoeffsDesc: [],
    expandedZeros: [],
    expandedPoles: [],
    originOrder: 0,
    bodeGainK: 1,
    omegaValues: [],
    freqValues: [],
    magDb: [],
    magLinear: [],
    phaseDeg: [],
    asympMagDb: [],
    asympPhaseDeg: [],
    corners: [],
    dcGainDb: null,
    peakMagDb: 0,
    peakFreqDisplay: 1,
    bandwidth3dBRad: null,
    gainCrossoverRad: null,
    phaseMarginDeg: null,
    phaseCrossoverRad: null,
    gainMarginDb: null,
    warnings: [],
    error,
  });

  const bParsed = parsePolynomialCoeffList(config.bRaw);
  if (bParsed.error || !bParsed.coeffs) {
    return emptyError(`Numerator B(s): ${bParsed.error ?? 'invalid input'}`);
  }
  const aParsed = parsePolynomialCoeffList(config.aRaw);
  if (aParsed.error || !aParsed.coeffs) {
    return emptyError(`Denominator A(s): ${aParsed.error ?? 'invalid input'}`);
  }

  let b = bParsed.coeffs;
  let a = aParsed.coeffs;
  let bLead = 0;
  while (bLead < b.length - 1 && Math.abs(b[bLead]) < 1e-12) bLead++;
  b = b.slice(bLead);
  let aLead = 0;
  while (aLead < a.length - 1 && Math.abs(a[aLead]) < 1e-12) aLead++;
  a = a.slice(aLead);

  if (Math.abs(a[0]) < 1e-12) {
    return emptyError('Denominator A(s) cannot be identically zero.');
  }
  if (b.every((v) => Math.abs(v) < 1e-12)) {
    return emptyError('Numerator B(s) cannot be identically zero.');
  }

  const warnings: string[] = [];
  if (b.length > a.length) {
    warnings.push(
      'Improper transfer function (numerator degree > denominator degree): gain rises unboundedly as ω → ∞.'
    );
  }

  const zerosRaw = findPolynomialRootsDesc(b, 'zero', false);
  const polesRaw = findPolynomialRootsDesc(a, 'pole', false);
  const expandedZeros = expandRootEntries(zerosRaw);
  const expandedPoles = expandRootEntries(polesRaw);

  if (expandedPoles.some((p) => p.re > 1e-5)) {
    warnings.push(
      'One or more poles lie in the open RHP (Re(s) > 0): for causal operation the system is unstable and H(jω) is an algebraic contour evaluation only.'
    );
  }

  // Exact origin power s^{n0} and Bode DC/low-freq constant K_B = b_trailing / a_trailing
  let nOrigZ = 0;
  let bTrailIdx = b.length - 1;
  while (bTrailIdx > 0 && Math.abs(b[bTrailIdx]) < 1e-12) {
    bTrailIdx--;
    nOrigZ++;
  }
  let nOrigP = 0;
  let aTrailIdx = a.length - 1;
  while (aTrailIdx > 0 && Math.abs(a[aTrailIdx]) < 1e-12) {
    aTrailIdx--;
    nOrigP++;
  }
  const originOrder = nOrigZ - nOrigP;
  const bodeGainK = b[bTrailIdx] / a[aTrailIdx];

  // Collect nonzero asymptotic factors cleanly (real roots vs complex-conjugate pairs)
  interface AsympFactor {
    kind: 'pole' | 'zero';
    order: 1 | 2;
    wc: number;
    signRe: -1 | 1; // -1 for LHP (stable root), +1 for RHP
    zeta?: number;
  }

  const asympFactors: AsympFactor[] = [];
  const corners: BodeCornerMarker[] = [];
  const unitScale = config.freqUnit === 'hz' ? 1 / (2 * Math.PI) : 1;

  const collectFactors = (roots: typeof zerosRaw, kind: 'pole' | 'zero') => {
    for (const r of roots) {
      const mag = Math.hypot(r.re, r.im);
      if (mag <= 1e-6) continue; // handled by originOrder
      if (r.conjugatePair && Math.abs(r.im) > 1e-5) {
        const wc = mag;
        const zeta = -r.re / wc;
        const signRe: -1 | 1 = r.re <= 0 ? -1 : 1;
        asympFactors.push({ kind, order: 2, wc, signRe, zeta });
        corners.push({
          omega: wc,
          freqDisplay: wc * unitScale,
          kind,
          order: 2,
          zeta,
          isRhp: r.re > 1e-5,
          label: `${kind === 'pole' ? 'Pole pair' : 'Zero pair'} ω_n=${fmtFreq(wc * unitScale)} (ζ=${zeta.toFixed(2)})`,
        });
      } else {
        const wc = mag;
        const signRe: -1 | 1 = r.re <= 0 ? -1 : 1;
        asympFactors.push({ kind, order: 1, wc, signRe });
        corners.push({
          omega: wc,
          freqDisplay: wc * unitScale,
          kind,
          order: 1,
          isRhp: r.re > 1e-5,
          label: `${kind === 'pole' ? 'Pole' : 'Zero'} @ ${fmtFreq(wc * unitScale)}${r.re > 1e-5 ? ' (RHP)' : ''}`,
        });
      }
    }
  };
  collectFactors(zerosRaw, 'zero');
  collectFactors(polesRaw, 'pole');
  corners.sort((c1, c2) => c1.omega - c2.omega);

  const wLo = Number.isFinite(config.omegaMin) ? Math.max(1e-4, Math.min(1e3, Math.abs(config.omegaMin))) : 0.1;
  const rawWHi = Number.isFinite(config.omegaMax) ? Math.max(wLo * 10, Math.abs(config.omegaMax)) : 1000;
  const wHi = Math.min(1e6, rawWHi);

  const nFreq = 421;
  const logLo = Math.log10(wLo);
  const logHi = Math.log10(wHi);
  const dLog = (logHi - logLo) / (nFreq - 1);

  const bCpx: Cpx[] = b.map((v) => ({ re: v, im: 0 }));
  const aCpx: Cpx[] = a.map((v) => ({ re: v, im: 0 }));

  const omegaValues = new Array<number>(nFreq);
  const freqValues = new Array<number>(nFreq);
  const magLinear = new Array<number>(nFreq);
  const magDb = new Array<number>(nFreq);
  const phaseDeg = new Array<number>(nFreq);
  const asympMagDb = new Array<number>(nFreq);
  const asympPhaseDeg = new Array<number>(nFreq);

  let peakMagDb = -Infinity;
  let peakFreqDisplay = wLo * unitScale;

  const baseLowPhaseDeg = (bodeGainK < 0 ? -180 : 0) + 90 * originOrder;
  const baseGainDb = 20 * Math.log10(Math.max(1e-12, Math.abs(bodeGainK)));

  for (let k = 0; k < nFreq; k++) {
    const logW = k === nFreq - 1 ? logHi : logLo + k * dLog;
    const w = Math.pow(10, logW);
    omegaValues[k] = w;
    freqValues[k] = w * unitScale;

    const jw: Cpx = { re: 0, im: w };
    const numVal = evalPolyDesc(bCpx, jw);
    const denVal = evalPolyDesc(aCpx, jw);
    const denAbs = Math.hypot(denVal.re, denVal.im);

    if (denAbs < 1e-10) {
      magLinear[k] = NaN;
      magDb[k] = NaN;
      phaseDeg[k] = k > 0 ? phaseDeg[k - 1] : baseLowPhaseDeg;
    } else {
      const hVal = cDiv(numVal, denVal);
      const m = Math.hypot(hVal.re, hVal.im);
      magLinear[k] = m;
      const mDb = 20 * Math.log10(Math.max(m, 1e-12));
      magDb[k] = mDb;
      if (mDb > peakMagDb) {
        peakMagDb = mDb;
        peakFreqDisplay = freqValues[k];
      }

      const rawDeg = (Math.atan2(hVal.im, hVal.re) * 180) / Math.PI;
      if (k === 0) {
        // Align starting sample cleanly with low-frequency quadrant (DC sign + 90*n0)
        const diff = (((rawDeg - baseLowPhaseDeg) % 360) + 540) % 360 - 180;
        phaseDeg[k] = baseLowPhaseDeg + diff;
      } else {
        const prev = phaseDeg[k - 1];
        const diff = (((rawDeg - prev) % 360) + 540) % 360 - 180;
        phaseDeg[k] = prev + diff;
      }
    }

    // Piecewise straight-line Bode asymptote at logW
    let aDb = baseGainDb + 20 * originOrder * logW;
    let aPh = baseLowPhaseDeg;
    for (const f of asympFactors) {
      const signTerm = f.kind === 'zero' ? 1 : -1;
      if (w > f.wc) {
        aDb += signTerm * 20 * f.order * (logW - Math.log10(f.wc));
      }
      // Standard piecewise linear phase ramp over [0.1 * wc, 10 * wc]
      // LHP zero: +45*order deg/dec; RHP zero: -45*order deg/dec
      // LHP pole: -45*order deg/dec; RHP pole: +45*order deg/dec
      const phaseDir = signTerm * (f.signRe === -1 ? 1 : -1);
      const loDec = Math.log10(f.wc) - 1;
      const hiDec = Math.log10(f.wc) + 1;
      if (logW >= hiDec) {
        aPh += phaseDir * 90 * f.order;
      } else if (logW > loDec) {
        aPh += phaseDir * 45 * f.order * (logW - loDec);
      }
    }
    asympMagDb[k] = aDb;
    asympPhaseDeg[k] = aPh;
  }

  const dcGainDb = originOrder === 0 ? baseGainDb : null;

  // Compute -3 dB lowpass bandwidth when DC gain is finite and non-zero
  let bandwidth3dBRad: number | null = null;
  if (dcGainDb !== null) {
    const targetDb = dcGainDb - 3.0103;
    for (let k = 1; k < nFreq; k++) {
      const y0 = magDb[k - 1];
      const y1 = magDb[k];
      if (Number.isFinite(y0) && Number.isFinite(y1) && y0 > targetDb && y1 <= targetDb) {
        const frac = (targetDb - y0) / (y1 - y0);
        const logBw = Math.log10(omegaValues[k - 1]) + frac * (Math.log10(omegaValues[k]) - Math.log10(omegaValues[k - 1]));
        bandwidth3dBRad = Math.pow(10, logBw);
        break;
      }
    }
  }

  // Gain & Phase Margins (loop transfer convention: 0 dB gain crossover / -180 deg phase crossover)
  let gainCrossoverRad: number | null = null;
  let phaseMarginDeg: number | null = null;
  for (let k = 1; k < nFreq; k++) {
    const m0 = magDb[k - 1];
    const m1 = magDb[k];
    if (Number.isFinite(m0) && Number.isFinite(m1) && m0 > 0 && m1 <= 0) {
      const frac = (0 - m0) / (m1 - m0);
      const logW = Math.log10(omegaValues[k - 1]) + frac * (Math.log10(omegaValues[k]) - Math.log10(omegaValues[k - 1]));
      gainCrossoverRad = Math.pow(10, logW);
      const phAtCross = phaseDeg[k - 1] + frac * (phaseDeg[k] - phaseDeg[k - 1]);
      phaseMarginDeg = 180 + phAtCross;
      break;
    }
  }

  let phaseCrossoverRad: number | null = null;
  let gainMarginDb: number | null = null;
  for (let k = 1; k < nFreq; k++) {
    const p0 = phaseDeg[k - 1];
    const p1 = phaseDeg[k];
    if (Number.isFinite(p0) && Number.isFinite(p1) && ((p0 > -180 && p1 <= -180) || (p0 < -180 && p1 >= -180))) {
      const frac = (-180 - p0) / (p1 - p0);
      const logW = Math.log10(omegaValues[k - 1]) + frac * (Math.log10(omegaValues[k]) - Math.log10(omegaValues[k - 1]));
      phaseCrossoverRad = Math.pow(10, logW);
      const magAtCross = magDb[k - 1] + frac * (magDb[k] - magDb[k - 1]);
      gainMarginDb = -magAtCross;
      break;
    }
  }

  return {
    config,
    numCoeffsDesc: b,
    denCoeffsDesc: a,
    expandedZeros,
    expandedPoles,
    originOrder,
    bodeGainK,
    omegaValues,
    freqValues,
    magDb,
    magLinear,
    phaseDeg,
    asympMagDb,
    asympPhaseDeg,
    corners,
    dcGainDb,
    peakMagDb: Number.isFinite(peakMagDb) ? peakMagDb : 0,
    peakFreqDisplay,
    bandwidth3dBRad,
    gainCrossoverRad,
    phaseMarginDeg,
    phaseCrossoverRad,
    gainMarginDb,
    warnings,
  };
}
