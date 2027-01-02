import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react';

export interface ScrubNumberHandle {
  setPreviewValue: (val: number) => void;
}

interface ScrubNumberProps {
  value: number;
  min: number;
  max: number;
  step: number;
  label: string;
  prefix?: string;
  suffix?: string;
  decimals?: number;
  accent?: 'input' | 'output';
  /** Optional CSS colour override so the dotted underline & text match the owning curve's hue. */
  accentColor?: string;
  /** Optional live preview callback during drag before committing on release. */
  onPreview?: (nextValue: number) => void;
  onChange: (nextValue: number) => void;
}

function decimalsForStep(step: number, explicit?: number): number {
  if (typeof explicit === 'number') return explicit;
  const s = step.toString();
  const dot = s.indexOf('.');
  return dot === -1 ? 0 : Math.min(4, s.length - dot - 1);
}

function snapAndClamp(raw: number, min: number, max: number, step: number, decimals: number): number {
  const clamped = Math.min(max, Math.max(min, raw));
  const safeStep = step > 0 ? step : 0.01;
  const snapped = Math.round((clamped - min) / safeStep) * safeStep + min;
  const bounded = Math.min(max, Math.max(min, snapped));
  return Number(bounded.toFixed(decimals));
}

/**
 * Directly scrubbable numeric readout: drag horizontally or use arrow keys
 * to adjust a parameter value with highlighter feedback on key changes.
 */
export const ScrubNumber = forwardRef<ScrubNumberHandle, ScrubNumberProps>(function ScrubNumber(
  {
    value,
    min,
    max,
    step,
    label,
    prefix = '',
    suffix = '',
    decimals,
    accent = 'input',
    accentColor,
    onPreview,
    onChange,
  },
  ref
) {
  const precision = decimalsForStep(step, decimals);
  const [isDragging, setIsDragging] = useState(false);
  const [highlighted, setHighlighted] = useState(false);
  const textRef = useRef<HTMLSpanElement | null>(null);
  const prevValueRef = useRef(value);
  const flashTimerRef = useRef<number | null>(null);
  const dragRef = useRef<{ startX: number; startVal: number; lastVal: number; active: boolean }>({
    startX: 0,
    startVal: value,
    lastVal: value,
    active: false,
  });

  useImperativeHandle(
    ref,
    () => ({
      setPreviewValue: (val: number) => {
        if (textRef.current) {
          const fmt = Number.isFinite(val) ? val.toFixed(precision) : String(val);
          textRef.current.textContent = `${prefix}${fmt}${suffix}`;
        }
      },
    }),
    [precision, prefix, suffix]
  );

  useEffect(() => {
    if (prevValueRef.current !== value) {
      prevValueRef.current = value;
      setHighlighted(true);
      if (flashTimerRef.current !== null) {
        window.clearTimeout(flashTimerRef.current);
      }
      flashTimerRef.current = window.setTimeout(() => {
        setHighlighted(false);
      }, 900);
    }
  }, [value]);

  useEffect(() => {
    return () => {
      if (flashTimerRef.current !== null) {
        window.clearTimeout(flashTimerRef.current);
      }
    };
  }, []);

  const handlePointerDown = (e: React.PointerEvent<HTMLSpanElement>) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    dragRef.current = { startX: e.clientX, startVal: value, lastVal: value, active: true };
    setIsDragging(true);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLSpanElement>) => {
    if (!dragRef.current.active) return;
    const span = Math.max(step, max - min);
    const fineFactor = e.shiftKey ? 0.2 : 1;
    const delta = ((e.clientX - dragRef.current.startX) / 140) * span * fineFactor;
    const next = snapAndClamp(dragRef.current.startVal + delta, min, max, step, precision);
    if (next !== dragRef.current.lastVal) {
      dragRef.current.lastVal = next;
      if (onPreview) {
        if (textRef.current) {
          textRef.current.textContent = `${prefix}${next.toFixed(precision)}${suffix}`;
        }
        onPreview(next);
      } else {
        onChange(next);
      }
    }
  };

  const endDrag = () => {
    if (!dragRef.current.active) return;
    const finalVal = dragRef.current.lastVal;
    dragRef.current.active = false;
    setIsDragging(false);
    if (onPreview && finalVal !== value) {
      onChange(finalVal);
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLSpanElement>) => {
    const mult = e.shiftKey ? 5 : 1;
    let next: number | null = null;
    if (e.key === 'ArrowRight' || e.key === 'ArrowUp') {
      next = snapAndClamp(value + step * mult, min, max, step, precision);
    } else if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') {
      next = snapAndClamp(value - step * mult, min, max, step, precision);
    } else if (e.key === 'PageUp') {
      next = snapAndClamp(value + step * 10, min, max, step, precision);
    } else if (e.key === 'PageDown') {
      next = snapAndClamp(value - step * 10, min, max, step, precision);
    } else if (e.key === 'Home') {
      next = min;
    } else if (e.key === 'End') {
      next = max;
    }
    if (next !== null) {
      e.preventDefault();
      if (next !== value) onChange(next);
    }
  };

  const formatted = Number.isFinite(value) ? value.toFixed(precision) : String(value);

  return (
    <span
      ref={textRef}
      role="slider"
      tabIndex={0}
      aria-label={`Scrub ${label}. Drag horizontally or press Left/Right arrow keys.`}
      aria-valuemin={min}
      aria-valuemax={max}
      aria-valuenow={value}
      title="Drag horizontally or use arrow keys to adjust"
      style={
        accentColor
          ? { color: accentColor, borderBottomColor: accentColor }
          : undefined
      }
      className={`scrub-number mono tabular${isDragging ? ' is-dragging' : ''}${
        highlighted ? ' is-highlighted' : ''
      }${accent === 'output' && !accentColor ? ' is-output-accent' : ''}`}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={endDrag}
      onPointerCancel={endDrag}
      onKeyDown={handleKeyDown}
    >
      {prefix}
      {formatted}
      {suffix}
    </span>
  );
});
