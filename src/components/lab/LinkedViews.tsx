import { forwardRef, useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react';
import { Info } from 'lucide-react';
import { useTheme } from '../../context/ThemeContext';
import { getLabCurveColor } from '../../core/signal/labPalette';
import type { EvaluatedSignal } from '../../core/signal/types';
import { useLabWorker } from '../../hooks/useLabWorker';
import type { LabViewMode, LabWorkerFreqEntry } from '../../workers/signalWorker';
import { SignalCanvas, type CanvasComponentOverlay, type CanvasSeries } from './SignalCanvas';
import type { LabSignalItem } from './SignalRow';

export interface LinkedViewsHandle {
  requestParamPreview: (signalId: string, paramName: string, nextValue: number) => void;
  getTimeResult: (signalId: string) => EvaluatedSignal | undefined;
}

interface LinkedViewsPanelProps {
  signals: LabSignalItem[];
  selectedId: string;
  viewMode: LabViewMode;
  complexMode: 're-im' | 'mag-phase';
  freqBoundsCtHz: [number, number];
  freqBoundsDtRad: [number, number];
  onErrorsChange?: (errors: Record<string, string | undefined>) => void;
  onFrameSample?: (deltaMs: number) => void;
}

function computeRangeFromSeries(series: CanvasSeries[]): {
  xRange: [number, number];
  yRange: [number, number];
} {
  let xMin = Infinity;
  let xMax = -Infinity;
  let yMin = Infinity;
  let yMax = -Infinity;

  for (const s of series) {
    if (!s.visible) continue;
    for (const xv of s.xValues) {
      if (Number.isFinite(xv)) {
        if (xv < xMin) xMin = xv;
        if (xv > xMax) xMax = xv;
      }
    }
    for (const yv of s.yValues) {
      if (Number.isFinite(yv)) {
        if (yv < yMin) yMin = yv;
        if (yv > yMax) yMax = yv;
      }
    }
    for (const d of s.diracs ?? []) {
      if (Number.isFinite(d.weight)) {
        yMin = Math.min(yMin, 0, d.weight);
        yMax = Math.max(yMax, 0, d.weight);
      }
    }
  }

  if (!Number.isFinite(xMin) || !Number.isFinite(xMax) || xMax <= xMin) {
    xMin = -5;
    xMax = 5;
  }
  if (!Number.isFinite(yMin) || !Number.isFinite(yMax)) {
    return { xRange: [xMin, xMax], yRange: [-1.5, 1.5] };
  }

  const span = yMax - yMin;
  if (span < 1e-6) {
    const pad = Math.max(1, Math.abs(yMax) * 0.25);
    return { xRange: [xMin, xMax], yRange: [yMin - pad, yMax + pad] };
  }

  if (yMin < 0 && yMax > 0) {
    const large = Math.max(Math.abs(yMin), Math.abs(yMax));
    const small = Math.min(Math.abs(yMin), Math.abs(yMax));
    if (small / large >= 0.15) {
      const b = large * 1.16;
      return { xRange: [xMin, xMax], yRange: [-b, b] };
    }
  }

  const pad = span * 0.16;
  return {
    xRange: [xMin, xMax],
    yRange: [yMin >= 0 && yMin <= span * 0.05 ? -yMax * 0.12 : yMin - pad, yMax + pad],
  };
}

function findNearestIndex(arr: number[], target: number): number {
  if (arr.length === 0) return -1;
  let lo = 0;
  let hi = arr.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (arr[mid] < target) lo = mid + 1;
    else hi = mid;
  }
  if (lo > 0 && Math.abs(arr[lo - 1] - target) < Math.abs(arr[lo] - target)) return lo - 1;
  return lo;
}

/**
 * Owns worker evaluation state so live slider preview updates never re-render the
 * parent PlaygroundPage, SignalDrawer, toolbar, or Explain drawer.
 */
export const LinkedViewsPanel = forwardRef<LinkedViewsHandle, LinkedViewsPanelProps>(
  function LinkedViewsPanel(
    {
      signals,
      selectedId,
      viewMode,
      complexMode,
      freqBoundsCtHz,
      freqBoundsDtRad,
      onErrorsChange,
      onFrameSample,
    },
    ref
  ) {
    const workerInputs = useMemo(
      () =>
        signals.map((s) => ({
          id: s.id,
          colorIndex: s.colorIndex,
          visible: s.visible,
          definition: s.definition,
        })),
      [signals]
    );

    const { timeResults, freqResults, computingFreq, requestParamPreview } = useLabWorker(
      workerInputs,
      viewMode,
      freqBoundsCtHz,
      freqBoundsDtRad
    );

    const timeResultsRef = useRef(timeResults);
    timeResultsRef.current = timeResults;

    useImperativeHandle(
      ref,
      () => ({
        requestParamPreview,
        getTimeResult: (id: string) => timeResultsRef.current[id],
      }),
      [requestParamPreview]
    );

    const lastErrorSigRef = useRef('');
    useEffect(() => {
      if (!onErrorsChange) return;
      const errMap: Record<string, string | undefined> = {};
      const parts: string[] = [];
      for (const s of signals) {
        const err = timeResults[s.id]?.error?.hint || timeResults[s.id]?.error?.message;
        if (err) {
          errMap[s.id] = err;
          parts.push(`${s.id}:${err}`);
        }
      }
      const nextSig = parts.join('|');
      if (nextSig !== lastErrorSigRef.current) {
        lastErrorSigRef.current = nextSig;
        onErrorsChange(errMap);
      }
    }, [timeResults, signals, onErrorsChange]);

    return (
      <LinkedViews
        signals={signals}
        selectedId={selectedId}
        viewMode={viewMode}
        complexMode={complexMode}
        timeResults={timeResults}
        freqResults={freqResults}
        computingFreq={computingFreq}
        freqBoundsCtHz={freqBoundsCtHz}
        freqBoundsDtRad={freqBoundsDtRad}
        onFrameSample={onFrameSample}
      />
    );
  }
);

interface LinkedViewsProps {
  signals: LabSignalItem[];
  selectedId: string;
  viewMode: LabViewMode;
  complexMode: 're-im' | 'mag-phase';
  timeResults: Record<string, EvaluatedSignal>;
  freqResults: Record<string, LabWorkerFreqEntry>;
  computingFreq: boolean;
  freqBoundsCtHz: [number, number];
  freqBoundsDtRad: [number, number];
  onFrameSample?: (deltaMs: number) => void;
}

export function LinkedViews({
  signals,
  selectedId,
  viewMode,
  complexMode,
  timeResults,
  freqResults,
  computingFreq,
  freqBoundsCtHz,
  freqBoundsDtRad,
  onFrameSample,
}: LinkedViewsProps) {
  const { theme } = useTheme();
  const [hoveredFreqX, setHoveredFreqX] = useState<number | null>(null);

  const selectedSignal = signals.find((s) => s.id === selectedId) ?? signals[0];
  const hasAnyCt = signals.some((s) => s.visible && s.definition.domain === 'ct');
  const hasAnyDt = signals.some((s) => s.visible && s.definition.domain === 'dt');

  // Build Time Canvas series with single curve colour per signal
  const timeSeries = useMemo<CanvasSeries[]>(() => {
    const list: CanvasSeries[] = [];
    for (let i = 0; i < signals.length; i++) {
      const sig = signals[i];
      const evalSig = timeResults[sig.id];
      if (!evalSig || evalSig.error || evalSig.xValues.length === 0) continue;
      const color = getLabCurveColor(sig.colorIndex, theme);
      const baseLabel = sig.definition.domain === 'ct' ? `x${i + 1}(t)` : `x${i + 1}[n]`;

      if (!evalSig.isComplex) {
        list.push({
          id: `${sig.id}-re`,
          label: baseLabel,
          mode: sig.definition.domain,
          color,
          visible: sig.visible,
          lineWidth: sig.id === selectedId ? 2.5 : 2,
          xValues: evalSig.xValues,
          yValues: evalSig.re,
          discontinuityIndices: evalSig.discontinuityIndices,
          diracs: evalSig.diracs,
        });
      } else if (complexMode === 're-im') {
        list.push({
          id: `${sig.id}-re`,
          label: `Re{${baseLabel}}`,
          mode: sig.definition.domain,
          color,
          visible: sig.visible,
          lineWidth: 2.3,
          xValues: evalSig.xValues,
          yValues: evalSig.re,
          discontinuityIndices: evalSig.discontinuityIndices,
          diracs: evalSig.diracs,
        });
        list.push({
          id: `${sig.id}-im`,
          label: `Im{${baseLabel}}`,
          mode: sig.definition.domain,
          color,
          visible: sig.visible,
          dashed: true,
          lineWidth: 1.8,
          xValues: evalSig.xValues,
          yValues: evalSig.im,
          discontinuityIndices: evalSig.discontinuityIndices,
        });
      } else {
        const mag = evalSig.re.map((r, idx) =>
          Number.isFinite(r) && Number.isFinite(evalSig.im[idx]) ? Math.hypot(r, evalSig.im[idx]) : NaN
        );
        list.push({
          id: `${sig.id}-mag`,
          label: `|${baseLabel}|`,
          mode: sig.definition.domain,
          color,
          visible: sig.visible,
          lineWidth: 2.3,
          xValues: evalSig.xValues,
          yValues: mag,
          discontinuityIndices: evalSig.discontinuityIndices,
          diracs: evalSig.diracs,
        });
      }
    }
    return list;
  }, [signals, timeResults, theme, selectedId, complexMode]);

  const timeBounds = useMemo(() => {
    const computed = computeRangeFromSeries(timeSeries);
    if (selectedSignal) {
      const def = selectedSignal.definition;
      const defaultX: [number, number] =
        def.domain === 'ct' ? [def.tMin, def.tMax] : [def.nMin - 0.5, def.nMax + 0.5];
      if (timeSeries.length === 0) {
        return { xRange: defaultX, yRange: [-1.5, 1.5] as [number, number] };
      }
    }
    return computed;
  }, [timeSeries, selectedSignal]);

  // Build Frequency Canvas series using the SAME curve colour per signal
  const freqSeries = useMemo<CanvasSeries[]>(() => {
    const list: CanvasSeries[] = [];
    for (let i = 0; i < signals.length; i++) {
      const sig = signals[i];
      const entry = freqResults[sig.id];
      if (!entry) continue;
      const color = getLabCurveColor(sig.colorIndex, theme);
      const labelPrefix = entry.domain === 'ct' ? `X${i + 1}(f)` : `X${i + 1}(e^jω)`;

      if (entry.domain === 'ct' && entry.ctft && !entry.ctft.error) {
        const r = entry.ctft;
        if (complexMode === 're-im') {
          list.push({
            id: `${sig.id}-fre`,
            label: `Re{${labelPrefix}}`,
            mode: 'ct',
            color,
            visible: sig.visible,
            lineWidth: 2.2,
            xValues: r.freqValues,
            yValues: r.numRe,
          });
          list.push({
            id: `${sig.id}-fim`,
            label: `Im{${labelPrefix}}`,
            mode: 'ct',
            color,
            visible: sig.visible,
            dashed: true,
            lineWidth: 1.7,
            xValues: r.freqValues,
            yValues: r.numIm,
          });
        } else {
          list.push({
            id: `${sig.id}-fmag`,
            label: `|${labelPrefix}|`,
            mode: 'ct',
            color,
            visible: sig.visible,
            lineWidth: 2.3,
            xValues: r.freqValues,
            yValues: r.numMag,
          });
        }
      } else if (entry.domain === 'dt' && entry.dtft && !entry.dtft.error) {
        const r = entry.dtft;
        if (complexMode === 're-im') {
          list.push({
            id: `${sig.id}-fre`,
            label: `Re{${labelPrefix}}`,
            mode: 'ct',
            color,
            visible: sig.visible,
            lineWidth: 2.2,
            xValues: r.freqValues,
            yValues: r.numRe,
          });
          list.push({
            id: `${sig.id}-fim`,
            label: `Im{${labelPrefix}}`,
            mode: 'ct',
            color,
            visible: sig.visible,
            dashed: true,
            lineWidth: 1.7,
            xValues: r.freqValues,
            yValues: r.numIm,
          });
        } else {
          list.push({
            id: `${sig.id}-fmag`,
            label: `|${labelPrefix}|`,
            mode: 'ct',
            color,
            visible: sig.visible,
            lineWidth: 2.3,
            xValues: r.freqValues,
            yValues: r.numMag,
          });
        }
      }
    }
    return list;
  }, [signals, freqResults, theme, complexMode]);

  const freqBounds = useMemo(() => {
    const computed = computeRangeFromSeries(freqSeries);
    if (freqSeries.length === 0) {
      return {
        xRange: selectedSignal?.definition.domain === 'dt' ? freqBoundsDtRad : freqBoundsCtHz,
        yRange: [0, 2] as [number, number],
      };
    }
    return computed;
  }, [freqSeries, selectedSignal, freqBoundsCtHz, freqBoundsDtRad]);

  // Linked overlay: hovering a frequency highlights its sinusoidal component in Time view
  const timeOverlay = useMemo<CanvasComponentOverlay | null>(() => {
    if (hoveredFreqX === null || viewMode !== 'both') return null;
    const active = selectedSignal;
    if (!active || !active.visible) return null;
    const freqEntry = freqResults[active.id];
    const timeEval = timeResults[active.id];
    if (!freqEntry || !timeEval || timeEval.error) return null;

    const color = getLabCurveColor(active.colorIndex, theme);
    if (freqEntry.domain === 'ct' && freqEntry.ctft) {
      const idx = findNearestIndex(freqEntry.ctft.freqValues, hoveredFreqX);
      if (idx < 0) return null;
      const re = freqEntry.ctft.numRe[idx] ?? 0;
      const im = freqEntry.ctft.numIm[idx] ?? 0;
      const mag = freqEntry.ctft.numMag[idx] ?? Math.hypot(re, im);
      const phaseRad = Math.atan2(im, re);
      const peakTime = Math.max(1, timeBounds.yRange[1] * 0.45);
      const maxSpec = Math.max(1e-6, ...freqEntry.ctft.numMag.filter(Number.isFinite));
      return {
        freq: hoveredFreqX,
        amp: (mag / maxSpec) * peakTime,
        phaseRad,
        color,
        label: `f = ${hoveredFreqX.toFixed(2)} Hz`,
        domain: 'ct',
      };
    }
    if (freqEntry.domain === 'dt' && freqEntry.dtft) {
      const idx = findNearestIndex(freqEntry.dtft.freqValues, hoveredFreqX);
      if (idx < 0) return null;
      const re = freqEntry.dtft.numRe[idx] ?? 0;
      const im = freqEntry.dtft.numIm[idx] ?? 0;
      const mag = freqEntry.dtft.numMag[idx] ?? Math.hypot(re, im);
      const phaseRad = Math.atan2(im, re);
      const peakTime = Math.max(1, timeBounds.yRange[1] * 0.45);
      const maxSpec = Math.max(1e-6, ...freqEntry.dtft.numMag.filter(Number.isFinite));
      return {
        freq: hoveredFreqX,
        amp: (mag / maxSpec) * peakTime,
        phaseRad,
        color,
        label: `ω = ${hoveredFreqX.toFixed(2)} rad`,
        domain: 'dt',
      };
    }
    return null;
  }, [hoveredFreqX, viewMode, selectedSignal, freqResults, timeResults, theme, timeBounds]);

  const selectedTimeEval = selectedSignal ? timeResults[selectedSignal.id] : undefined;

  const handleTimeHover = useCallback((_xv: number | null) => {}, []);

  const handleFreqHover = useCallback((fv: number | null) => {
    setHoveredFreqX(fv);
  }, []);

  const timeXLabel = hasAnyDt && !hasAnyCt ? 'n (sample)' : hasAnyCt && !hasAnyDt ? 't (s)' : 't / n';
  const freqXLabel = hasAnyDt && !hasAnyCt ? 'ω̂ (rad/sample)' : hasAnyCt && !hasAnyDt ? 'f (Hz)' : 'Frequency';

  return (
    <div className={`lab-views-grid${viewMode === 'both' ? ' is-split' : ''}`}>
      {(viewMode === 'time' || viewMode === 'both') && (
        <section className="lab-view-pane" aria-label="Time-domain signal plot">
          <div className="lab-pane-bar ui-sans">
            <span className="lab-pane-title">
              Time Domain
              {hoveredFreqX !== null && viewMode === 'both' && (
                <span className="lab-linked-hint mono">
                  · component @ {hoveredFreqX.toFixed(2)} {hasAnyDt && !hasAnyCt ? 'rad/sample' : 'Hz'}
                </span>
              )}
            </span>
          </div>

          <SignalCanvas
            series={timeSeries}
            defaultXRange={timeBounds.xRange}
            defaultYRange={timeBounds.yRange}
            xLabel={timeXLabel}
            yLabel="Amplitude"
            ariaLabel="Interactive time-domain waveform canvas. Drag to pan, scroll or pinch to zoom, hover or use arrow keys."
            highlightOverlay={timeOverlay}
            onHoverX={handleTimeHover}
            exportFilename="sinepad-time"
            errorMessage={selectedTimeEval?.error?.message}
            errorHint={selectedTimeEval?.error?.hint}
            tableTitle="Time-domain signal samples"
            onFrameSample={onFrameSample}
          />
        </section>
      )}

      {(viewMode === 'freq' || viewMode === 'both') && (
        <section className="lab-view-pane" aria-label="Frequency-domain spectrum plot">
          <div className="lab-pane-bar ui-sans">
            <span className="lab-pane-title">
              Frequency Domain ({hasAnyDt && !hasAnyCt ? 'DTFT' : 'CTFT'})
              {computingFreq && <span className="lab-linked-hint"> · updating…</span>}
            </span>
          </div>

          {/* Approximation notice stays visible inside the frequency view, never inside collapsed Explain drawer */}
          <div className="lab-approx-banner ui-sans" role="note">
            <Info size={14} aria-hidden="true" style={{ flexShrink: 0, marginTop: 2 }} />
            <span>
              {hasAnyCt && !hasAnyDt && (
                <>
                  <strong>Finite-window CTFT approximation:</strong> integrating over a finite <code className="mono">[tMin, tMax]</code> truncates slow tails (causing spectral leakage / Gibbs ripple), and discrete time sampling caps Nyquist frequency.
                </>
              )}
              {hasAnyDt && !hasAnyCt && (
                <>
                  <strong>DTFT approximation (2π-periodic):</strong> computed over finite <code className="mono">n ∈ [nMin, nMax]</code>; spectral energy repeats every <code className="mono">2π</code> rad/sample (Nyquist aliasing occurs past <code className="mono">±π</code>).
                </>
              )}
              {hasAnyCt && hasAnyDt && (
                <>
                  <strong>Mixed CTFT / DTFT numerical approximation:</strong> finite windows introduce leakage; CT axes are plotted in Hz while DT axes are plotted in rad/sample.
                </>
              )}
            </span>
          </div>

          <SignalCanvas
            series={freqSeries}
            defaultXRange={freqBounds.xRange}
            defaultYRange={freqBounds.yRange}
            xLabel={freqXLabel}
            yLabel={complexMode === 're-im' ? 'Re / Im' : '|X|'}
            ariaLabel="Interactive frequency-domain spectrum canvas. Hover or touch to highlight the corresponding component in the time view."
            verticalCursorX={hoveredFreqX}
            onHoverX={handleFreqHover}
            exportFilename="sinepad-spectrum"
            tableTitle="Frequency-domain spectrum samples"
            onFrameSample={onFrameSample}
          />
        </section>
      )}
    </div>
  );
}
