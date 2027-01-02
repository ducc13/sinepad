import { memo, useState } from 'react';
import { ChevronDown, ChevronRight, Eye, EyeOff, Sliders, Trash2 } from 'lucide-react';
import { MAX_EXPR_LENGTH, MAX_SAMPLES } from '../../core/math/conventions';
import { LAB_CURVE_PALETTE, getLabCurveColor } from '../../core/signal/labPalette';
import type { EvaluatedSignal, SignalDefinition, SignalParameter } from '../../core/signal/types';
import { ScrubNumber } from '../ScrubNumber';
import { useTheme } from '../../context/ThemeContext';

export interface LabSignalItem {
  id: string;
  colorIndex: number;
  visible: boolean;
  definition: SignalDefinition;
}

interface SignalRowProps {
  item: LabSignalItem;
  index: number;
  isSelected: boolean;
  canRemove: boolean;
  evaluated?: EvaluatedSignal;
  autoHint?: string;
  capNotice?: string;
  onSelect: () => void;
  onUpdateDefinition: (patch: Partial<SignalDefinition>, clearPresetMeta?: boolean) => void;
  onDomainChange: (domain: 'ct' | 'dt') => void;
  onCycleColor: () => void;
  onToggleVisible: () => void;
  onRemove: () => void;
}

export const SignalRow = memo(function SignalRow({
  item,
  index,
  isSelected,
  canRemove,
  evaluated,
  autoHint,
  capNotice,
  onSelect,
  onUpdateDefinition,
  onDomainChange,
  onCycleColor,
  onToggleVisible,
  onRemove,
}: SignalRowProps) {
  const { theme } = useTheme();
  const [showDomainOps, setShowDomainOps] = useState(false);
  const [editingRangeParam, setEditingRangeParam] = useState<string | null>(null);

  const def = item.definition;
  const color = getLabCurveColor(item.colorIndex, theme);
  const paletteEntry = LAB_CURVE_PALETTE[item.colorIndex % LAB_CURVE_PALETTE.length];

  const handleParamChange = (paramName: string, nextPatch: Partial<SignalParameter>) => {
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
    onUpdateDefinition({ params: nextParams }, false);
  };

  const errorText = evaluated?.error?.hint || evaluated?.error?.message;
  const displayHint = autoHint || errorText;

  return (
    <div
      className={`lab-signal-row${isSelected ? ' is-selected' : ''}${!item.visible ? ' is-hidden' : ''}`}
      onFocus={onSelect}
    >
      <div className="lab-signal-row-top">
        <button
          type="button"
          className="lab-swatch-btn"
          onClick={() => {
            onSelect();
            onCycleColor();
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
                  onSelect();
                  onDomainChange('ct');
                }}
              >
                CT
              </button>
              <button
                type="button"
                className={def.domain === 'dt' ? 'is-active' : undefined}
                aria-pressed={def.domain === 'dt'}
                onClick={() => {
                  onSelect();
                  onDomainChange('dt');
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
              onSelect();
              onUpdateDefinition({ expression: e.target.value }, true);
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
            onClick={onToggleVisible}
          >
            {item.visible ? <Eye size={16} aria-hidden="true" /> : <EyeOff size={16} aria-hidden="true" />}
          </button>

          {canRemove && (
            <button
              type="button"
              className="lab-row-icon-btn"
              aria-label={`Remove signal ${index + 1}`}
              title="Remove signal"
              onClick={onRemove}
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
          {def.params.map((p) => {
            const rangeOpen = editingRangeParam === p.name;
            return (
              <div key={p.name} className="lab-slider-item">
                <div className="lab-slider-head">
                  <label htmlFor={`${item.id}-p-${p.name}`} className="mono lab-slider-name">
                    {p.name}
                  </label>
                  <div className="lab-slider-head-right">
                    <ScrubNumber
                      value={p.value}
                      min={p.min}
                      max={p.max}
                      step={p.step}
                      label={`Value of ${p.name}`}
                      onChange={(val) => handleParamChange(p.name, { value: val })}
                    />
                    <button
                      type="button"
                      className="lab-range-toggle"
                      aria-expanded={rangeOpen}
                      aria-label={`Edit bounds for ${p.name}`}
                      title="Edit slider min/max bounds"
                      onClick={() => setEditingRangeParam(rangeOpen ? null : p.name)}
                    >
                      <Sliders size={12} aria-hidden="true" />
                    </button>
                  </div>
                </div>

                <input
                  id={`${item.id}-p-${p.name}`}
                  type="range"
                  min={p.min}
                  max={p.max}
                  step={p.step}
                  value={p.value}
                  style={{ accentColor: color }}
                  onChange={(e) => handleParamChange(p.name, { value: Number(e.target.value) })}
                />

                {rangeOpen && (
                  <div className="lab-bounds-editor">
                    <label>
                      <span>min</span>
                      <input
                        type="number"
                        step="any"
                        className="mono tabular"
                        value={p.min}
                        aria-label={`${p.name} minimum`}
                        onChange={(e) => {
                          const v = Number(e.target.value);
                          if (Number.isFinite(v)) handleParamChange(p.name, { min: v });
                        }}
                      />
                    </label>
                    <label>
                      <span>max</span>
                      <input
                        type="number"
                        step="any"
                        className="mono tabular"
                        value={p.max}
                        aria-label={`${p.name} maximum`}
                        onChange={(e) => {
                          const v = Number(e.target.value);
                          if (Number.isFinite(v)) handleParamChange(p.name, { max: v });
                        }}
                      />
                    </label>
                  </div>
                )}
              </div>
            );
          })}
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
                    onChange={(e) => onUpdateDefinition({ tMin: Number(e.target.value) }, false)}
                  />
                </label>
                <label>
                  <span>t max</span>
                  <input
                    type="number"
                    step="any"
                    className="mono tabular"
                    value={def.tMax}
                    onChange={(e) => onUpdateDefinition({ tMax: Number(e.target.value) }, false)}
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
                    onChange={(e) => onUpdateDefinition({ nMin: Number(e.target.value) }, false)}
                  />
                </label>
                <label>
                  <span>n max</span>
                  <input
                    type="number"
                    step={1}
                    className="mono tabular"
                    value={def.nMax}
                    onChange={(e) => onUpdateDefinition({ nMax: Number(e.target.value) }, false)}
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
