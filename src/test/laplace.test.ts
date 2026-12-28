import { describe, expect, it } from 'vitest';
import { SIGNAL_PRESETS } from '../core/signal/presets';
import { decodeLaplaceFromQuery, encodeLaplaceToQuery } from '../core/signal/urlCodec';
import {
  LAPLACE_PRESETS,
  createDefaultLaplaceConfig,
  evaluateLaplace,
  polyCoeffsToLaplace,
  trySignalToLaplace,
} from '../core/signal/laplace';

describe('Laplace Transform & s-Plane Engine', () => {
  it('evaluates 1st-order causal LHP pole H(s) = 2/(s + 2) -> 2*exp(-2t)*u(t) and jω CTFT slice', () => {
    const res = evaluateLaplace(LAPLACE_PRESETS[0]);
    expect(res.isCausal).toBe(true);
    expect(res.isJOmegaInRoc).toBe(true);
    expect(res.isBiboStable).toBe(true);
    expect(res.rocLeft).toBe(-2);
    expect(res.rocRight).toBe(Infinity);
    expect(res.rocLabel).toBe('Re(s) > -2');

    // |H(j*0)| = 1, |H(j*2)| = 2 / sqrt(4 + 4) = 1/sqrt(2)
    const dcIdx = res.omegaValues.findIndex((w) => Math.abs(w) < 1e-6);
    const w2Idx = res.omegaValues.findIndex((w) => Math.abs(w - 2) < 0.06);
    expect(res.freqMag[dcIdx]).toBeCloseTo(1, 6);
    expect(res.freqMag[w2Idx]).toBeCloseTo(2 / Math.hypot(2, res.omegaValues[w2Idx]), 5);

    // h(t) = 0 for t < 0, 2*exp(-2*t) for t > 0
    const negIdx = res.tValues.findIndex((t) => Math.abs(t + 0.5) < 0.02);
    const posIdx = res.tValues.findIndex((t) => Math.abs(t - 1.0) < 0.02);
    expect(res.hRe[negIdx]).toBeCloseTo(0, 6);
    expect(res.hRe[posIdx]).toBeCloseTo(2 * Math.exp(-2 * res.tValues[posIdx]), 4);
  });

  it('switches the exact same RHP pole s = +1.2 between unstable causal and stable anti-causal ROC', () => {
    const anti = evaluateLaplace(LAPLACE_PRESETS.find((p) => p.id === 'rhp-anticausal')!);
    expect(anti.isBiboStable).toBe(true);
    expect(anti.isCausal).toBe(false);
    expect(anti.rocLabel).toBe('Re(s) < 1.2');
    const negIdx = anti.tValues.findIndex((t) => Math.abs(t + 1.0) < 0.02);
    const posIdx = anti.tValues.findIndex((t) => Math.abs(t - 1.0) < 0.02);
    expect(anti.hRe[negIdx]).toBeCloseTo(-Math.exp(1.2 * anti.tValues[negIdx]), 4);
    expect(anti.hRe[posIdx]).toBeCloseTo(0, 6);

    const causal = evaluateLaplace({ ...anti.config, rocMode: 'causal' });
    expect(causal.isCausal).toBe(true);
    expect(causal.isBiboStable).toBe(false);
    expect(causal.hRe[posIdx]).toBeCloseTo(Math.exp(1.2 * causal.tValues[posIdx]), 4);
    expect(causal.hRe[negIdx]).toBeCloseTo(0, 6);
  });

  it('computes two-sided vertical strip ROC (-1 < Re(s) < 1.5) and marginal jω poles', () => {
    // 1 / ((s + 1)(s - 1.5)) = (-0.4 / (s + 1)) + (0.4 / (s - 1.5))
    // Strip -1 < Re(s) < 1.5 => h(t) = -0.4*e^{-t} u(t) - 0.4*e^{1.5 t} u(-t)
    const strip = evaluateLaplace(LAPLACE_PRESETS.find((p) => p.id === 'two-sided-strip')!);
    expect(strip.isJOmegaInRoc).toBe(true);
    expect(strip.isBiboStable).toBe(true);
    expect(strip.rocLabel).toBe('-1 < Re(s) < 1.5');
    const negIdx = strip.tValues.findIndex((t) => Math.abs(t + 1.0) < 0.02);
    const posIdx = strip.tValues.findIndex((t) => Math.abs(t - 1.0) < 0.02);
    expect(strip.hRe[negIdx]).toBeCloseTo(-0.4 * Math.exp(1.5 * strip.tValues[negIdx]), 4);
    expect(strip.hRe[posIdx]).toBeCloseTo(-0.4 * Math.exp(-strip.tValues[posIdx]), 4);

    // Marginal oscillator s / (s^2 + 4) -> cos(2t)*u(t), NOT BIBO stable
    const marg = evaluateLaplace(LAPLACE_PRESETS.find((p) => p.id === 'marginal-oscillator')!);
    expect(marg.isBiboStable).toBe(false);
    expect(marg.warnings.some((w) => /jω-axis|BIBO/i.test(w))).toBe(true);
    const t2Idx = marg.tValues.findIndex((t) => Math.abs(t - 2.0) < 0.02);
    expect(marg.hRe[t2Idx]).toBeCloseTo(Math.cos(2 * marg.tValues[t2Idx]), 4);
  });

  it('extracts symbolic delta(t) for bi-proper all-pass (M === N) and flags improper systems (M > N) as unstable', () => {
    const ap = evaluateLaplace(LAPLACE_PRESETS.find((p) => p.id === 'allpass-1st')!);
    expect(ap.directDeltaWeight).toBeCloseTo(1, 5);
    expect(ap.isProper).toBe(true);
    expect(ap.isBiboStable).toBe(true);
    // |H(j*omega)| === 1 everywhere for (s - 1.5)/(s + 1.5)
    for (const m of ap.freqMag) {
      expect(m).toBeCloseTo(1, 6);
    }

    const improper = evaluateLaplace({
      ...createDefaultLaplaceConfig(),
      zeros: [{ id: 'z1', re: -1, im: 0, conjugatePair: false }],
      poles: [],
    });
    expect(improper.isProper).toBe(false);
    expect(improper.isBiboStable).toBe(false);
    expect(improper.warnings.some((w) => /Improper/i.test(w))).toBe(true);
  });

  it('maps CT damped sinusoid and 1st-order exp from Playground and solves B(s)/A(s) roots cleanly', () => {
    const defaultSig = {
      ...SIGNAL_PRESETS[0],
      params: [
        { ...SIGNAL_PRESETS[0].params[0], value: 0.8 },
        { ...SIGNAL_PRESETS[0].params[1], value: 1.5 },
      ],
    };
    const matched = trySignalToLaplace(defaultSig);
    expect(matched).not.toBeNull();
    expect(matched!.config.poles[0].re).toBeCloseTo(-0.8, 2);
    expect(matched!.config.poles[0].im).toBeCloseTo(2 * Math.PI * 1.5, 1);

    const parsed = polyCoeffsToLaplace({
      bRaw: '5',
      aRaw: '1, 2, 5',
      rocMode: 'causal',
      rocStripIndex: 0,
      tMin: -1,
      tMax: 5,
      omegaMax: 12,
    });
    expect(parsed.error).toBeUndefined();
    expect(parsed.config?.gain).toBeCloseTo(5, 4);
    expect(parsed.config?.poles[0].re).toBeCloseTo(-1, 3);
    expect(parsed.config?.poles[0].im).toBeCloseTo(2, 3);
    expect(parsed.config?.poles[0].conjugatePair).toBe(true);
  });

  it('round-trips LaplaceConfig through ?lp= URL query encoding', () => {
    const sample = LAPLACE_PRESETS[1];
    const query = encodeLaplaceToQuery(sample, true);
    expect(query.startsWith('lp=')).toBe(true);
    const decoded = decodeLaplaceFromQuery(`?${query}`);
    expect(decoded).not.toBeNull();
    expect(decoded!.config.gain).toBe(sample.gain);
    expect(decoded!.config.poles?.length).toBe(sample.poles.length);
    expect(decoded!.showDb).toBe(true);
  });
});
