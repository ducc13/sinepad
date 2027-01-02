import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Download, MoreHorizontal, RotateCcw, Table } from 'lucide-react';
import { useTheme } from '../../context/ThemeContext';
import { decimateSeriesMinMax } from '../../core/signal/decimate';

export interface CanvasSeries {
  id: string;
  label: string;
  mode: 'ct' | 'dt';
  color: string;
  visible: boolean;
  dashed?: boolean;
  lineWidth?: number;
  xValues: number[];
  yValues: number[];
  discontinuityIndices?: number[];
  diracs?: Array<{ position: number; weight: number; label: string }>;
}

export interface CanvasComponentOverlay {
  freq: number;
  amp: number;
  phaseRad: number;
  color: string;
  label: string;
  domain: 'ct' | 'dt';
}

export interface SignalCanvasProps {
  series: CanvasSeries[];
  defaultXRange: [number, number];
  defaultYRange: [number, number];
  xLabel: string;
  yLabel: string;
  ariaLabel: string;
  verticalCursorX?: number | null;
  highlightOverlay?: CanvasComponentOverlay | null;
  onHoverX?: (x: number | null) => void;
  exportFilename?: string;
  emptyMessage?: string;
  errorMessage?: string;
  errorHint?: string;
  tableTitle?: string;
  onFrameSample?: (deltaMs: number) => void;
}

const PAD_LEFT = 52;
const PAD_RIGHT = 14;
const PAD_TOP = 14;
const PAD_BOTTOM = 34;

function readToken(name: string, fallback: string): string {
  if (typeof window === 'undefined') return fallback;
  const val = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  return val || fallback;
}

function niceTicks(min: number, max: number, approxCount: number): number[] {
  const span = max - min;
  if (!Number.isFinite(span) || span <= 1e-12) return [min];
  const rawStep = span / Math.max(2, approxCount);
  const mag = Math.pow(10, Math.floor(Math.log10(rawStep)));
  const norm = rawStep / mag;
  const niceMult = norm < 1.5 ? 1 : norm < 3.2 ? 2 : norm < 7 ? 5 : 10;
  const step = niceMult * mag;
  const start = Math.ceil(min / step - 1e-9) * step;
  const ticks: number[] = [];
  for (let v = start; v <= max + step * 1e-6; v += step) {
    const clean = Math.abs(v) < step * 1e-6 ? 0 : Number(v.toPrecision(6));
    ticks.push(clean);
    if (ticks.length > 40) break;
  }
  return ticks;
}

function formatTick(v: number): string {
  if (Math.abs(v) < 1e-10) return '0';
  const av = Math.abs(v);
  if (av >= 1000 || av < 0.01) return v.toExponential(1);
  if (Number.isInteger(v)) return String(v);
  if (av >= 10) return Number(v.toFixed(1)).toString();
  return Number(v.toFixed(2)).toString();
}

function binarySearchNearest(arr: number[], target: number): number {
  const n = arr.length;
  if (n === 0) return -1;
  let lo = 0;
  let hi = n - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (arr[mid] < target) lo = mid + 1;
    else hi = mid;
  }
  if (lo > 0 && Math.abs(arr[lo - 1] - target) < Math.abs(arr[lo] - target)) {
    return lo - 1;
  }
  return lo;
}

export function SignalCanvas({
  series,
  defaultXRange,
  defaultYRange,
  xLabel,
  yLabel,
  ariaLabel,
  verticalCursorX = null,
  highlightOverlay = null,
  onHoverX,
  exportFilename = 'sinepad-plot',
  emptyMessage,
  errorMessage,
  errorHint,
  tableTitle = 'Sampled values',
  onFrameSample,
}: SignalCanvasProps) {
  const { theme } = useTheme();
  const stageRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  const [showTable, setShowTable] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const [readoutText, setReadoutText] = useState<string>('');
  const moreWrapRef = useRef<HTMLDivElement | null>(null);
  const [hoverState, setHoverState] = useState<{
    xVal: number;
    yVal: number;
    color: string;
  } | null>(null);

  // Viewport kept in refs for 60/120fps lock-free pan/pinch without React re-renders
  const viewXRef = useRef<[number, number]>([...defaultXRange]);
  const viewYRef = useRef<[number, number]>([...defaultYRange]);
  const userNavigatedRef = useRef(false);

  // Latest render props stored in ref so RAF draw callback never invalidates ResizeObserver
  const renderStateRef = useRef({
    series,
    xLabel,
    yLabel,
    hoverState,
    verticalCursorX,
    highlightOverlay,
    theme,
    onFrameSample,
  });
  renderStateRef.current = {
    series,
    xLabel,
    yLabel,
    hoverState,
    verticalCursorX,
    highlightOverlay,
    theme,
    onFrameSample,
  };

  // Animation state for smooth signal toggle fade + pan/zoom render scheduling
  const alphaMapRef = useRef<Map<string, number>>(new Map());
  const rafIdRef = useRef<number | null>(null);
  const lastFrameTsRef = useRef<number>(0);

  // Pointer & two-finger touch gesture tracking
  const pointersRef = useRef<Map<number, { x: number; y: number }>>(new Map());
  const dragOriginRef = useRef<{
    startX: number;
    startY: number;
    viewX: [number, number];
    viewY: [number, number];
    moved: boolean;
  } | null>(null);
  const pinchOriginRef = useRef<{
    dist: number;
    midX: number;
    midY: number;
    viewX: [number, number];
    viewY: [number, number];
  } | null>(null);

  // Re-baseline view when signal count / bounds / mode structure changes
  const structureSig = `${defaultXRange[0]}|${defaultXRange[1]}|${series.length}|${series.map((s) => `${s.id}:${s.mode}`).join(',')}`;
  const prevStructSigRef = useRef(structureSig);
  if (prevStructSigRef.current !== structureSig) {
    prevStructSigRef.current = structureSig;
    userNavigatedRef.current = false;
  }
  if (!userNavigatedRef.current) {
    viewXRef.current = [...defaultXRange];
    viewYRef.current = [...defaultYRange];
  }

  const drawCanvas = useCallback((timestamp: number) => {
    rafIdRef.current = null;
    const canvas = canvasRef.current;
    const stage = stageRef.current;
    if (!canvas || !stage) return;

    const st = renderStateRef.current;
    if (lastFrameTsRef.current > 0 && st.onFrameSample) {
      const dt = timestamp - lastFrameTsRef.current;
      if (dt > 0 && dt < 500) st.onFrameSample(dt);
    }
    lastFrameTsRef.current = timestamp;

    const cssW = stage.clientWidth;
    const cssH = stage.clientHeight;
    if (cssW < 20 || cssH < 20) return;

    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const targetW = Math.round(cssW * dpr);
    const targetH = Math.round(cssH * dpr);
    if (canvas.width !== targetW || canvas.height !== targetH) {
      canvas.width = targetW;
      canvas.height = targetH;
    }

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

    ctx.save();
    ctx.scale(dpr, dpr);
    ctx.clearRect(0, 0, cssW, cssH);

    const plotW = Math.max(20, cssW - PAD_LEFT - PAD_RIGHT);
    const plotH = Math.max(20, cssH - PAD_TOP - PAD_BOTTOM);

    const [xMin, xMax] = viewXRef.current;
    const [yMin, yMax] = viewYRef.current;
    const xSpan = Math.max(1e-12, xMax - xMin);
    const ySpan = Math.max(1e-12, yMax - yMin);

    const toPxX = (xv: number) => PAD_LEFT + ((xv - xMin) / xSpan) * plotW;
    const toPxY = (yv: number) => PAD_TOP + (1 - (yv - yMin) / ySpan) * plotH;

    const paperBg = readToken('--paper-card', '#fbfaf7');
    const gridColor = readToken('--plot-grid', '#c4d0cd');
    const axisStrong = readToken('--border-strong', 'rgba(31,36,48,0.28)');
    const inkColor = readToken('--ink', '#1f2430');
    const mutedInk = readToken('--ink-muted', '#555e6e');

    ctx.fillStyle = paperBg;
    ctx.fillRect(PAD_LEFT, PAD_TOP, plotW, plotH);

    const xTicks = niceTicks(xMin, xMax, Math.max(4, Math.floor(plotW / 86)));
    const yTicks = niceTicks(yMin, yMax, Math.max(3, Math.floor(plotH / 56)));

    ctx.lineWidth = 1;
    ctx.strokeStyle = gridColor;
    ctx.beginPath();
    for (const xt of xTicks) {
      const px = Math.round(toPxX(xt)) + 0.5;
      if (px >= PAD_LEFT && px <= PAD_LEFT + plotW) {
        ctx.moveTo(px, PAD_TOP);
        ctx.lineTo(px, PAD_TOP + plotH);
      }
    }
    for (const yt of yTicks) {
      const py = Math.round(toPxY(yt)) + 0.5;
      if (py >= PAD_TOP && py <= PAD_TOP + plotH) {
        ctx.moveTo(PAD_LEFT, py);
        ctx.lineTo(PAD_LEFT + plotW, py);
      }
    }
    ctx.stroke();

    // Zero axes inside plot region
    ctx.strokeStyle = axisStrong;
    ctx.lineWidth = 1.25;
    ctx.beginPath();
    if (yMin <= 0 && yMax >= 0) {
      const y0 = Math.round(toPxY(0)) + 0.5;
      ctx.moveTo(PAD_LEFT, y0);
      ctx.lineTo(PAD_LEFT + plotW, y0);
    }
    if (xMin <= 0 && xMax >= 0) {
      const x0 = Math.round(toPxX(0)) + 0.5;
      ctx.moveTo(x0, PAD_TOP);
      ctx.lineTo(x0, PAD_TOP + plotH);
    }
    ctx.stroke();

    // Clip curves strictly inside plot rectangle
    ctx.save();
    ctx.beginPath();
    ctx.rect(PAD_LEFT, PAD_TOP, plotW, plotH);
    ctx.clip();

    let needsAnotherAnimFrame = false;

    // Linked frequency sinusoidal component overlay (from hovering Frequency view)
    if (st.highlightOverlay && Number.isFinite(st.highlightOverlay.freq)) {
      const ov = st.highlightOverlay;
      const amp = Math.max(0.08, Math.min(Math.abs(ov.amp), ySpan * 0.45));
      ctx.save();
      ctx.globalAlpha = 0.72;
      ctx.strokeStyle = ov.color;
      ctx.lineWidth = 1.7;
      ctx.setLineDash([6, 4]);
      ctx.beginPath();
      const steps = Math.min(260, Math.max(80, Math.floor(plotW / 3)));
      for (let i = 0; i <= steps; i++) {
        const t = xMin + (i / steps) * xSpan;
        const arg =
          ov.domain === 'dt'
            ? ov.freq * t + ov.phaseRad
            : 2 * Math.PI * ov.freq * t + ov.phaseRad;
        const py = toPxY(amp * Math.cos(arg));
        const px = toPxX(t);
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.stroke();
      ctx.restore();
    }

    const maxBuckets = Math.max(240, Math.floor(plotW * 1.1));
    for (const s of st.series) {
      const prevAlpha = alphaMapRef.current.get(s.id);
      const targetAlpha = s.visible ? 1 : 0;
      let alpha = targetAlpha;
      if (!prefersReduced && prevAlpha !== undefined && Math.abs(prevAlpha - targetAlpha) > 0.02) {
        alpha = prevAlpha + (targetAlpha - prevAlpha) * 0.28;
        alphaMapRef.current.set(s.id, alpha);
        needsAnotherAnimFrame = true;
      } else {
        alphaMapRef.current.set(s.id, targetAlpha);
      }

      if (alpha <= 0.01) continue;

      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.strokeStyle = s.color;
      ctx.fillStyle = s.color;
      ctx.lineWidth = s.lineWidth ?? 2.3;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      if (s.dashed) ctx.setLineDash([6, 4]);

      if (s.mode === 'ct') {
        const dec = decimateSeriesMinMax({
          xValues: s.xValues,
          yValues: s.yValues,
          discontinuityIndices: s.discontinuityIndices,
          xMin,
          xMax,
          maxBuckets,
        });
        ctx.beginPath();
        let penDown = false;
        for (let i = 0; i < dec.x.length; i++) {
          const xv = dec.x[i];
          const yv = dec.y[i];
          if (xv === null || yv === null || !Number.isFinite(yv)) {
            penDown = false;
            continue;
          }
          const px = toPxX(xv);
          const py = toPxY(yv);
          if (!penDown) {
            ctx.moveTo(px, py);
            penDown = true;
          } else {
            ctx.lineTo(px, py);
          }
        }
        ctx.stroke();

        if (s.discontinuityIndices && s.discontinuityIndices.length > 0 && s.xValues.length <= maxBuckets * 2) {
          ctx.setLineDash([]);
          for (const dIdx of s.discontinuityIndices) {
            const xv = s.xValues[dIdx];
            const yLeft = s.yValues[dIdx];
            const yRight = s.yValues[dIdx + 1];
            if (xv < xMin || xv > xMax) continue;
            if (Number.isFinite(yLeft)) {
              ctx.beginPath();
              ctx.fillStyle = paperBg;
              ctx.arc(toPxX(xv), toPxY(yLeft), 3.2, 0, Math.PI * 2);
              ctx.fill();
              ctx.stroke();
            }
            if (Number.isFinite(yRight) && dIdx + 1 < s.xValues.length) {
              ctx.beginPath();
              ctx.fillStyle = paperBg;
              ctx.arc(toPxX(s.xValues[dIdx + 1]), toPxY(yRight), 3.2, 0, Math.PI * 2);
              ctx.fill();
              ctx.stroke();
            }
          }
        }
      } else {
        const baseLineY = toPxY(0);
        ctx.setLineDash([]);
        ctx.lineWidth = 1.7;
        ctx.beginPath();
        for (let i = 0; i < s.xValues.length; i++) {
          const xv = s.xValues[i];
          const yv = s.yValues[i];
          if (xv < xMin - 1 || xv > xMax + 1 || !Number.isFinite(yv)) continue;
          const px = toPxX(xv);
          const py = toPxY(yv);
          ctx.moveTo(px, baseLineY);
          ctx.lineTo(px, py);
        }
        ctx.stroke();

        const stemRadius = plotW / Math.max(1, xSpan) > 12 ? 4.2 : 3.1;
        for (let i = 0; i < s.xValues.length; i++) {
          const xv = s.xValues[i];
          const yv = s.yValues[i];
          if (xv < xMin - 1 || xv > xMax + 1 || !Number.isFinite(yv)) continue;
          const px = toPxX(xv);
          const py = toPxY(yv);
          ctx.beginPath();
          ctx.arc(px, py, stemRadius, 0, Math.PI * 2);
          if (s.dashed) {
            ctx.fillStyle = paperBg;
            ctx.fill();
            ctx.stroke();
          } else {
            ctx.fillStyle = s.color;
            ctx.fill();
          }
        }
      }

      if (s.diracs && s.diracs.length > 0) {
        ctx.setLineDash([]);
        ctx.lineWidth = 2.4;
        const y0 = toPxY(0);
        for (const d of s.diracs) {
          if (d.position < xMin || d.position > xMax || !Number.isFinite(d.weight)) continue;
          const px = toPxX(d.position);
          const py = toPxY(d.weight);
          const dir = d.weight >= 0 ? 1 : -1;
          ctx.beginPath();
          ctx.moveTo(px, y0);
          ctx.lineTo(px, py);
          ctx.stroke();

          ctx.beginPath();
          ctx.moveTo(px, py);
          ctx.lineTo(px - 4.5, py + dir * 9);
          ctx.lineTo(px + 4.5, py + dir * 9);
          ctx.closePath();
          ctx.fillStyle = s.color;
          ctx.fill();

          ctx.font = '600 11px "JetBrains Mono", monospace';
          ctx.textAlign = 'center';
          ctx.textBaseline = d.weight >= 0 ? 'bottom' : 'top';
          ctx.fillText(`δ ${d.weight.toFixed(2).replace(/\.00$/, '')}`, px, py - dir * 5);
        }
      }

      ctx.restore();
    }

    const activeCursorX = st.hoverState ? st.hoverState.xVal : st.verticalCursorX;
    if (activeCursorX !== null && Number.isFinite(activeCursorX) && activeCursorX >= xMin && activeCursorX <= xMax) {
      const cx = Math.round(toPxX(activeCursorX)) + 0.5;
      ctx.save();
      ctx.strokeStyle = st.hoverState ? inkColor : mutedInk;
      ctx.lineWidth = 1.2;
      ctx.setLineDash([4, 3]);
      ctx.beginPath();
      ctx.moveTo(cx, PAD_TOP);
      ctx.lineTo(cx, PAD_TOP + plotH);
      ctx.stroke();
      ctx.restore();

      if (st.hoverState) {
        const cy = toPxY(st.hoverState.yVal);
        if (cy >= PAD_TOP && cy <= PAD_TOP + plotH) {
          ctx.save();
          ctx.beginPath();
          ctx.arc(cx, cy, 4.5, 0, Math.PI * 2);
          ctx.fillStyle = paperBg;
          ctx.fill();
          ctx.lineWidth = 2.5;
          ctx.strokeStyle = st.hoverState.color;
          ctx.stroke();
          ctx.restore();
        }
      }
    }

    ctx.restore(); // Unclip

    ctx.strokeStyle = axisStrong;
    ctx.lineWidth = 1;
    ctx.strokeRect(PAD_LEFT + 0.5, PAD_TOP + 0.5, plotW, plotH);

    ctx.font = '500 11px "JetBrains Mono", monospace';
    ctx.fillStyle = inkColor;

    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    for (const xt of xTicks) {
      const px = toPxX(xt);
      if (px < PAD_LEFT + 14 || px > PAD_LEFT + plotW - 14) continue;
      ctx.fillText(formatTick(xt), px, PAD_TOP + plotH + 5);
    }

    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    for (const yt of yTicks) {
      const py = toPxY(yt);
      if (py < PAD_TOP + 8 || py > PAD_TOP + plotH - 8) continue;
      ctx.fillText(formatTick(yt), PAD_LEFT - 6, py);
    }

    ctx.font = '500 12px "Hanken Grotesk", system-ui, sans-serif';
    ctx.fillStyle = mutedInk;
    ctx.textAlign = 'right';
    ctx.textBaseline = 'bottom';
    ctx.fillText(st.xLabel, PAD_LEFT + plotW, cssH - 2);

    ctx.save();
    ctx.translate(12, PAD_TOP + plotH / 2);
    ctx.rotate(-Math.PI / 2);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    ctx.fillText(st.yLabel, 0, 0);
    ctx.restore();

    ctx.restore();

    if (needsAnotherAnimFrame) {
      rafIdRef.current = window.requestAnimationFrame(drawCanvas);
    }
  }, []);

  const scheduleDraw = useCallback(() => {
    if (rafIdRef.current !== null) return;
    rafIdRef.current = window.requestAnimationFrame(drawCanvas);
  }, [drawCanvas]);

  useEffect(() => {
    scheduleDraw();
  }, [scheduleDraw, series, theme, hoverState, verticalCursorX, highlightOverlay, xLabel, yLabel]);

  // Clear stale hover marker when structure changes
  useEffect(() => {
    setHoverState(null);
    setReadoutText('');
  }, [structureSig]);

  // Non-passive wheel listener so zoom prevents page scroll without console warnings
  useEffect(() => {
    const stage = stageRef.current;
    if (!stage) return;

    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const rect = stage.getBoundingClientRect();
      const plotW = Math.max(20, rect.width - PAD_LEFT - PAD_RIGHT);
      const plotH = Math.max(20, rect.height - PAD_TOP - PAD_BOTTOM);

      const factor = Math.exp(e.deltaY * 0.0014);
      const [x0, x1] = viewXRef.current;
      const [y0, y1] = viewYRef.current;
      const u = Math.min(1, Math.max(0, (e.clientX - rect.left - PAD_LEFT) / plotW));
      const v = Math.min(1, Math.max(0, 1 - (e.clientY - rect.top - PAD_TOP) / plotH));

      const fx = x0 + u * (x1 - x0);
      const fy = y0 + v * (y1 - y0);
      const nxSpan = Math.max(1e-4, Math.min(1e5, (x1 - x0) * factor));
      const nySpan = Math.max(1e-4, Math.min(1e5, (y1 - y0) * factor));

      viewXRef.current = [fx - u * nxSpan, fx + (1 - u) * nxSpan];
      viewYRef.current = [fy - v * nySpan, fy + (1 - v) * nySpan];
      userNavigatedRef.current = true;
      scheduleDraw();
    };

    stage.addEventListener('wheel', onWheel, { passive: false });
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(() => scheduleDraw()) : null;
    ro?.observe(stage);

    return () => {
      stage.removeEventListener('wheel', onWheel);
      ro?.disconnect();
      if (rafIdRef.current !== null) {
        window.cancelAnimationFrame(rafIdRef.current);
        rafIdRef.current = null;
      }
    };
  }, [scheduleDraw]);

  const updateHoverAtClientPos = (clientX: number) => {
    const stage = stageRef.current;
    if (!stage) return;
    const rect = stage.getBoundingClientRect();
    const cssX = clientX - rect.left;
    const plotW = Math.max(20, rect.width - PAD_LEFT - PAD_RIGHT);
    if (cssX < PAD_LEFT || cssX > PAD_LEFT + plotW) {
      setHoverState(null);
      setReadoutText('');
      onHoverX?.(null);
      return;
    }

    const [xMin, xMax] = viewXRef.current;
    const xTarget = xMin + ((cssX - PAD_LEFT) / plotW) * (xMax - xMin);
    const primary = series.find((s) => s.visible && s.xValues.length > 0 && !s.dashed);
    if (!primary) {
      setHoverState(null);
      onHoverX?.(xTarget);
      return;
    }

    const idx = binarySearchNearest(primary.xValues, xTarget);
    if (idx < 0) return;
    const xv = primary.xValues[idx];
    const yv = primary.yValues[idx];
    if (!Number.isFinite(yv)) {
      setHoverState(null);
      onHoverX?.(xv);
      return;
    }

    setHoverState({ xVal: xv, yVal: yv, color: primary.color });
    setReadoutText(`${formatTick(xv)} , ${formatTick(yv)}`);
    onHoverX?.(xv);
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    const stage = stageRef.current;
    if (!stage) return;
    stage.setPointerCapture?.(e.pointerId);
    pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });

    if (pointersRef.current.size === 1) {
      dragOriginRef.current = {
        startX: e.clientX,
        startY: e.clientY,
        viewX: [...viewXRef.current],
        viewY: [...viewYRef.current],
        moved: false,
      };
      pinchOriginRef.current = null;
    } else if (pointersRef.current.size === 2) {
      const pts = Array.from(pointersRef.current.values());
      const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
      pinchOriginRef.current = {
        dist: Math.max(10, dist),
        midX: (pts[0].x + pts[1].x) / 2,
        midY: (pts[0].y + pts[1].y) / 2,
        viewX: [...viewXRef.current],
        viewY: [...viewYRef.current],
      };
      dragOriginRef.current = null;
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const stage = stageRef.current;
    if (!stage) return;
    const rect = stage.getBoundingClientRect();
    const plotW = Math.max(20, rect.width - PAD_LEFT - PAD_RIGHT);
    const plotH = Math.max(20, rect.height - PAD_TOP - PAD_BOTTOM);

    if (pointersRef.current.has(e.pointerId)) {
      pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    }

    if (pointersRef.current.size === 2 && pinchOriginRef.current) {
      const pts = Array.from(pointersRef.current.values());
      const dist = Math.max(10, Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y));
      const scale = pinchOriginRef.current.dist / dist;

      const [ox0, ox1] = pinchOriginRef.current.viewX;
      const [oy0, oy1] = pinchOriginRef.current.viewY;
      const u = Math.min(1, Math.max(0, (pinchOriginRef.current.midX - rect.left - PAD_LEFT) / plotW));
      const v = Math.min(1, Math.max(0, 1 - (pinchOriginRef.current.midY - rect.top - PAD_TOP) / plotH));

      const focusX = ox0 + u * (ox1 - ox0);
      const focusY = oy0 + v * (oy1 - oy0);
      const newSpanX = Math.max(1e-4, Math.min(1e5, (ox1 - ox0) * scale));
      const newSpanY = Math.max(1e-4, Math.min(1e5, (oy1 - oy0) * scale));

      viewXRef.current = [focusX - u * newSpanX, focusX + (1 - u) * newSpanX];
      viewYRef.current = [focusY - v * newSpanY, focusY + (1 - v) * newSpanY];
      userNavigatedRef.current = true;
      scheduleDraw();
      return;
    }

    if (dragOriginRef.current && pointersRef.current.size === 1) {
      const dx = e.clientX - dragOriginRef.current.startX;
      const dy = e.clientY - dragOriginRef.current.startY;
      if (Math.abs(dx) > 3 || Math.abs(dy) > 3) {
        dragOriginRef.current.moved = true;
      }
      if (dragOriginRef.current.moved) {
        const [ox0, ox1] = dragOriginRef.current.viewX;
        const [oy0, oy1] = dragOriginRef.current.viewY;
        const deltaDataX = (dx / plotW) * (ox1 - ox0);
        const deltaDataY = (dy / plotH) * (oy1 - oy0);
        viewXRef.current = [ox0 - deltaDataX, ox1 - deltaDataX];
        viewYRef.current = [oy0 + deltaDataY, oy1 + deltaDataY];
        userNavigatedRef.current = true;
        setHoverState(null);
        scheduleDraw();
        return;
      }
    }

    updateHoverAtClientPos(e.clientX);
  };

  const handlePointerUpOrCancel = (e: React.PointerEvent<HTMLDivElement>) => {
    pointersRef.current.delete(e.pointerId);
    if (pointersRef.current.size === 0) {
      if (dragOriginRef.current && !dragOriginRef.current.moved) {
        updateHoverAtClientPos(e.clientX);
      }
      dragOriginRef.current = null;
      pinchOriginRef.current = null;
    }
  };

  const handleResetView = () => {
    userNavigatedRef.current = false;
    viewXRef.current = [...defaultXRange];
    viewYRef.current = [...defaultYRange];
    scheduleDraw();
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const [x0, x1] = viewXRef.current;
    const [y0, y1] = viewYRef.current;
    const xSpan = x1 - x0;
    const ySpan = y1 - y0;

    if (e.key === 'ArrowLeft') {
      e.preventDefault();
      viewXRef.current = [x0 - xSpan * 0.1, x1 - xSpan * 0.1];
      userNavigatedRef.current = true;
      scheduleDraw();
    } else if (e.key === 'ArrowRight') {
      e.preventDefault();
      viewXRef.current = [x0 + xSpan * 0.1, x1 + xSpan * 0.1];
      userNavigatedRef.current = true;
      scheduleDraw();
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      viewYRef.current = [y0 + ySpan * 0.1, y1 + ySpan * 0.1];
      userNavigatedRef.current = true;
      scheduleDraw();
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      viewYRef.current = [y0 - ySpan * 0.1, y1 - ySpan * 0.1];
      userNavigatedRef.current = true;
      scheduleDraw();
    } else if (e.key === '+' || e.key === '=') {
      e.preventDefault();
      const cx = (x0 + x1) / 2;
      const cy = (y0 + y1) / 2;
      viewXRef.current = [cx - xSpan * 0.4, cx + xSpan * 0.4];
      viewYRef.current = [cy - ySpan * 0.4, cy + ySpan * 0.4];
      userNavigatedRef.current = true;
      scheduleDraw();
    } else if (e.key === '-' || e.key === '_') {
      e.preventDefault();
      const cx = (x0 + x1) / 2;
      const cy = (y0 + y1) / 2;
      viewXRef.current = [cx - xSpan * 0.625, cx + xSpan * 0.625];
      viewYRef.current = [cy - ySpan * 0.625, cy + ySpan * 0.625];
      userNavigatedRef.current = true;
      scheduleDraw();
    } else if (e.key === '0' || e.key === 'Home') {
      e.preventDefault();
      handleResetView();
    }
  };

  const handleExportPng = () => {
    const src = canvasRef.current;
    if (!src) return;
    const out = document.createElement('canvas');
    out.width = src.width;
    out.height = src.height;
    const ctx = out.getContext('2d');
    if (!ctx) return;
    ctx.fillStyle = readToken('--paper', '#f3f2ee');
    ctx.fillRect(0, 0, out.width, out.height);
    ctx.drawImage(src, 0, 0);
    const link = document.createElement('a');
    link.download = `${exportFilename}.png`;
    link.href = out.toDataURL('image/png');
    link.click();
  };

  useEffect(() => {
    if (!moreOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMoreOpen(false);
    };
    const onDown = (e: MouseEvent) => {
      if (moreWrapRef.current && !moreWrapRef.current.contains(e.target as Node)) {
        setMoreOpen(false);
      }
    };
    window.addEventListener('keydown', onKey);
    window.addEventListener('mousedown', onDown);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('mousedown', onDown);
    };
  }, [moreOpen]);

  const visibleSeries = useMemo(() => series.filter((s) => s.visible && s.xValues.length > 0), [series]);

  const tableRows = useMemo(() => {
    const primary = visibleSeries[0];
    if (!primary) return [];
    const n = primary.xValues.length;
    const step = Math.max(1, Math.floor(n / 18));
    const rows: Array<{ x: string; y: string }> = [];
    for (let i = 0; i < n && rows.length < 18; i += step) {
      rows.push({
        x: formatTick(primary.xValues[i]),
        y: Number.isFinite(primary.yValues[i]) ? primary.yValues[i].toFixed(4) : 'NaN',
      });
    }
    return rows;
  }, [visibleSeries]);

  const hasData = visibleSeries.length > 0;

  return (
    <div className="lab-canvas-frame">
      <div className="lab-canvas-head ui-sans">
        <div className="lab-canvas-legend">
          {visibleSeries.map((s) => (
            <span key={s.id} className="lab-legend-chip">
              {s.dashed ? (
                <svg width="16" height="6" viewBox="0 0 16 6" aria-hidden="true">
                  <line x1="0" y1="3" x2="16" y2="3" stroke={s.color} strokeWidth="2.2" strokeDasharray="4 2.5" />
                </svg>
              ) : (
                <span className="lab-legend-swatch" style={{ background: s.color }} aria-hidden="true" />
              )}
              <span className="mono">{s.label}</span>
            </span>
          ))}
        </div>

        <div className="lab-canvas-actions">
          {readoutText && (
            <span className="lab-readout-pill mono tabular" role="status" aria-live="polite">
              {readoutText}
            </span>
          )}
          <div className="lab-canvas-inline-actions">
            <button
              type="button"
              className="lab-icon-btn"
              onClick={handleResetView}
              title="Reset zoom & pan (0)"
              aria-label="Reset zoom and pan"
            >
              <RotateCcw size={14} aria-hidden="true" />
              <span>Reset</span>
            </button>
            <button
              type="button"
              className="lab-icon-btn"
              aria-expanded={showTable}
              onClick={() => setShowTable((v) => !v)}
              disabled={!hasData}
              title="Accessible sample table"
            >
              <Table size={14} aria-hidden="true" />
              <span>Table</span>
            </button>
            <button
              type="button"
              className="lab-icon-btn"
              onClick={handleExportPng}
              disabled={!hasData}
              title="Export plot as PNG"
            >
              <Download size={14} aria-hidden="true" />
              <span>PNG</span>
            </button>
          </div>

          <div className="lab-canvas-more-wrap" ref={moreWrapRef}>
            <button
              type="button"
              className="lab-icon-btn lab-canvas-more-btn"
              aria-label="Plot actions"
              aria-haspopup="menu"
              aria-expanded={moreOpen}
              onClick={() => setMoreOpen((v) => !v)}
            >
              <MoreHorizontal size={16} aria-hidden="true" />
            </button>

            {moreOpen && (
              <div className="lab-canvas-more-menu" role="menu" aria-label="Plot actions">
                <button
                  type="button"
                  role="menuitem"
                  className="lab-dropdown-item-row"
                  onClick={() => {
                    handleResetView();
                    setMoreOpen(false);
                  }}
                >
                  <span>Reset view</span>
                  <RotateCcw size={14} aria-hidden="true" />
                </button>
                <button
                  type="button"
                  role="menuitem"
                  className="lab-dropdown-item-row"
                  disabled={!hasData}
                  onClick={() => {
                    setShowTable((v) => !v);
                    setMoreOpen(false);
                  }}
                >
                  <span>{showTable ? 'Hide table' : 'Sample table'}</span>
                  <Table size={14} aria-hidden="true" />
                </button>
                <button
                  type="button"
                  role="menuitem"
                  className="lab-dropdown-item-row"
                  disabled={!hasData}
                  onClick={() => {
                    handleExportPng();
                    setMoreOpen(false);
                  }}
                >
                  <span>Export PNG</span>
                  <Download size={14} aria-hidden="true" />
                </button>
              </div>
            )}
          </div>
        </div>
      </div>

      <div
        ref={stageRef}
        className="lab-canvas-stage"
        tabIndex={0}
        aria-label={ariaLabel}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUpOrCancel}
        onPointerCancel={handlePointerUpOrCancel}
        onPointerLeave={() => {
          if (pointersRef.current.size === 0) {
            setHoverState(null);
            setReadoutText('');
            onHoverX?.(null);
          }
        }}
        onKeyDown={handleKeyDown}
      >
        {!hasData ? (
          <div className="lab-canvas-empty ui-sans">
            <strong>{errorMessage || emptyMessage || 'No visible signal to display'}</strong>
            {errorHint && <span>{errorHint}</span>}
          </div>
        ) : (
          <canvas ref={canvasRef} className="lab-canvas-el" />
        )}
      </div>

      {showTable && hasData && (
        <div className="lab-table-wrap">
          <table className="ui-sans lab-data-table">
            <caption>{tableTitle}</caption>
            <thead>
              <tr>
                <th>{xLabel}</th>
                <th>{visibleSeries[0]?.label ?? yLabel}</th>
              </tr>
            </thead>
            <tbody className="mono tabular">
              {tableRows.map((row, i) => (
                <tr key={i}>
                  <td>{row.x}</td>
                  <td>{row.y}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
