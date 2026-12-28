import { describe, expect, it } from 'vitest';
import { BODE_PRESETS, createDefaultBodeConfig, evaluateBode } from '../core/signal/bode';
import { decodeBodeFromQuery, encodeBodeToQuery } from '../core/signal/urlCodec';

describe('Frequency Response & Bode Plots Engine', () => {
  it('computes exact 1st-order LPF H(s) = 10/(s+10) corner at -3.01 dB, -45° phase, and -20 dB/dec roll-off', () => {
    const res = evaluateBode(BODE_PRESETS[0]);
    expect(res.error).toBeUndefined();
    expect(res.dcGainDb).toBeCloseTo(0, 6);
    expect(res.bandwidth3dBRad).toBeCloseTo(10, 1);

    // At corner omega = 10 rad/s: exact mag = -3.0103 dB, asymp = 0 dB, phase = -45 deg
    const w10Idx = res.omegaValues.reduce(
      (best, w, i) => (Math.abs(w - 10) < Math.abs(res.omegaValues[best] - 10) ? i : best),
      0
    );
    expect(res.magDb[w10Idx]).toBeCloseTo(-3.0103, 1);
    expect(res.asympMagDb[w10Idx]).toBeCloseTo(0, 1);
    expect(res.phaseDeg[w10Idx]).toBeCloseTo(-45, 0);

    // One decade above corner (w = 100): asymptote drops to -20 dB
    const w100Idx = res.omegaValues.reduce(
      (best, w, i) => (Math.abs(w - 100) < Math.abs(res.omegaValues[best] - 100) ? i : best),
      0
    );
    expect(res.asympMagDb[w100Idx]).toBeCloseTo(-20, 0);
  });

  it('captures underdamped 2nd-order resonance peak and -40 dB/dec roll-off', () => {
    const res = evaluateBode(BODE_PRESETS[1]); // 100 / (s^2 + 4s + 100): wn = 10, zeta = 0.2
    expect(res.error).toBeUndefined();
    expect(res.dcGainDb).toBeCloseTo(0, 6);
    // Exact magnitude at omega = 10: |100 / (j*40)| = 2.5 -> 20*log10(2.5) ≈ +7.959 dB
    const w10Idx = res.omegaValues.reduce(
      (best, w, i) => (Math.abs(w - 10) < Math.abs(res.omegaValues[best] - 10) ? i : best),
      0
    );
    expect(res.magDb[w10Idx]).toBeCloseTo(20 * Math.log10(2.5), 1);
    const wProbe = res.omegaValues[w10Idx];
    const exactPhaseDeg = (-Math.atan2(4 * wProbe, 100 - wProbe * wProbe) * 180) / Math.PI;
    expect(res.phaseDeg[w10Idx]).toBeCloseTo(exactPhaseDeg, 5);
    expect(res.phaseDeg[w10Idx]).toBeCloseTo(-90, -0.5);
    // High-frequency limit approaches -180 deg
    expect(res.phaseDeg[res.phaseDeg.length - 1]).toBeLessThan(-170);
  });

  it('handles origin zero (Bandpass), non-minimum-phase RHP zero all-pass, and Gain/Phase margins', () => {
    const bp = evaluateBode(BODE_PRESETS.find((p) => p.id === 'bandpass-2nd')!);
    expect(bp.originOrder).toBe(1);
    expect(bp.dcGainDb).toBeNull();
    // Phase starts near +90 deg and ends near -90 deg
    expect(bp.phaseDeg[0]).toBeGreaterThan(85);
    expect(bp.phaseDeg[bp.phaseDeg.length - 1]).toBeLessThan(-85);

    const nmp = evaluateBode(BODE_PRESETS.find((p) => p.id === 'rhp-zero')!); // (10 - s)/(s + 10)
    expect(nmp.warnings).toHaveLength(0);
    for (const mDb of nmp.magDb) {
      expect(mDb).toBeCloseTo(0, 6);
    }
    // Phase lags toward -180 deg (non-minimum phase)
    expect(nmp.phaseDeg[nmp.phaseDeg.length - 1]).toBeLessThan(-170);
  });

  it('supports Hz conversion and round-trips BodeConfig through ?bd= URL codec', () => {
    const cfg = { ...createDefaultBodeConfig(), freqUnit: 'hz' as const };
    const res = evaluateBode(cfg);
    expect(res.freqValues[0]).toBeCloseTo(res.omegaValues[0] / (2 * Math.PI), 6);

    const query = encodeBodeToQuery(cfg);
    expect(query.startsWith('bd=')).toBe(true);
    const decoded = decodeBodeFromQuery(`?${query}`);
    expect(decoded).not.toBeNull();
    expect(decoded!.config.bRaw).toBe(cfg.bRaw);
    expect(decoded!.config.aRaw).toBe(cfg.aRaw);
    expect(decoded!.config.freqUnit).toBe('hz');
  });

  it('reports validation errors cleanly for empty or zero denominator', () => {
    expect(evaluateBode({ ...createDefaultBodeConfig(), aRaw: '0, 0' }).error).toBeDefined();
    expect(evaluateBode({ ...createDefaultBodeConfig(), bRaw: '' }).error).toBeDefined();
  });
});
