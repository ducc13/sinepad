import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Download, Lock, Maximize2, Unlock } from 'lucide-react';
import { useTheme } from '../context/ThemeContext';
import type { BodeResult } from '../core/signal/bode';
import { MarginNote } from './MarginNote';
import { formatCrosshairVal, readCssToken } from './plotHelpers';
import { usePlotCrosshair } from './usePlotCrosshair';

type PlotlyInstance = (typeof import('plotly.js-dist-min'))['default'];

interface BodePlotsProps {
  result: BodeResult;
  onToggleAsymptotes: (v: boolean) => void;
}

function computeStableBounds(values: number[], extra: number[] = []): [number, number] {
  let yMin = Infinity;
  let yMax = -Infinity;
  for (const v of [...values, ...extra]) {
    if (Number.isFinite(v)) {
      if (v < yMin) yMin = v;
      if (v > yMax) yMax = v;
    }
  }
  if (!Number.isFinite(yMin) || !Number.isFinite(yMax)) return [-20, 20];
  const span = yMax - yMin;
  if (span < 1e-6) {
    return [yMin - 6, yMax + 6];
  }
  const pad = span * 0.12;
  return [yMin - pad, yMax + pad];
}

export function BodePlots({ result, onToggleAsymptotes }: BodePlotsProps) {
  const { theme } = useTheme();
  const plotlyRef = useRef<PlotlyInstance | null>(null);

  const [loadingPlot, setLoadingPlot] = useState(true);
  const [lockAxes, setLockAxes] = useState(false);
  const [fitRevision, setFitRevision] = useState(0);

  const { config } = result;
  const hasValid = !result.error && result.freqValues.length > 0;
  const unitSuffix = config.freqUnit === 'hz' ? 'Hz' : 'rad/s';

  const logFreqValues = useMemo(
    () => result.freqValues.map((f) => Math.log10(Math.max(1e-12, f))),
    [result.freqValues]
  );

  const logXRange = useMemo<[number, number]>(() => {
    if (logFreqValues.length === 0) return [-1, 3];
    return [logFreqValues[0], logFreqValues[logFreqValues.length - 1]];
  }, [logFreqValues]);

  const magBounds = useMemo<[number, number]>(() => {
    const raw = computeStableBounds(result.magDb, config.showAsymptotes ? result.asympMagDb : []);
    return [Math.max(-140, raw[0]), Math.min(140, raw[1])];
  }, [result.magDb, result.asympMagDb, config.showAsymptotes]);

  const phaseBounds = useMemo<[number, number]>(
    () => computeStableBounds(result.phaseDeg, config.showAsymptotes ? result.asympPhaseDeg : []),
    [result.phaseDeg, result.asympPhaseDeg, config.showAsymptotes]
  );

  const structureKey = `${config.id}|${config.bRaw}|${config.aRaw}|${config.omegaMin}|${config.omegaMax}|${config.freqUnit}`;
  const lockedRef = useRef<{ key: string; magY: [number, number]; phY: [number, number] }>({
    key: '',
    magY: [-40, 20],
    phY: [-180, 10],
  });
  if (lockedRef.current.key !== `${structureKey}|${fitRevision}`) {
    lockedRef.current = {
      key: `${structureKey}|${fitRevision}`,
      magY: magBounds,
      phY: phaseBounds,
    };
  }

  const formatMagReadout = useCallback(
    (idx: number) => {
      const f = result.freqValues[idx];
      const m = result.magDb[idx];
      const asymp = result.asympMagDb[idx];
      if (!Number.isFinite(f)) return '—';
      const fStr = `${f >= 100 ? f.toFixed(0) : f >= 10 ? f.toFixed(1) : f.toFixed(3)} ${unitSuffix}`;
      const mStr = Number.isFinite(m) ? `${m.toFixed(1)} dB` : '— dB';
      const aStr = config.showAsymptotes && Number.isFinite(asymp) ? ` (asymp ${asymp.toFixed(1)} dB)` : '';
      return `${fStr}  |  ${mStr}${aStr}`;
    },
    [result.freqValues, result.magDb, result.asympMagDb, config.showAsymptotes, unitSuffix]
  );

  const formatPhaseReadout = useCallback(
    (idx: number) => {
      const f = result.freqValues[idx];
      const ph = result.phaseDeg[idx];
      const asymp = result.asympPhaseDeg[idx];
      if (!Number.isFinite(f)) return '—';
      const fStr = `${f >= 100 ? f.toFixed(0) : f >= 10 ? f.toFixed(1) : f.toFixed(3)} ${unitSuffix}`;
      const phStr = Number.isFinite(ph) ? `${ph.toFixed(1)}°` : '—°';
      const aStr = config.showAsymptotes && Number.isFinite(asymp) ? ` (asymp ${asymp.toFixed(1)}°)` : '';
      return `${fStr}  |  ∠${phStr}${aStr}`;
    },
    [result.freqValues, result.phaseDeg, result.asympPhaseDeg, config.showAsymptotes, unitSuffix]
  );

  const magCrosshair = usePlotCrosshair({
    xValues: logFreqValues,
    primaryYValues: result.magDb,
    fallbackXRange: logXRange,
    fallbackYRange: lockAxes ? lockedRef.current.magY : magBounds,
    hasValidSamples: hasValid,
    loadingPlot,
    formatReadout: formatMagReadout,
  });

  const phaseCrosshair = usePlotCrosshair({
    xValues: logFreqValues,
    primaryYValues: result.phaseDeg,
    fallbackXRange: logXRange,
    fallbackYRange: lockAxes ? lockedRef.current.phY : phaseBounds,
    hasValidSamples: hasValid,
    loadingPlot,
    formatReadout: formatPhaseReadout,
  });

  const fig1Ref = magCrosshair.plotRef;
  const fig2Ref = phaseCrosshair.plotRef;

  useEffect(() => {
    if (!hasValid) return;
    let cancelled = false;
    const render = async () => {
      if (!plotlyRef.current) {
        const mod = await import('plotly.js-dist-min');
        plotlyRef.current = (mod.default ?? mod) as unknown as PlotlyInstance;
      }
      if (cancelled || !fig1Ref.current || !fig2Ref.current) return;
      setLoadingPlot(false);

      const Plotly = plotlyRef.current;
      const gridColor = readCssToken('--plot-grid', '#c4d0cd');
      const inkColor = readCssToken('--ink', '#1f2430');
      const mutedInk = readCssToken('--ink-muted', '#5b6472');
      const inputPen = readCssToken('--pen-input', '#1d4e89');
      const outputPen = readCssToken('--pen-output', '#d94126');
      const uiRev = `${structureKey}|${fitRevision}|${lockAxes ? 'locked' : 'auto'}|${config.showAsymptotes}`;

      const magTraces: Record<string, unknown>[] = [
        {
          x: result.freqValues,
          y: result.magDb.map((v) => (Number.isFinite(v) ? v : null)),
          type: 'scatter',
          mode: 'lines',
          name: 'Exact |H| (dB)',
          line: { color: inputPen, width: 2.5 },
        },
      ];
      if (config.showAsymptotes) {
        magTraces.push({
          x: result.freqValues,
          y: result.asympMagDb,
          type: 'scatter',
          mode: 'lines',
          name: 'Straight-line asymptote',
          line: { color: outputPen, width: 1.9, dash: 'dash' },
        });
      }

      const cornerShapes = result.corners
        .filter((c) => c.freqDisplay >= result.freqValues[0] && c.freqDisplay <= result.freqValues[result.freqValues.length - 1])
        .map((c) => ({
          type: 'line',
          x0: c.freqDisplay,
          x1: c.freqDisplay,
          y0: 0,
          y1: 1,
          xref: 'x',
          yref: 'paper',
          line: {
            color: c.kind === 'pole' ? outputPen : inputPen,
            width: 1.1,
            dash: 'dot',
          },
          opacity: 0.65,
        }));

      const magLayout: Record<string, unknown> = {
        paper_bgcolor: 'rgba(0,0,0,0)',
        plot_bgcolor: 'rgba(0,0,0,0)',
        uirevision: uiRev,
        margin: { l: 62, r: 16, t: 14, b: 44 },
        font: { color: inkColor, family: 'Source Serif 4, Georgia, serif', size: 13 },
        showlegend: false,
        shapes: cornerShapes,
        xaxis: {
          type: 'log',
          range: logXRange,
          autorange: false,
          title: {
            text: `Frequency (${unitSuffix}, log scale)`,
            font: { size: 14, family: 'Source Serif 4, Georgia, serif', color: inkColor },
            standoff: 6,
          },
          gridcolor: gridColor,
          minor: { showgrid: true, gridcolor: gridColor },
          tickfont: { family: 'JetBrains Mono, monospace', size: 12, color: inkColor },
        },
        yaxis: {
          title: {
            text: 'Magnitude (dB)',
            font: { size: 14, family: 'Source Serif 4, Georgia, serif', color: inkColor },
            standoff: 6,
          },
          ...(lockAxes
            ? { range: lockedRef.current.magY, autorange: false }
            : { range: magBounds, autorange: false }),
          gridcolor: gridColor,
          zerolinecolor: mutedInk,
          zerolinewidth: 1.2,
          tickfont: { family: 'JetBrains Mono, monospace', size: 12, color: inkColor },
        },
        hovermode: false,
      };

      const phaseTraces: Record<string, unknown>[] = [
        {
          x: result.freqValues,
          y: result.phaseDeg.map((v) => (Number.isFinite(v) ? v : null)),
          type: 'scatter',
          mode: 'lines',
          name: 'Exact ∠H (°)',
          line: { color: outputPen, width: 2.4 },
        },
      ];
      if (config.showAsymptotes) {
        phaseTraces.push({
          x: result.freqValues,
          y: result.asympPhaseDeg,
          type: 'scatter',
          mode: 'lines',
          name: 'Phase asymptote',
          line: { color: inputPen, width: 1.8, dash: 'dash' },
        });
      }

      const phaseLayout: Record<string, unknown> = {
        paper_bgcolor: 'rgba(0,0,0,0)',
        plot_bgcolor: 'rgba(0,0,0,0)',
        uirevision: uiRev,
        margin: { l: 62, r: 16, t: 14, b: 44 },
        font: { color: inkColor, family: 'Source Serif 4, Georgia, serif', size: 13 },
        showlegend: false,
        shapes: cornerShapes,
        xaxis: {
          type: 'log',
          range: logXRange,
          autorange: false,
          title: {
            text: `Frequency (${unitSuffix}, log scale)`,
            font: { size: 14, family: 'Source Serif 4, Georgia, serif', color: inkColor },
            standoff: 6,
          },
          gridcolor: gridColor,
          minor: { showgrid: true, gridcolor: gridColor },
          tickfont: { family: 'JetBrains Mono, monospace', size: 12, color: inkColor },
        },
        yaxis: {
          title: {
            text: 'Phase (degrees)',
            font: { size: 14, family: 'Source Serif 4, Georgia, serif', color: inkColor },
            standoff: 6,
          },
          ...(lockAxes
            ? { range: lockedRef.current.phY, autorange: false }
            : { range: phaseBounds, autorange: false }),
          dtick: 45,
          gridcolor: gridColor,
          zerolinecolor: mutedInk,
          zerolinewidth: 1.2,
          tickfont: { family: 'JetBrains Mono, monospace', size: 12, color: inkColor },
        },
        hovermode: false,
      };

      const plotCfg = {
        responsive: true,
        displayModeBar: false,
        staticPlot: false,
        scrollZoom: false,
      };

      await Promise.all([
        Plotly.react(fig1Ref.current, magTraces as never, magLayout as never, plotCfg),
        Plotly.react(fig2Ref.current, phaseTraces as never, phaseLayout as never, plotCfg),
      ]);
    };

    render();
    return () => {
      cancelled = true;
    };
  }, [
    hasValid,
    result,
    config.showAsymptotes,
    logXRange,
    magBounds,
    phaseBounds,
    structureKey,
    fitRevision,
    lockAxes,
    unitSuffix,
    theme,
    fig1Ref,
    fig2Ref,
  ]);

  const handleExportPng = async (which: 'mag' | 'phase') => {
    const target = which === 'mag' ? fig1Ref.current : fig2Ref.current;
    if (!plotlyRef.current || !target || !hasValid) return;
    await plotlyRef.current.downloadImage(target, {
      format: 'png',
      width: 1200,
      height: 520,
      filename: `sinepad-bode-${which}`,
    });
  };

  const marginNote = result.corners.length > 0
    ? {
        key: `${result.corners[0].omega.toFixed(2)}`,
        text: result.config.showAsymptotes
          ? 'check −3 dB break vs straight-line corner!'
          : 'enable asymptotes to see corner slope breaks!',
      }
    : {
        key: 'flat',
        text: 'constant gain + pure origin s^n slope!',
      };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
      {/* Fig. 1: Bode Magnitude (dB) */}
      <figure className="notebook-figure" aria-label="Fig. 1: Bode magnitude response in dB">
        <div className="legend-strip">
          <div className="legend-items">
            <span className="legend-swatch-item">
              <svg width="22" height="8" viewBox="0 0 22 8" aria-hidden="true">
                <line x1="0" y1="4" x2="22" y2="4" stroke="var(--pen-input)" strokeWidth="2.5" />
              </svg>
              <span>Exact 20·log₁₀|H| (dB)</span>
            </span>
            {config.showAsymptotes && (
              <span className="legend-swatch-item">
                <svg width="22" height="8" viewBox="0 0 22 8" aria-hidden="true">
                  <line x1="0" y1="4" x2="22" y2="4" stroke="var(--pen-output)" strokeWidth="2" strokeDasharray="5 3" />
                </svg>
                <span>Asymptote</span>
              </span>
            )}
          </div>

          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.4rem' }}>
            <button
              type="button"
              className="btn btn-sm"
              aria-pressed={config.showAsymptotes}
              style={
                config.showAsymptotes
                  ? {
                      background: 'var(--pen-highlight)',
                      borderColor: 'var(--pen-highlight-border)',
                      color: 'var(--ink)',
                    }
                  : undefined
              }
              onClick={() => onToggleAsymptotes(!config.showAsymptotes)}
            >
              {config.showAsymptotes ? 'Asymptotes: On' : 'Asymptotes: Off'}
            </button>
            <button
              type="button"
              className="btn btn-sm"
              aria-pressed={lockAxes}
              onClick={() => setLockAxes((v) => !v)}
              disabled={!hasValid}
            >
              {lockAxes ? <Lock size={14} aria-hidden="true" /> : <Unlock size={14} aria-hidden="true" />}
              {lockAxes ? 'Lock Y' : 'Auto Y'}
            </button>
            {lockAxes && (
              <button type="button" className="btn btn-sm" onClick={() => setFitRevision((v) => v + 1)} disabled={!hasValid}>
                <Maximize2 size={14} aria-hidden="true" />
                Fit Y
              </button>
            )}
            <button type="button" className="btn btn-sm" onClick={() => handleExportPng('mag')} disabled={!hasValid}>
              <Download size={14} aria-hidden="true" />
              PNG
            </button>
          </div>
        </div>

        <div
          ref={magCrosshair.stageRef}
          className="plot-stage"
          tabIndex={hasValid ? 0 : undefined}
          aria-label="Interactive Bode magnitude dB plot."
          {...magCrosshair.stageHandlers}
          style={{ position: 'relative', width: '100%', height: 'clamp(195px, 24vh, 255px)' }}
        >
          {!hasValid ? (
            <div
              style={{
                height: '100%',
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                justifyContent: 'center',
                padding: '1rem',
                textAlign: 'center',
                background: 'var(--paper-card)',
                border: '1px dashed var(--border-strong)',
                borderRadius: 'var(--r-sm)',
                color: 'var(--pen-output-text)',
              }}
            >
              <strong>Check polynomial coefficients</strong>
              <span style={{ fontSize: '0.92rem' }}>{result.error}</span>
            </div>
          ) : (
            <>
              <div ref={fig1Ref} style={{ width: '100%', height: '100%' }} />
              {!loadingPlot && (
                <>
                  <div ref={magCrosshair.lineRef} className="plot-crosshair-line" aria-hidden="true" />
                  <div ref={magCrosshair.dotRef} className="plot-crosshair-dot" aria-hidden="true" />
                  <div
                    ref={magCrosshair.pillRef}
                    className="plot-crosshair-pill mono tabular"
                    role="status"
                    aria-live="polite"
                  />
                </>
              )}
            </>
          )}
        </div>

        {hasValid && (
          <div className="signal-props-strip" aria-label="Bode key metrics">
            <span className="signal-prop-item">
              <span className="signal-prop-label">DC Gain</span>
              <span className="signal-prop-val">
                {result.dcGainDb !== null ? `${result.dcGainDb.toFixed(1)} dB` : result.originOrder > 0 ? '−∞ dB (0 at ω=0)' : '+∞ dB (integrator)'}
              </span>
            </span>
            <span className="signal-prop-item">
              <span className="signal-prop-label">Peak |H|</span>
              <span className="signal-prop-val">
                {result.peakMagDb.toFixed(1)} dB @ {formatCrosshairVal(result.peakFreqDisplay)} {unitSuffix}
              </span>
            </span>
            {result.bandwidth3dBRad !== null && (
              <span className="signal-prop-item">
                <span className="signal-prop-label">−3 dB BW</span>
                <span className="signal-prop-val">
                  {formatCrosshairVal(config.freqUnit === 'hz' ? result.bandwidth3dBRad / (2 * Math.PI) : result.bandwidth3dBRad)}{' '}
                  {unitSuffix}
                </span>
              </span>
            )}
            {result.phaseMarginDeg !== null && result.gainCrossoverRad !== null && (
              <span className="signal-prop-item">
                <span className="signal-prop-label">Phase Margin</span>
                <span className="signal-prop-val">{result.phaseMarginDeg.toFixed(1)}°</span>
              </span>
            )}
            {result.gainMarginDb !== null && result.phaseCrossoverRad !== null && (
              <span className="signal-prop-item">
                <span className="signal-prop-label">Gain Margin</span>
                <span className="signal-prop-val">{result.gainMarginDb.toFixed(1)} dB</span>
              </span>
            )}
          </div>
        )}

        <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
          <MarginNote noteKey={marginNote.key} text={marginNote.text} direction="up-left" />
        </div>

        <figcaption className="figure-caption">
          <strong>Fig. 1:</strong> Bode magnitude <code className="mono">20·log₁₀|H(jω)|</code> vs. logarithmic frequency{' '}
          (vertical dotted lines mark corner breaks ω_c).
        </figcaption>
      </figure>

      {/* Fig. 2: Unwrapped Bode Phase (degrees) */}
      <figure className="notebook-figure" aria-label="Fig. 2: Unwrapped Bode phase in degrees">
        <div className="legend-strip">
          <div className="legend-items">
            <span className="legend-swatch-item">
              <svg width="22" height="8" viewBox="0 0 22 8" aria-hidden="true">
                <line x1="0" y1="4" x2="22" y2="4" stroke="var(--pen-output)" strokeWidth="2.4" />
              </svg>
              <span>Unwrapped ∠H (°)</span>
            </span>
            {config.showAsymptotes && (
              <span className="legend-swatch-item">
                <svg width="22" height="8" viewBox="0 0 22 8" aria-hidden="true">
                  <line x1="0" y1="4" x2="22" y2="4" stroke="var(--pen-input)" strokeWidth="1.9" strokeDasharray="5 3" />
                </svg>
                <span>0.1ω_c..10ω_c ramp</span>
              </span>
            )}
          </div>

          <button type="button" className="btn btn-sm" onClick={() => handleExportPng('phase')} disabled={!hasValid}>
            <Download size={14} aria-hidden="true" />
            PNG
          </button>
        </div>

        <div
          ref={phaseCrosshair.stageRef}
          className="plot-stage"
          tabIndex={hasValid ? 0 : undefined}
          aria-label="Interactive unwrapped Bode phase plot."
          {...phaseCrosshair.stageHandlers}
          style={{ position: 'relative', width: '100%', height: 'clamp(180px, 22vh, 240px)' }}
        >
          {hasValid && (
            <>
              <div ref={fig2Ref} style={{ width: '100%', height: '100%' }} />
              {!loadingPlot && (
                <>
                  <div ref={phaseCrosshair.lineRef} className="plot-crosshair-line" aria-hidden="true" />
                  <div ref={phaseCrosshair.dotRef} className="plot-crosshair-dot is-output" aria-hidden="true" />
                  <div
                    ref={phaseCrosshair.pillRef}
                    className="plot-crosshair-pill mono tabular"
                    role="status"
                    aria-live="polite"
                  />
                </>
              )}
            </>
          )}
        </div>

        <figcaption className="figure-caption">
          <strong>Fig. 2:</strong> Unwrapped phase response <code className="mono">∠H(jω)</code> in degrees across log decades{' '}
          (straight-line phase ramps span <code className="mono">[0.1ω_c, 10ω_c]</code>).
        </figcaption>
      </figure>
    </div>
  );
}
