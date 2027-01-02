import { describe, expect, it } from 'vitest';
import { synthesizeAudioSamples } from '../core/audio/synthPlayback';
import { MAX_AUTO_SLIDERS, syncAutoParams } from '../core/signal/autoParams';
import { decimateSeriesMinMax } from '../core/signal/decimate';
import { createDefaultSignal } from '../core/signal/presets';
import {
  decodeLabFromQuery,
  encodeLabToQuery,
  encodeSignalToQuery,
} from '../core/signal/urlCodec';

describe('Min-max decimation', () => {
  it('preserves sharp peaks and single-sample narrow pulses when decimating 16,384 samples', () => {
    const n = 16384;
    const xValues = Array.from({ length: n }, (_, i) => -5 + (i / (n - 1)) * 10);
    const yValues = new Array<number>(n).fill(0);
    // Inject narrow positive & negative 1-sample impulses far narrower than one decimation bucket
    const posIdx = 4123;
    const negIdx = 11987;
    yValues[posIdx] = 9.5;
    yValues[negIdx] = -7.25;

    const decimated = decimateSeriesMinMax({
      xValues,
      yValues,
      maxBuckets: 400,
    });

    expect(decimated.wasDecimated).toBe(true);
    expect(decimated.x.length).toBeLessThanOrEqual(820);

    let maxFound = -Infinity;
    let minFound = Infinity;
    for (const v of decimated.y) {
      if (v !== null) {
        if (v > maxFound) maxFound = v;
        if (v < minFound) minFound = v;
      }
    }
    expect(maxFound).toBeCloseTo(9.5, 6);
    expect(minFound).toBeCloseTo(-7.25, 6);
  });

  it('never bridges across discontinuity indices during decimation', () => {
    const n = 6000;
    const xValues = Array.from({ length: n }, (_, i) => -3 + (i / (n - 1)) * 6);
    const jumpIdx = 2999;
    const yValues = xValues.map((_, i) => (i <= jumpIdx ? 0 : 1));

    const decimated = decimateSeriesMinMax({
      xValues,
      yValues,
      discontinuityIndices: [jumpIdx],
      maxBuckets: 200,
    });

    expect(decimated.wasDecimated).toBe(true);
    const nullIdx = decimated.y.indexOf(null);
    expect(nullIdx).toBeGreaterThan(0);
    expect(decimated.y[nullIdx - 1]).toBe(0);
    expect(decimated.y[nullIdx + 1]).toBe(1);
  });
});

describe('Auto-slider extraction and friendly typo guards', () => {
  it('auto-creates sliders for genuine free parameters while preserving existing parameter ranges', () => {
    const initial = [
      { name: 'f', label: 'f', value: 2.5, min: 0.5, max: 8, step: 0.1 },
    ];
    const res = syncAutoParams('A * exp(-a*t) * cos(2*pi*f*t)', 'ct', initial);
    expect(res.hint).toBeUndefined();
    expect(res.params.map((p) => p.name)).toEqual(['A', 'a', 'f']);
    const fParam = res.params.find((p) => p.name === 'f');
    expect(fParam?.value).toBe(2.5);
    expect(fParam?.max).toBe(8);
  });

  it('refuses sliders for joined-up typos (pit, sint, ut) and wrong-variable x/y, returning helpful hints', () => {
    const pitRes = syncAutoParams('cos(2pit)', 'ct', []);
    expect(pitRes.params).toHaveLength(0);
    expect(pitRes.hint).toMatch(/2\*pi\*t/);

    const sintRes = syncAutoParams('sint', 'ct', []);
    expect(sintRes.params).toHaveLength(0);
    expect(sintRes.hint).toMatch(/sin\(t\)/);

    const wrongVarCt = syncAutoParams('cos(2*x)', 'ct', []);
    expect(wrongVarCt.params).toHaveLength(0);
    expect(wrongVarCt.hint).toMatch(/use `t`/);

    const wrongVarDt = syncAutoParams('0.8^y', 'dt', []);
    expect(wrongVarDt.params).toHaveLength(0);
    expect(wrongVarDt.hint).toMatch(/use `n`/);
  });

  it('caps auto-sliders at 6 per signal and emits a clear cap notice', () => {
    const res = syncAutoParams('a + b + c + d + g + h + k * t', 'ct', []);
    expect(res.params).toHaveLength(MAX_AUTO_SLIDERS);
    expect(res.params.map((p) => p.name)).toEqual(['a', 'b', 'c', 'd', 'g', 'h']);
    expect(res.capNotice).toMatch(/limit/i);
  });
});

describe('Share URL codec (?s= legacy and ?ls= multi-signal)', () => {
  it('decodes legacy ?s= single-signal links into the first lab signal', () => {
    const def = createDefaultSignal();
    def.expression = 'A * sinc(B * t)';
    def.params = [
      { name: 'A', label: 'Amplitude A', value: 1.5, min: -3, max: 3, step: 0.1 },
      { name: 'B', label: 'Bandwidth B', value: 2, min: 0.2, max: 5, step: 0.1 },
    ];
    const query = encodeSignalToQuery(def);
    const decoded = decodeLabFromQuery(`?${query}`);
    expect(decoded).not.toBeNull();
    expect(decoded?.signals).toHaveLength(1);
    expect(decoded?.signals[0].colorIndex).toBe(0);
    expect(decoded?.signals[0].visible).toBe(true);
    expect(decoded?.signals[0].definition.expression).toBe('A * sinc(B * t)');
    expect(decoded?.signals[0].definition.params).toHaveLength(2);
  });

  it('round-trips multi-signal ?ls= share links with colors, visibility, and view mode', () => {
    const sig1 = createDefaultSignal();
    const sig2 = { ...createDefaultSignal(), id: 'sig-2', name: 'Signal 2', expression: '0.5*sinc(2*t)', params: [] };
    const query = encodeLabToQuery({
      signals: [
        { colorIndex: 0, visible: true, definition: sig1 },
        { colorIndex: 2, visible: false, definition: sig2 },
      ],
      selectedIndex: 1,
      viewMode: 'both',
      complexMode: 'mag-phase',
    });

    expect(query.startsWith('ls=')).toBe(true);
    const decoded = decodeLabFromQuery(`?${query}`);
    expect(decoded?.viewMode).toBe('both');
    expect(decoded?.complexMode).toBe('mag-phase');
    expect(decoded?.selectedIndex).toBe(1);
    expect(decoded?.signals).toHaveLength(2);
    expect(decoded?.signals[1].colorIndex).toBe(2);
    expect(decoded?.signals[1].visible).toBe(false);
    expect(decoded?.signals[1].definition.expression).toBe('0.5*sinc(2*t)');
  });
});

describe('Audio synthesis extreme-amplitude clamping', () => {
  it('safely clamps extreme-amplitude expressions below 0.221 with smooth fades', () => {
    const xValues = Array.from({ length: 1000 }, (_, i) => i / 1000);
    const samples = xValues.map((t) => 1e6 * Math.cos(2 * Math.PI * 100 * t));
    const res = synthesizeAudioSamples({
      xValues,
      samples,
      domain: 'ct',
      durationSec: 0.2,
      audioRate: 8000,
    });
    let maxVal = 0;
    for (const v of res.buffer) maxVal = Math.max(maxVal, Math.abs(v));
    expect(maxVal).toBeLessThanOrEqual(0.221);
    expect(Math.abs(res.buffer[0])).toBeLessThan(1e-5);
    expect(Math.abs(res.buffer[res.buffer.length - 1])).toBeLessThan(1e-5);
  });
});
