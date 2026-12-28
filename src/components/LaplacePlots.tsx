import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Download, Lock, Maximize2, Move, PlusCircle, Unlock } from 'lucide-react';
import { useTheme } from '../context/ThemeContext';
import { splitAtDiscontinuities } from '../core/signal/evaluate';
import type { LaplaceConfig, LaplaceResult } from '../core/signal/laplace';
import { MarginNote } from './MarginNote';
import { formatCrosshairVal, readCssToken } from './plotHelpers';
import { usePlotCrosshair } from './usePlotCrosshair';

type PlotlyInstance = (typeof import('plotly.js-dist-min'))['default'];
type InteractionMode = 'drag' | 'add-pole' | 'add-zero';

interface LaplacePlotsProps {
  result: LaplaceResult;
  showDb: boolean;
  onShowDbChange: (v: boolean) => void;
  onUpdateConfig: (patch: Partial<LaplaceConfig>, clearMeta?: boolean) => void;
  onAddRoot: (kind: 'pole' | 'zero', re: number, im: number) => void;
}

const PLANE_SIZE = 360;

function computePlaneBound(result: LaplaceResult): number {
  let maxCoord = 3.2;
  for (const p of result.expandedPoles) {
    maxCoord = Math.max(maxCoord, Math.abs(p.re), Math.abs(p.im));
  }
  for (const z of result.expandedZeros) {
    maxCoord = Math.max(maxCoord, Math.abs(z.re), Math.abs(z.im));
  }
  return Math.max(4, Math.ceil(maxCoord * 1.2));
}

function toSvgX(re: number, bound: number): number {
  return ((re + bound) / (2 * bound)) * PLANE_SIZE;
}

function toSvgY(im: number, bound: number): number {
  return ((bound - im) / (2 * bound)) * PLANE_SIZE;
}

function toWorldCoords(
  clientX: number,
  clientY: number,
  svg: SVGSVGElement,
  bound: number,
  snap: boolean
): { re: number; im: number } {
  const rect = svg.getBoundingClientRect();
  const nx = Math.max(0, Math.min(1, (clientX - rect.left) / Math.max(1, rect.width)));
  const ny = Math.max(0, Math.min(1, (clientY - rect.top) / Math.max(1, rect.height)));
  let re = -bound + nx * 2 * bound;
  let im = bound - ny * 2 * bound;
  if (snap) {
    const snapTol = bound * 0.03;
    if (Math.abs(im) < snapTol) im = 0;
    if (Math.abs(re) < snapTol) re = 0;
  }
  const lim = bound * 0.94;
  return {
    re: Number(Math.max(-lim, Math.min(lim, re)).toFixed(3)),
    im: Number(Math.max(-lim, Math.min(lim, im)).toFixed(3)),
  };
}

function computeStableBounds(values: number[], extra: number[] = []): [number, number] {
  let yMin = Infinity;
  let yMax = -Infinity;
  for (const v of values) {
    if (Number.isFinite(v)) {
      if (v < yMin) yMin = v;
      if (v > yMax) yMax = v;
    }
  }
  for (const v of extra) {
    if (Number.isFinite(v)) {
      if (v < yMin) yMin = v;
      if (v > yMax) yMax = v;
    }
  }
  if (!Number.isFinite(yMin) || !Number.isFinite(yMax)) return [-1, 1];
  const span = yMax - yMin;
  if (span < 1e-9) {
    const pad = Math.max(1, Math.abs(yMax) * 0.25);
    return [yMin >= 0 && yMin < 0.05 ? -pad * 0.2 : yMin - pad, yMax + pad];
  }
  const pad = span * 0.16;
  return [yMin >= 0 && yMin <= span * 0.05 ? -yMax * 0.12 : yMin - pad, yMax + pad];
}

export function LaplacePlots({
  result,
  showDb,
  onShowDbChange,
  onUpdateConfig,
  onAddRoot,
}: LaplacePlotsProps) {
  const { theme } = useTheme();
  const plotlyRef = useRef<PlotlyInstance | null>(null);
  const svgRef = useRef<SVGSVGElement | null>(null);

  const [tool, setTool] = useState<InteractionMode>('drag');
  const [snapEnabled, setSnapEnabled] = useState(true);
  const [dragState, setDragState] = useState<{
    kind: 'pole' | 'zero';
    id: string;
    flippedSign: boolean;
  } | null>(null);
  const [hoverInfo, setHoverInfo] = useState<string>('Drag any × pole or ○ zero on the s-plane');

  const [loadingPlot, setLoadingPlot] = useState(true);
  const [lockAxes, setLockAxes] = useState(false);
  const [fitRevision, setFitRevision] = useState(0);

  const { config } = result;
  const planeBound = useMemo(() => computePlaneBound(result), [result]);
  const cx = PLANE_SIZE / 2;
  const cy = PLANE_SIZE / 2;

  const freqRange = useMemo<[number, number]>(() => {
    const n = result.omegaValues.length;
    return n > 0 ? [result.omegaValues[0], result.omegaValues[n - 1]] : [-12, 12];
  }, [result.omegaValues]);

  const timeRange = useMemo<[number, number]>(() => {
    const n = result.tValues.length;
    return n > 0 ? [result.tValues[0], result.tValues[n - 1]] : [-1, 5];
  }, [result.tValues]);

  const primaryFreqY = showDb ? result.freqMagDb : result.freqMag;

  const computedFreqBounds = useMemo<[number, number]>(() => {
    if (showDb) {
      const finite = result.freqMagDb.filter(Number.isFinite);
      const peak = finite.length ? Math.max(...finite, 0) : 0;
      const min = finite.length ? Math.max(peak - 80, Math.min(...finite, -40)) : -60;
      return [min - 4, peak + 6];
    }
    const raw = computeStableBounds(result.freqMag);
    return [raw[0], Math.min(25, Math.max(raw[1], 1.2))];
  }, [result.freqMag, result.freqMagDb, showDb]);

  const computedTimeBounds = useMemo<[number, number]>(() => {
    const extra = result.hIsComplex ? [...result.hIm] : [];
    if (Math.abs(result.directDeltaWeight) > 1e-6) extra.push(result.directDeltaWeight);
    const raw = computeStableBounds(result.hRe, extra);
    const lo = Math.max(-25, raw[0]);
    const hi = Math.min(25, raw[1]);
    return hi > lo ? [lo, hi] : raw;
  }, [result.hRe, result.hIm, result.hIsComplex, result.directDeltaWeight]);

  const structureKey = `${config.id}|${showDb}|${config.tMin}|${config.tMax}|${config.omegaMax}`;
  const lockedRef = useRef<{
    key: string;
    freqY: [number, number];
    timeY: [number, number];
  }>({
    key: '',
    freqY: [0, 5],
    timeY: [-1, 2],
  });

  if (lockedRef.current.key !== `${structureKey}|${fitRevision}`) {
    lockedRef.current = {
      key: `${structureKey}|${fitRevision}`,
      freqY: computedFreqBounds,
      timeY: computedTimeBounds,
    };
  }

  const formatFreqReadout = useCallback(
    (idx: number) => {
      const w = result.omegaValues[idx];
      const m = showDb ? result.freqMagDb[idx] : result.freqMag[idx];
      const ph = result.freqPhase[idx];
      if (!Number.isFinite(w)) return '—';
      const magStr = showDb
        ? `${Number.isFinite(m) ? m.toFixed(1) : '—'} dB`
        : `|H| = ${formatCrosshairVal(m)}`;
      const phStr = Number.isFinite(ph) ? ` · ∠${ph.toFixed(2)} rad` : '';
      return `ω = ${w.toFixed(2)} rad/s  |  ${magStr}${phStr}`;
    },
    [result.omegaValues, result.freqMag, result.freqMagDb, result.freqPhase, showDb]
  );

  const formatTimeReadout = useCallback(
    (idx: number) => {
      const t = result.tValues[idx];
      const hr = result.hRe[idx];
      const hi = result.hIm[idx];
      if (!Number.isFinite(t)) return '—';
      const valStr = result.hIsComplex
        ? `${formatCrosshairVal(hr)} ${hi >= 0 ? '+' : '−'} j${formatCrosshairVal(Math.abs(hi))}`
        : formatCrosshairVal(hr);
      return `t = ${t.toFixed(3)} s  |  h(t) = ${valStr}`;
    },
    [result.tValues, result.hRe, result.hIm, result.hIsComplex]
  );

  const freqCrosshair = usePlotCrosshair({
    xValues: result.omegaValues,
    primaryYValues: primaryFreqY,
    fallbackXRange: freqRange,
    fallbackYRange: lockAxes ? lockedRef.current.freqY : computedFreqBounds,
    hasValidSamples: result.omegaValues.length > 0,
    loadingPlot,
    formatReadout: formatFreqReadout,
  });

  const timeCrosshair = usePlotCrosshair({
    xValues: result.tValues,
    primaryYValues: result.hRe,
    fallbackXRange: timeRange,
    fallbackYRange: lockAxes ? lockedRef.current.timeY : computedTimeBounds,
    hasValidSamples: result.tValues.length > 0,
    loadingPlot,
    formatReadout: formatTimeReadout,
  });

  const fig2Ref = freqCrosshair.plotRef;
  const fig3Ref = timeCrosshair.plotRef;

  useEffect(() => {
    let cancelled = false;
    const renderPlots = async () => {
      if (!plotlyRef.current) {
        const mod = await import('plotly.js-dist-min');
        plotlyRef.current = (mod.default ?? mod) as unknown as PlotlyInstance;
      }
      if (cancelled || !fig2Ref.current || !fig3Ref.current) return;
      setLoadingPlot(false);

      const Plotly = plotlyRef.current;
      const gridColor = readCssToken('--plot-grid', '#c4d0cd');
      const inkColor = readCssToken('--ink', '#1f2430');
      const inputPen = readCssToken('--pen-input', '#1d4e89');
      const outputPen = readCssToken('--pen-output', '#d94126');
      const outputFill =
        theme === 'light' ? 'rgba(217, 65, 38, 0.08)' : 'rgba(255, 107, 74, 0.11)';
      const uiRev = `${structureKey}|${fitRevision}|${lockAxes ? 'locked' : 'auto'}`;

      // Fig. 2: H(j*omega) on imaginary axis
      const fig2Traces: Record<string, unknown>[] = [
        {
          x: result.omegaValues,
          y: primaryFreqY.map((v) => (Number.isFinite(v) ? v : null)),
          type: 'scatter',
          mode: 'lines',
          name: showDb ? '|H| (dB)' : '|H(jω)|',
          fill: showDb ? undefined : 'tozeroy',
          fillcolor: outputFill,
          line: { color: outputPen, width: 2.4 },
        },
      ];

      const fig2Layout: Record<string, unknown> = {
        paper_bgcolor: 'rgba(0,0,0,0)',
        plot_bgcolor: 'rgba(0,0,0,0)',
        uirevision: uiRev,
        margin: { l: 58, r: 16, t: 12, b: 44 },
        font: { color: inkColor, family: 'Source Serif 4, Georgia, serif', size: 13 },
        showlegend: false,
        xaxis: {
          title: {
            text: 'ω (rad/s)',
            font: { size: 14, family: 'Source Serif 4, Georgia, serif', color: inkColor },
            standoff: 6,
          },
          range: freqRange,
          autorange: false,
          gridcolor: gridColor,
          zerolinecolor: inkColor,
          zerolinewidth: 1.4,
          tickfont: { family: 'JetBrains Mono, monospace', size: 12, color: inkColor },
        },
        yaxis: {
          title: {
            text: showDb ? '|H(jω)| (dB)' : '|H(jω)|',
            font: { size: 14, family: 'Source Serif 4, Georgia, serif', color: inkColor },
            standoff: 6,
          },
          ...(lockAxes
            ? { range: lockedRef.current.freqY, autorange: false }
            : { range: computedFreqBounds, autorange: false }),
          gridcolor: gridColor,
          zerolinecolor: inkColor,
          zerolinewidth: 1.4,
          tickfont: { family: 'JetBrains Mono, monospace', size: 12, color: inkColor },
        },
        hovermode: false,
      };

      // Fig. 3: Continuous Impulse Response h(t) with discontinuity gaps & symbolic Dirac arrow
      const splitH = splitAtDiscontinuities(result.tValues, result.hRe, result.hDiscontinuityIndices);
      const fig3Traces: Record<string, unknown>[] = [
        {
          x: splitH.x,
          y: splitH.y,
          type: 'scatter',
          mode: 'lines',
          name: 'h(t)',
          connectgaps: false,
          line: { color: inputPen, width: 2.4 },
        },
      ];
      if (result.hIsComplex) {
        const splitIm = splitAtDiscontinuities(result.tValues, result.hIm, result.hDiscontinuityIndices);
        fig3Traces.push({
          x: splitIm.x,
          y: splitIm.y,
          type: 'scatter',
          mode: 'lines',
          name: 'Im{h(t)}',
          connectgaps: false,
          line: { color: outputPen, width: 1.9, dash: 'dot' },
        });
      }

      const annotations: Record<string, unknown>[] = [];
      if (Math.abs(result.directDeltaWeight) > 1e-6) {
        const w = result.directDeltaWeight;
        fig3Traces.push({
          x: [0, 0],
          y: [0, w],
          type: 'scatter',
          mode: 'lines+markers',
          name: `${Number(w.toFixed(3))}·δ(t)`,
          line: { color: outputPen, width: 2.5 },
          marker: {
            color: outputPen,
            size: 10,
            symbol: w >= 0 ? 'triangle-up' : 'triangle-down',
          },
        });
        annotations.push({
          x: 0,
          y: w,
          text: `${Number(w.toFixed(2))}·δ(t)`,
          showarrow: true,
          arrowhead: 2,
          arrowcolor: outputPen,
          ax: 28,
          ay: w >= 0 ? -24 : 24,
          font: { family: 'JetBrains Mono, monospace', size: 11.5, color: outputPen },
        });
      }

      const fig3Layout: Record<string, unknown> = {
        paper_bgcolor: 'rgba(0,0,0,0)',
        plot_bgcolor: 'rgba(0,0,0,0)',
        uirevision: uiRev,
        margin: { l: 58, r: 16, t: 12, b: 44 },
        font: { color: inkColor, family: 'Source Serif 4, Georgia, serif', size: 13 },
        showlegend: false,
        annotations,
        xaxis: {
          title: {
            text: 't (s)',
            font: { size: 14, family: 'Source Serif 4, Georgia, serif', color: inkColor },
            standoff: 6,
          },
          range: timeRange,
          autorange: false,
          gridcolor: gridColor,
          zerolinecolor: inkColor,
          zerolinewidth: 1.4,
          tickfont: { family: 'JetBrains Mono, monospace', size: 12, color: inkColor },
        },
        yaxis: {
          title: {
            text: 'h(t)',
            font: { size: 14, family: 'Source Serif 4, Georgia, serif', color: inkColor },
            standoff: 6,
          },
          ...(lockAxes
            ? { range: lockedRef.current.timeY, autorange: false }
            : { range: computedTimeBounds, autorange: false }),
          gridcolor: gridColor,
          zerolinecolor: inkColor,
          zerolinewidth: 1.4,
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
        Plotly.react(fig2Ref.current, fig2Traces as never, fig2Layout as never, plotCfg),
        Plotly.react(fig3Ref.current, fig3Traces as never, fig3Layout as never, plotCfg),
      ]);
    };

    renderPlots();
    return () => {
      cancelled = true;
    };
  }, [
    result,
    primaryFreqY,
    showDb,
    freqRange,
    timeRange,
    computedFreqBounds,
    computedTimeBounds,
    structureKey,
    fitRevision,
    lockAxes,
    theme,
    fig2Ref,
    fig3Ref,
  ]);

  const handleSvgPointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
    if (!svgRef.current) return;
    const { re, im } = toWorldCoords(e.clientX, e.clientY, svgRef.current, planeBound, snapEnabled);
    if (tool === 'add-pole' || tool === 'add-zero') {
      e.preventDefault();
      onAddRoot(tool === 'add-pole' ? 'pole' : 'zero', re, im);
      setTool('drag');
      setHoverInfo(`Added ${tool === 'add-pole' ? 'pole' : 'zero'} at ${re.toFixed(2)} + j${im.toFixed(2)}`);
    }
  };

  const handleRootPointerDown = (
    e: React.PointerEvent<SVGGElement>,
    kind: 'pole' | 'zero',
    id: string,
    flippedSign: boolean
  ) => {
    if (tool !== 'drag') return;
    e.stopPropagation();
    e.preventDefault();
    svgRef.current?.setPointerCapture?.(e.pointerId);
    setDragState({ kind, id, flippedSign });
  };

  const handleSvgPointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    if (!dragState || !svgRef.current) return;
    const { re, im } = toWorldCoords(e.clientX, e.clientY, svgRef.current, planeBound, snapEnabled);
    const storedIm = dragState.flippedSign ? -im : im;

    if (dragState.kind === 'pole') {
      onUpdateConfig(
        {
          poles: config.poles.map((p) =>
            p.id === dragState.id ? { ...p, re, im: storedIm } : p
          ),
        },
        true
      );
    } else {
      onUpdateConfig(
        {
          zeros: config.zeros.map((z) =>
            z.id === dragState.id ? { ...z, re, im: storedIm } : z
          ),
        },
        true
      );
    }
    setHoverInfo(
      `${dragState.kind === 'pole' ? 'Pole' : 'Zero'}: ${re.toFixed(2)} ${storedIm >= 0 ? '+' : '−'} j${Math.abs(storedIm).toFixed(2)}`
    );
  };

  const handleSvgPointerUp = (e: React.PointerEvent<SVGSVGElement>) => {
    if (dragState) {
      svgRef.current?.releasePointerCapture?.(e.pointerId);
      setDragState(null);
    }
  };

  const handleExportPng = async (which: 'freq' | 'imp') => {
    const target = which === 'freq' ? fig2Ref.current : fig3Ref.current;
    if (!plotlyRef.current || !target) return;
    await plotlyRef.current.downloadImage(target, {
      format: 'png',
      width: 1200,
      height: 520,
      filename: `sinepad-laplace-${which}`,
    });
  };

  // Compute SVG pixel X coordinates for vertical strip ROC shading
  const xRocLeft =
    result.rocLeft === -Infinity
      ? 0
      : Math.max(0, Math.min(PLANE_SIZE, toSvgX(result.rocLeft, planeBound)));
  const xRocRight =
    result.rocRight === Infinity
      ? PLANE_SIZE
      : Math.max(0, Math.min(PLANE_SIZE, toSvgX(result.rocRight, planeBound)));
  const rocWidthPx = Math.max(0, xRocRight - xRocLeft);

  const reactiveNote = !result.isBiboStable
    ? {
        key: 'unstable',
        text: result.isProper
          ? 'jω-axis sits outside the shaded ROC — system is NOT BIBO stable!'
          : 'more zeros than poles (improper) — NOT BIBO stable!',
      }
    : result.isCausal
      ? {
          key: 'stable-causal',
          text: 'all poles lie in LHP Re(s) < 0 — shaded ROC covers the jω-axis!',
        }
      : {
          key: 'stable-noncausal',
          text: 'shaded ROC strip encloses Re(s) = 0 — stable, non-causal h(t)!',
        };

  const rocBorderColor = result.isBiboStable ? 'var(--success-text)' : 'var(--pen-output-text)';

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '18px' }}>
      {/* Fig. 1: Interactive Complex s-Plane */}
      <figure className="notebook-figure" aria-label="Fig. 1: Interactive complex s-plane">
        <div className="legend-strip">
          <div className="legend-items">
            <span className="legend-swatch-item">
              <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true">
                <line x1="3" y1="3" x2="13" y2="13" stroke="var(--pen-output)" strokeWidth="2.2" />
                <line x1="13" y1="3" x2="3" y2="13" stroke="var(--pen-output)" strokeWidth="2.2" />
              </svg>
              <span>Pole ({result.expandedPoles.length})</span>
            </span>
            <span className="legend-swatch-item">
              <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true">
                <circle cx="8" cy="8" r="4.8" fill="none" stroke="var(--pen-input)" strokeWidth="2" />
              </svg>
              <span>Zero ({result.expandedZeros.length})</span>
            </span>
            <span className="legend-swatch-item">
              <svg width="16" height="10" viewBox="0 0 16 10" aria-hidden="true">
                <rect
                  x="1"
                  y="1"
                  width="14"
                  height="8"
                  fill="var(--pen-highlight)"
                  stroke="var(--pen-highlight-border)"
                  strokeWidth="1.2"
                />
              </svg>
              <span>ROC: {result.rocLabel}</span>
            </span>
          </div>

          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.4rem' }}>
            <button
              type="button"
              className="btn btn-sm"
              aria-pressed={tool === 'drag'}
              style={{
                background: tool === 'drag' ? 'var(--pen-input-wash)' : undefined,
                borderColor: tool === 'drag' ? 'var(--pen-input)' : undefined,
                color: tool === 'drag' ? 'var(--pen-input)' : undefined,
              }}
              onClick={() => setTool('drag')}
            >
              <Move size={14} aria-hidden="true" />
              Drag
            </button>
            <button
              type="button"
              className="btn btn-sm"
              aria-pressed={tool === 'add-pole'}
              style={{
                background: tool === 'add-pole' ? 'var(--pen-output-wash)' : undefined,
                borderColor: tool === 'add-pole' ? 'var(--pen-output)' : undefined,
                color: tool === 'add-pole' ? 'var(--pen-output-text)' : undefined,
              }}
              onClick={() => setTool((m) => (m === 'add-pole' ? 'drag' : 'add-pole'))}
            >
              <PlusCircle size={14} aria-hidden="true" />
              Place × Pole
            </button>
            <button
              type="button"
              className="btn btn-sm"
              aria-pressed={tool === 'add-zero'}
              style={{
                background: tool === 'add-zero' ? 'var(--pen-input-wash)' : undefined,
                borderColor: tool === 'add-zero' ? 'var(--pen-input)' : undefined,
                color: tool === 'add-zero' ? 'var(--pen-input)' : undefined,
              }}
              onClick={() => setTool((m) => (m === 'add-zero' ? 'drag' : 'add-zero'))}
            >
              <PlusCircle size={14} aria-hidden="true" />
              Place ○ Zero
            </button>
            <button
              type="button"
              className="btn btn-sm"
              aria-pressed={snapEnabled}
              onClick={() => setSnapEnabled((s) => !s)}
              title="Snap gently to Real/Imag axes"
            >
              Snap: {snapEnabled ? 'On' : 'Off'}
            </button>
          </div>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '0.5rem' }}>
          <div
            style={{
              width: 'min(100%, 380px)',
              aspectRatio: '1 / 1',
              borderRadius: 'var(--r-sm)',
              border: '1px solid var(--border-hairline)',
              background: 'var(--paper-card)',
              position: 'relative',
              overflow: 'hidden',
            }}
          >
            <svg
              ref={svgRef}
              viewBox={`0 0 ${PLANE_SIZE} ${PLANE_SIZE}`}
              style={{
                width: '100%',
                height: '100%',
                display: 'block',
                cursor: tool === 'drag' ? (dragState ? 'grabbing' : 'default') : 'crosshair',
                touchAction: 'none',
              }}
              onPointerDown={handleSvgPointerDown}
              onPointerMove={handleSvgPointerMove}
              onPointerUp={handleSvgPointerUp}
              onPointerCancel={handleSvgPointerUp}
              role="img"
              aria-label="Interactive complex s-plane showing poles, zeros, jω imaginary axis, and vertical ROC strip"
            >
              {/* ROC Shaded Vertical Strip */}
              {rocWidthPx > 0 && (
                <rect
                  x={xRocLeft}
                  y={0}
                  width={rocWidthPx}
                  height={PLANE_SIZE}
                  fill={
                    result.isBiboStable
                      ? theme === 'light'
                        ? 'rgba(42, 140, 102, 0.13)'
                        : 'rgba(72, 187, 138, 0.14)'
                      : theme === 'light'
                        ? 'rgba(217, 65, 38, 0.1)'
                        : 'rgba(255, 107, 74, 0.12)'
                  }
                />
              )}

              {/* Subtle grid verticals */}
              {[-2, -1, 1, 2].map((val) => {
                if (Math.abs(val) >= planeBound) return null;
                const xPos = toSvgX(val, planeBound);
                const yPos = toSvgY(val, planeBound);
                return (
                  <g key={val}>
                    <line
                      x1={xPos}
                      y1={0}
                      x2={xPos}
                      y2={PLANE_SIZE}
                      stroke="var(--grid-minor)"
                      strokeWidth="1"
                      strokeDasharray="2 4"
                    />
                    <line
                      x1={0}
                      y1={yPos}
                      x2={PLANE_SIZE}
                      y2={yPos}
                      stroke="var(--grid-minor)"
                      strokeWidth="1"
                      strokeDasharray="2 4"
                    />
                  </g>
                );
              })}

              {/* Real axis & jω Imaginary Axis */}
              <line x1={0} y1={cy} x2={PLANE_SIZE} y2={cy} stroke="var(--ink-muted)" strokeWidth="1.2" />
              <line
                x1={cx}
                y1={0}
                x2={cx}
                y2={PLANE_SIZE}
                stroke={rocBorderColor}
                strokeWidth="2.1"
              />

              {/* ROC vertical boundary lines */}
              {Number.isFinite(result.rocLeft) && (
                <line
                  x1={xRocLeft}
                  y1={0}
                  x2={xRocLeft}
                  y2={PLANE_SIZE}
                  stroke="var(--pen-output)"
                  strokeWidth="1.5"
                  strokeDasharray="5 4"
                />
              )}
              {Number.isFinite(result.rocRight) && (
                <line
                  x1={xRocRight}
                  y1={0}
                  x2={xRocRight}
                  y2={PLANE_SIZE}
                  stroke="var(--pen-output)"
                  strokeWidth="1.5"
                  strokeDasharray="5 4"
                />
              )}

              {/* Axis tick labels */}
              <text x={PLANE_SIZE - 34} y={cy - 6} fill="var(--ink-muted)" fontSize="10.5" fontFamily="JetBrains Mono, monospace">
                Re(s)
              </text>
              <text x={cx + 6} y={14} fill={rocBorderColor} fontSize="10.5" fontFamily="JetBrains Mono, monospace" fontWeight="600">
                jω (Re=0)
              </text>
              <text x={toSvgX(1, planeBound) + 3} y={cy + 13} fill="var(--ink-muted)" fontSize="10" fontFamily="JetBrains Mono, monospace">
                +1
              </text>
              <text x={toSvgX(-1, planeBound) - 16} y={cy + 13} fill="var(--ink-muted)" fontSize="10" fontFamily="JetBrains Mono, monospace">
                −1
              </text>

              {/* Zeros (○) */}
              {config.zeros.map((z) => {
                const zx = toSvgX(z.re, planeBound);
                const zy = toSvgY(z.im, planeBound);
                const zyConj = toSvgY(-z.im, planeBound);
                return (
                  <g key={z.id}>
                    <g
                      style={{ cursor: tool === 'drag' ? 'grab' : 'crosshair' }}
                      onPointerDown={(e) => handleRootPointerDown(e, 'zero', z.id, false)}
                    >
                      <circle cx={zx} cy={zy} r={14} fill="transparent" />
                      <circle
                        cx={zx}
                        cy={zy}
                        r={6.5}
                        fill="var(--paper-card)"
                        stroke="var(--pen-input)"
                        strokeWidth="2.4"
                      />
                    </g>
                    {z.conjugatePair && Math.abs(z.im) > 1e-5 && (
                      <g
                        style={{ cursor: tool === 'drag' ? 'grab' : 'crosshair' }}
                        onPointerDown={(e) => handleRootPointerDown(e, 'zero', z.id, true)}
                      >
                        <circle cx={zx} cy={zyConj} r={14} fill="transparent" />
                        <circle
                          cx={zx}
                          cy={zyConj}
                          r={6.5}
                          fill="var(--paper-card)"
                          stroke="var(--pen-input)"
                          strokeWidth="2.4"
                        />
                      </g>
                    )}
                  </g>
                );
              })}

              {/* Poles (×) */}
              {config.poles.map((p) => {
                const px = toSvgX(p.re, planeBound);
                const py = toSvgY(p.im, planeBound);
                const pyConj = toSvgY(-p.im, planeBound);
                const drawX = (xPos: number, yPos: number, flipped: boolean) => (
                  <g
                    style={{ cursor: tool === 'drag' ? 'grab' : 'crosshair' }}
                    onPointerDown={(e) => handleRootPointerDown(e, 'pole', p.id, flipped)}
                  >
                    <circle cx={xPos} cy={yPos} r={14} fill="transparent" />
                    <line
                      x1={xPos - 5.8}
                      y1={yPos - 5.8}
                      x2={xPos + 5.8}
                      y2={yPos + 5.8}
                      stroke="var(--pen-output)"
                      strokeWidth="2.6"
                      strokeLinecap="round"
                    />
                    <line
                      x1={xPos + 5.8}
                      y1={yPos - 5.8}
                      x2={xPos - 5.8}
                      y2={yPos + 5.8}
                      stroke="var(--pen-output)"
                      strokeWidth="2.6"
                      strokeLinecap="round"
                    />
                  </g>
                );
                return (
                  <g key={p.id}>
                    {drawX(px, py, false)}
                    {p.conjugatePair && Math.abs(p.im) > 1e-5 && drawX(px, pyConj, true)}
                  </g>
                );
              })}
            </svg>
          </div>

          <span className="mono tabular" style={{ fontSize: '0.8rem', color: 'var(--ink-secondary)' }}>
            {hoverInfo}
          </span>
        </div>

        <div className="signal-props-strip" aria-label="Laplace ROC and stability telemetry">
          <span className="signal-prop-item">
            <span className="signal-prop-label">ROC</span>
            <span className="signal-prop-val">{result.rocLabel}</span>
          </span>
          <span className="signal-prop-item">
            <span className="signal-prop-label">Causality</span>
            <span className="signal-prop-val">{result.isCausal ? 'Causal (right-sided)' : 'Non-Causal'}</span>
          </span>
          <span className="signal-prop-item">
            <span className="signal-prop-label">Peak |H(jω)|</span>
            <span className="signal-prop-val">
              {Number.isFinite(result.peakMag) ? `${formatCrosshairVal(result.peakMag)} @ ${result.peakOmega.toFixed(2)} rad/s` : '∞'}
            </span>
          </span>
          <span
            className="signal-prop-badge"
            style={
              result.isBiboStable
                ? undefined
                : {
                    background: 'var(--pen-output-wash)',
                    color: 'var(--pen-output-text)',
                    borderColor: 'var(--pen-output)',
                  }
            }
          >
            {result.isBiboStable ? 'BIBO Stable (jω ∈ ROC)' : 'Unstable (jω ∉ ROC or improper)'}
          </span>
        </div>

        <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
          <MarginNote noteKey={reactiveNote.key} text={reactiveNote.text} direction="up-left" />
        </div>

        <figcaption className="figure-caption">
          <strong>Fig. 1:</strong> Interactive <code className="mono">s</code>-plane (<code className="mono">±{planeBound}</code> span). Drag any{' '}
          <strong style={{ color: 'var(--pen-output-text)' }}>×</strong> pole across the{' '}
          <code className="mono">jω</code> imaginary axis (<code className="mono">Re(s) = 0</code>) to watch stability and vertical ROC shading update live.
        </figcaption>
      </figure>

      {/* Fig. 2: Imaginary-Axis CTFT Slice |H(jω)| */}
      <figure className="notebook-figure" aria-label="Fig. 2: Imaginary-axis frequency response">
        <div className="legend-strip">
          <div className="legend-items">
            <span className="legend-swatch-item">
              <svg width="22" height="8" viewBox="0 0 22 8" aria-hidden="true">
                <line x1="0" y1="4" x2="22" y2="4" stroke="var(--pen-output)" strokeWidth="2.4" />
              </svg>
              <span>{showDb ? '|H(jω)| (dB)' : '|H(jω)|'}</span>
            </span>
            <span className="mono tabular" style={{ fontSize: '0.78rem', color: 'var(--ink-muted)' }}>
              {result.isJOmegaInRoc ? 'Valid CTFT along Re(s) = 0' : 'Algebraic |H(jω)| only (jω ∉ ROC)'}
            </span>
          </div>

          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.4rem' }}>
            <button
              type="button"
              className="btn btn-sm"
              aria-pressed={showDb}
              onClick={() => onShowDbChange(!showDb)}
            >
              {showDb ? 'Scale: dB' : 'Scale: Linear'}
            </button>
            <button
              type="button"
              className="btn btn-sm"
              aria-pressed={lockAxes}
              onClick={() => setLockAxes((v) => !v)}
            >
              {lockAxes ? <Lock size={14} aria-hidden="true" /> : <Unlock size={14} aria-hidden="true" />}
              {lockAxes ? 'Lock Y' : 'Auto Y'}
            </button>
            {lockAxes && (
              <button
                type="button"
                className="btn btn-sm"
                onClick={() => setFitRevision((v) => v + 1)}
              >
                <Maximize2 size={14} aria-hidden="true" />
                Fit Y
              </button>
            )}
            <button type="button" className="btn btn-sm" onClick={() => handleExportPng('freq')}>
              <Download size={14} aria-hidden="true" />
              PNG
            </button>
          </div>
        </div>

        <div
          ref={freqCrosshair.stageRef}
          className="plot-stage"
          tabIndex={0}
          aria-label="Interactive imaginary-axis frequency magnitude plot H(jω)."
          {...freqCrosshair.stageHandlers}
          style={{ position: 'relative', width: '100%', height: 'clamp(205px, 24vh, 250px)' }}
        >
          <div ref={fig2Ref} style={{ width: '100%', height: '100%' }} />
          {!loadingPlot && (
            <>
              <div ref={freqCrosshair.lineRef} className="plot-crosshair-line" aria-hidden="true" />
              <div ref={freqCrosshair.dotRef} className="plot-crosshair-dot is-output" aria-hidden="true" />
              <div
                ref={freqCrosshair.pillRef}
                className="plot-crosshair-pill mono tabular"
                role="status"
                aria-live="polite"
              />
            </>
          )}
        </div>

        <figcaption className="figure-caption">
          <strong>Fig. 2:</strong> Magnitude response evaluated along the imaginary axis <code className="mono">s = jω</code> over{' '}
          <code className="mono">[−{freqRange[1].toFixed(1)}, +{freqRange[1].toFixed(1)}] rad/s</code>.
        </figcaption>
      </figure>

      {/* Fig. 3: Continuous-Time Impulse Response h(t) */}
      <figure className="notebook-figure" aria-label="Fig. 3: Continuous-time impulse response h(t)">
        <div className="legend-strip">
          <div className="legend-items">
            <span className="legend-swatch-item">
              <svg width="22" height="8" viewBox="0 0 22 8" aria-hidden="true">
                <line x1="0" y1="4" x2="22" y2="4" stroke="var(--pen-input)" strokeWidth="2.4" />
              </svg>
              <span>Re&#123;h(t)&#125;</span>
            </span>
            {result.hIsComplex && (
              <span className="legend-swatch-item">
                <svg width="22" height="8" viewBox="0 0 22 8" aria-hidden="true">
                  <line x1="0" y1="4" x2="22" y2="4" stroke="var(--pen-output)" strokeWidth="2" strokeDasharray="3 3" />
                </svg>
                <span>Im&#123;h(t)&#125;</span>
              </span>
            )}
            {Math.abs(result.directDeltaWeight) > 1e-6 && (
              <span className="mono tabular" style={{ fontSize: '0.82rem', color: 'var(--pen-output-text)' }}>
                + {Number(result.directDeltaWeight.toFixed(3))}·δ(t)
              </span>
            )}
          </div>

          <button type="button" className="btn btn-sm" onClick={() => handleExportPng('imp')}>
            <Download size={14} aria-hidden="true" />
            PNG
          </button>
        </div>

        <div
          ref={timeCrosshair.stageRef}
          className="plot-stage"
          tabIndex={0}
          aria-label="Interactive continuous-time impulse response h(t) plot."
          {...timeCrosshair.stageHandlers}
          style={{ position: 'relative', width: '100%', height: 'clamp(205px, 24vh, 250px)' }}
        >
          <div ref={fig3Ref} style={{ width: '100%', height: '100%' }} />
          {!loadingPlot && (
            <>
              <div ref={timeCrosshair.lineRef} className="plot-crosshair-line" aria-hidden="true" />
              <div ref={timeCrosshair.dotRef} className="plot-crosshair-dot" aria-hidden="true" />
              <div
                ref={timeCrosshair.pillRef}
                className="plot-crosshair-pill mono tabular"
                role="status"
                aria-live="polite"
              />
            </>
          )}
        </div>

        <figcaption className="figure-caption">
          <strong>Fig. 3:</strong> Closed-form inverse Laplace impulse response <code className="mono">h(t)</code> for ROC{' '}
          <code className="mono">{result.rocLabel}</code> (jump discontinuities broken with gaps;{' '}
          <code className="mono">u(0) = 0.5</code>; direct feedthrough impulses drawn symbolically).
        </figcaption>
      </figure>
    </div>
  );
}
