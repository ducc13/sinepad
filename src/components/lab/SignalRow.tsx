import { memo, useCallback, useEffect, useRef, useState } from 'react';
import { ChevronDown, ChevronRight, Eye, EyeOff, Sliders, Trash2 } from 'lucide-react';
import { MAX_EXPR_LENGTH, MAX_SAMPLES } from '../../core/math/conventions';
import { LAB_CURVE_PALETTE, getLabCurveColor, getLabCurveTextColor } from '../../core/signal/labPalette';
import type { EvaluatedSignal, SignalDefinition, SignalParameter } from '../../core/signal/types';
import { ScrubNumber, type ScrubNumberHandle } from '../ScrubNumber';
import { useTheme } from '../../context/ThemeContext';

export interface LabSignalItem {
  id: string;
  colorIndex: number;
  visible: boolean;
  definition: SignalDefinition;
}

interface ParamSliderRowProps {
  signalId: string;
  param: SignalParameter;
  curveColor: string;
  scrubTextColor: string;
  onParamPreview: (signalId: string, paramName: string, nextValue: number) => void;
  onParamCommit: (signalId: string, paramName: string, nextValue: number) => void;
  onBoundsChange: (paramName: string, patch: Partial<SignalParameter>) => void;
}

const ParamSliderRow = memo(function ParamSliderRow({
  signalId,
  param,
  curveColor,
  scrubTextColor,
  onParamPreview,
  onParamCommit,
  onBoundsChange,
}: ParamSliderRowProps) {
  const [rangeOpen, setRangeOpen] = useState(false);
  const rangeInputRef = useRef<HTMLInputElement | null>(null);
  const scrubRef = useRef<ScrubNumberHandle | null>(null);
  const isDraggingRef = useRef(false);
  const idleTimerRef = useRef<number | null>(null);
  const latestValRef = useRef(param.value);

  // Sync uncontrolled range DOM value when committed param changes externally (e.g. preset load or bounds edit)
  useEffect(() => {
    if (!isDraggingRef.current && rangeInputRef.current) {
      rangeInputRef.current.value = String(param.value);
      latestValRef.current = param.value;
    }
  }, [param.value, param.min, param.max, param.step]);

  useEffect(() => {
    return () => {
      if (idleTimerRef.current !== null) {
        window.clearTimeout(idleTimerRef.current);
      }
    };
  }, []);

  const flushCommit = useCallback(() => {
    if (idleTimerRef.current !== null) {
      window.clearTimeout(idleTimerRef.current);
      idleTimerRef.current = null;
    }
    const finalVal = latestValRef.current;
    isDraggingRef.current = false;
    onParamCommit(signalId, param.name, finalVal);
  }, [onParamCommit, signalId, param.name]);

  const handleRangeInput = (e: React.ChangeEvent<HTMLInputElement>) => {
    const val = Number(e.target.value);
    if (!Number.isFinite(val)) return;
    latestValRef.current = val;
    scrubRef.current?.setPreviewValue(val);
    onParamPreview(signalId, param.name, val);

    if (idleTimerRef.current !== null) {
      window.clearTimeout(idleTimerRef.current);
      idleTimerRef.current = null;
    }
    // Only schedule 150ms idle commit when not holding pointer; pointerup flushes full-res on release
    if (!isDraggingRef.current) {
      idleTimerRef.current = window.setTimeout(flushCommit, 150);
    }
  };

  return (
    <div className="lab-slider-item">
      <div className="lab-slider-head">
        <label htmlFor={`${signalId}-p-${param.name}`} className="mono lab-slider-name">
          {param.name}
        </label>
        <div className="lab-slider-head-right">
          <ScrubNumber
            ref={scrubRef}
            value={param.value}
            min={param.min}
            max={param.max}
            step={param.step}
            label={`Value of ${param.name}`}
            accentColor={scrubTextColor}
            onPreview={(val) => {
              latestValRef.current = val;
              if (rangeInputRef.current) rangeInputRef.current.value = String(val);
              onParamPreview(signalId, param.name, val);
            }}
            onChange={(val) => {
              latestValRef.current = val;
              if (rangeInputRef.current) rangeInputRef.current.value = String(val);
              onParamCommit(signalId, param.name, val);
            }}
          />
          <button
            type="button"
            className="lab-range-toggle"
            aria-expanded={rangeOpen}
            aria-label={`Edit bounds for ${param.name}`}
            title="Edit slider min/max bounds"
            onClick={() => setRangeOpen((v) => !v)}
          >
            <Sliders size={12} aria-hidden="true" />
          </button>
        </div>
      </div>

      <input
        ref={rangeInputRef}
        id={`${signalId}-p-${param.name}`}
        type="range"
        min={param.min}
        max={param.max}
        step={param.step}
        defaultValue={param.value}
        style={{ accentColor: curveColor }}
        onPointerDown={() => {
          isDraggingRef.current = true;
        }}
        onPointerUp={flushCommit}
        onPointerCancel={flushCommit}
        onBlur={() => {
          if (idleTimerRef.current !== null || isDraggingRef.current) {
            flushCommit();
          }
        }}
        onChange={handleRangeInput}
      />

      {rangeOpen && (
        <div className="lab-bounds-editor">
          <label>
            <span>min</span>
            <input
              type="number"
              step="any"
              className="mono tabular"
              value={param.min}
              aria-label={`${param.name} minimum`}
              onChange={(e) => {
                const v = Number(e.target.value);
                if (Number.isFinite(v)) onBoundsChange(param.name, { min: v });
              }}
            />
          </label>
          <label>
            <span>max</span>
            <input
              type="number"
              step="any"
              className="mono tabular"
              value={param.max}
              aria-label={`${param.name} maximum`}
              onChange={(e) => {
                const v = Number(e.target.value);
                if (Number.isFinite(v)) onBoundsChange(param.name, { max: v });
              }}
            />
          </label>
        </div>
      )}
    </div>
  );
});

interface SignalRowProps {
  item: LabSignalItem;
  index: number;
  isSelected: boolean;
  canRemove: boolean;
  errorText?: string;
  autoHint?: string;
  capNotice?: string;
  onSelect: (id: string) => void;
  onUpdateDefinition: (id: string, patch: Partial<SignalDefinition>, clearPresetMeta?: boolean) => void;
  onParamPreview: (id: string, paramName: string, nextValue: number) => void;
  onParamCommit: (id: string, paramName: string, nextValue: number) => void;
  onDomainChange: (id: string, domain: 'ct' | 'dt') => void;
  onCycleColor: (id: string) => void;
  onToggleVisible: (id: string) => void;
  onRemove: (id: string) => void;
}

export const SignalRow = memo(function SignalRow({
  item,
  index,
  isSelected,
  canRemove,
  errorText,
  autoHint,
  capNotice,
  onSelect,
  onUpdateDefinition,
  onParamPreview,
  onParamCommit,
  onDomainChange,
  onCycleColor,
  onToggleVisible,
  onRemove,
}: SignalRowProps) {
  const { theme } = useTheme();
  const [showDomainOps, setShowDomainOps] = useState(false);

  const def = item.definition;
  const color = getLabCurveColor(item.colorIndex, theme);
  const scrubTextColor = getLabCurveTextColor(item.colorIndex, theme);
  const paletteEntry = LAB_CURVE_PALETTE[item.colorIndex % LAB_CURVE_PALETTE.length];

  const handleBoundsChange = useCallback(
    (paramName: string, nextPatch: Partial<SignalParameter>) => {
      const nextParams = def.params.map((p) => {
        if (p.name !== paramName) return p;
        const merged = { ...p, ...nextPatch };
        if (merged.max <= merged.min) {
          merged.max = merged.min + 1;
        }
        merged.value = Math.min(merged.max, Math.max(merged.min, merged.value));
        merged.step = Number(((merged.max - merged.min) / 100).toPrecision(2)) || 0.05;
        return merged;
      });
      onUpdateDefinition(item.id, { params: nextParams }, false);
    },
    [def.params, item.id, onUpdateDefinition]
  );

  const displayHint = autoHint || errorText;

  return (
    <div
      className={`lab-signal-row${isSelected ? ' is-selected' : ''}${!item.visible ? ' is-hidden' : ''}`}
      onFocus={() => onSelect(item.id)}
    >
      <div className="lab-signal-row-top">
        <button
          type="button"
          className="lab-swatch-btn"
          onClick={() => {
            onSelect(item.id);
            onCycleColor(item.id);
          }}
          aria-label={`Signal ${index + 1} colour ${paletteEntry.name}. Click to cycle curve colour`}
          title={`Colour: ${paletteEntry.name} (click to cycle)`}
        >
          <span
            className="lab-swatch-dot"
            style={{
              backgroundColor: item.visible ? color : 'transparent',
              borderColor: color,
            }}
          />
        </button>

        <div className="lab-expr-wrap">
          <div className="lab-expr-meta ui-sans">
            <span className="mono" style={{ fontSize: '0.76rem', color: 'var(--ink-muted)' }}>
              {def.domain === 'ct' ? `x${index + 1}(t)` : `x${index + 1}[n]`}
            </span>
            <div className="lab-domain-mini" role="group" aria-label={`Domain for signal ${index + 1}`}>
              <button
                type="button"
                className={def.domain === 'ct' ? 'is-active' : undefined}
                aria-pressed={def.domain === 'ct'}
                onClick={() => {
                  onSelect(item.id);
                  onDomainChange(item.id, 'ct');
                }}
              >
                CT
              </button>
              <button
                type="button"
                className={def.domain === 'dt' ? 'is-active' : undefined}
                aria-pressed={def.domain === 'dt'}
                onClick={() => {
                  onSelect(item.id);
                  onDomainChange(item.id, 'dt');
                }}
              >
                DT
              </button>
            </div>
          </div>

          <input
            type="text"
            className="lab-expr-input mono"
            value={def.expression}
            maxLength={MAX_EXPR_LENGTH + 20}
            spellCheck={false}
            autoCapitalize="none"
            autoCorrect="off"
            aria-label={`Expression for signal ${index + 1}`}
            placeholder={def.domain === 'ct' ? 'e.g. exp(-a*t)*cos(2*pi*f*t)*u(t)' : 'e.g. 0.8^n * u(n)'}
            onChange={(e) => {
              onSelect(item.id);
              onUpdateDefinition(item.id, { expression: e.target.value }, true);
            }}
          />
        </div>

        <div className="lab-row-actions">
          <button
            type="button"
            className="lab-row-icon-btn"
            aria-pressed={item.visible}
            aria-label={item.visible ? `Hide signal ${index + 1}` : `Show signal ${index + 1}`}
            title={item.visible ? 'Hide curve' : 'Show curve'}
            onClick={() => onToggleVisible(item.id)}
          >
            {item.visible ? <Eye size={16} aria-hidden="true" /> : <EyeOff size={16} aria-hidden="true" />}
          </button>

          {canRemove && (
            <button
              type="button"
              className="lab-row-icon-btn"
              aria-label={`Remove signal ${index + 1}`}
              title="Remove signal"
              onClick={() => onRemove(item.id)}
            >
              <Trash2 size={15} aria-hidden="true" />
            </button>
          )}
        </div>
      </div>

      {displayHint && (
        <div role="status" className="lab-row-feedback ui-sans">
          {displayHint}
        </div>
      )}

      {capNotice && (
        <div role="status" className="lab-row-cap ui-sans">
          {capNotice}
        </div>
      )}

      {def.params.length > 0 && (
        <div className="lab-sliders-list ui-sans">
          {def.params.map((p) => (
            <ParamSliderRow
              key={p.name}
              signalId={item.id}
              param={p}
              curveColor={color}
              scrubTextColor={scrubTextColor}
              onParamPreview={onParamPreview}
              onParamCommit={onParamCommit}
              onBoundsChange={handleBoundsChange}
            />
          ))}
        </div>
      )}

      <div className="lab-domain-disclosure ui-sans">
        <button
          type="button"
          className="lab-domain-toggle-btn"
          aria-expanded={showDomainOps}
          onClick={() => setShowDomainOps((v) => !v)}
        >
          {showDomainOps ? <ChevronDown size={14} aria-hidden="true" /> : <ChevronRight size={14} aria-hidden="true" />}
          <span>
            {def.domain === 'ct'
              ? `Window [${def.tMin}, ${def.tMax}] · ${def.numSamples} pts`
              : `Indices n ∈ [${def.nMin}, ${def.nMax}]`}
          </span>
        </button>

        {showDomainOps && (
          <div className="lab-domain-fields">
            {def.domain === 'ct' ? (
              <>
                <label>
                  <span>t min</span>
                  <input
                    type="number"
                    step="any"
                    className="mono tabular"
                    value={def.tMin}
                    onChange={(e) => onUpdateDefinition(item.id, { tMin: Number(e.target.value) }, false)}
                  />
                </label>
                <label>
                  <span>t max</span>
                  <input
                    type="number"
                    step="any"
                    className="mono tabular"
                    value={def.tMax}
                    onChange={(e) => onUpdateDefinition(item.id, { tMax: Number(e.target.value) }, false)}
                  />
                </label>
                <label>
                  <span>Points (≤{MAX_SAMPLES})</span>
                  <input
                    type="number"
                    min={10}
                    max={MAX_SAMPLES}
                    step={100}
                    className="mono tabular"
                    value={def.numSamples}
                    onChange={(e) =>
                      onUpdateDefinition(
                        item.id,
                        { numSamples: Math.max(10, Math.min(MAX_SAMPLES, Number(e.target.value) || 1000)) },
                        false
                      )
                    }
                  />
                </label>
              </>
            ) : (
              <>
                <label>
                  <span>n min</span>
                  <input
                    type="number"
                    step={1}
                    className="mono tabular"
                    value={def.nMin}
                    onChange={(e) => onUpdateDefinition(item.id, { nMin: Number(e.target.value) }, false)}
                  />
                </label>
                <label>
                  <span>n max</span>
                  <input
                    type="number"
                    step={1}
                    className="mono tabular"
                    value={def.nMax}
                    onChange={(e) => onUpdateDefinition(item.id, { nMax: Number(e.target.value) }, false)}
                  />
                </label>
              </>
            )}
          </div>
        )}
      </div>
    </div>
  );
});

export type { EvaluatedSignal };
