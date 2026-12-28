import { useEffect, useMemo, useState } from 'react';
import { ArrowRight, Check, Copy, Plus, Trash2 } from 'lucide-react';
import { useLocation, useNavigate } from 'react-router-dom';
import { EquationBlock } from '../components/EquationBlock';
import { LaplacePlots } from '../components/LaplacePlots';
import { PresetBar } from '../components/PresetBar';
import { PresetSparkline } from '../components/PresetSparkline';
import { ScrubNumber } from '../components/ScrubNumber';
import { TeachingPanel } from '../components/TeachingPanel';
import { useSignalContext } from '../context/SignalContext';
import {
  LAPLACE_PRESETS,
  createDefaultLaplaceConfig,
  evaluateLaplace,
  polyCoeffsToLaplace,
  trySignalToLaplace,
  type LaplaceConfig,
  type LaplaceRocMode,
  type LaplaceRootEntry,
} from '../core/signal/laplace';
import type { SignalDefinition, SignalMetadata } from '../core/signal/types';
import { decodeLaplaceFromQuery, encodeBodeToQuery, encodeLaplaceToQuery } from '../core/signal/urlCodec';

const SPARKLINE_BY_ID: Record<string, string> = {
  'causal-1st-lpf': 'exp(-2*t) * u(t)',
  'underdamped-rlc': 'exp(-t) * sin(2.5*t) * u(t)',
  'rhp-anticausal': '-exp(1.2*t) * u(-t)',
  'two-sided-strip': 'exp(-t)*u(t) + exp(1.5*t)*u(-t)',
  'marginal-oscillator': 'cos(2*t) * u(t)',
  'allpass-1st': 'delta(t) - 1.5*exp(-1.5*t)*u(t)',
};

function toSparklineSignal(cfg: LaplaceConfig): SignalDefinition {
  return {
    id: cfg.id,
    name: cfg.name,
    domain: 'ct',
    expression: SPARKLINE_BY_ID[cfg.id] ?? 'exp(-t)*u(t)',
    tMin: -3,
    tMax: 5,
    numSamples: 120,
    nMin: -4,
    nMax: 16,
    params: [],
  };
}

function formatSPolyLatex(coeffsDesc: number[]): string {
  const deg = coeffsDesc.length - 1;
  const parts: string[] = [];
  for (let i = 0; i < coeffsDesc.length; i++) {
    const c = coeffsDesc[i];
    if (Math.abs(c) < 1e-4) continue;
    const pwr = deg - i;
    const absC = Number(Math.abs(c).toFixed(3));
    const varPart = pwr === 0 ? '' : pwr === 1 ? 's' : `s^{${pwr}}`;
    const coeffStr = varPart && Math.abs(absC - 1) < 1e-4 ? '' : String(absC);
    const term = `${coeffStr}${varPart}`;
    if (parts.length === 0) {
      parts.push(c < 0 ? `-${term}` : term);
    } else {
      parts.push(`${c < 0 ? ' - ' : ' + '}${term}`);
    }
  }
  return parts.length > 0 ? parts.join('') : '0';
}

export function LaplacePage() {
  const { activeSignal, handoffTarget, clearHandoff } = useSignalContext();
  const location = useLocation();
  const navigate = useNavigate();
  const [config, setConfig] = useState<LaplaceConfig>(() => createDefaultLaplaceConfig());
  const [showDb, setShowDb] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [copiedLink, setCopiedLink] = useState(false);

  const [tMinStr, setTMinStr] = useState(() => String(LAPLACE_PRESETS[0].tMin));
  const [tMaxStr, setTMaxStr] = useState(() => String(LAPLACE_PRESETS[0].tMax));
  const [wMaxStr, setWMaxStr] = useState(() => String(LAPLACE_PRESETS[0].omegaMax));
  const [bCoeffStr, setBCoeffStr] = useState('2');
  const [aCoeffStr, setACoeffStr] = useState('1, 2');
  const [coeffError, setCoeffError] = useState<string | null>(null);

  const syncDrafts = (next: LaplaceConfig) => {
    setTMinStr(String(next.tMin));
    setTMaxStr(String(next.tMax));
    setWMaxStr(String(next.omegaMax));
  };

  useEffect(() => {
    if (!location.search || handoffTarget === 'Laplace') return;
    const decoded = decodeLaplaceFromQuery(location.search);
    if (!decoded) return;
    setConfig((prev) => {
      const next: LaplaceConfig = {
        ...prev,
        ...decoded.config,
        id: 'shared-lp',
        name: 'Shared Laplace',
        metadata: undefined,
      };
      syncDrafts(next);
      return next;
    });
    if (typeof decoded.showDb === 'boolean') setShowDb(decoded.showDb);
    setNotice('Loaded shared Laplace pole–zero setup from URL.');
  }, [location.search, handoffTarget]);

  useEffect(() => {
    if (handoffTarget !== 'Laplace') return;
    const matched = trySignalToLaplace(activeSignal);
    if (matched) {
      setConfig(matched.config);
      syncDrafts(matched.config);
      setShowDb(false);
      setNotice(`Mapped CT Playground signal x(t) = ${activeSignal.expression} → ${matched.summary}.`);
    } else {
      setNotice(
        `Playground expression (${activeSignal.expression}) does not follow a 1st/2nd-order causal CT exponential; kept the current H(s) model.`
      );
    }
    clearHandoff();
  }, [handoffTarget, activeSignal, clearHandoff]);

  const result = useMemo(() => evaluateLaplace(config), [config]);

  useEffect(() => {
    setBCoeffStr(result.numCoeffsDesc.map((v) => Number(v.toFixed(3))).join(', '));
    setACoeffStr(result.denCoeffsDesc.map((v) => Number(v.toFixed(3))).join(', '));
    setCoeffError(null);
  }, [result.numCoeffsDesc, result.denCoeffsDesc]);

  const handleApplyPolyCoeffs = () => {
    const parsed = polyCoeffsToLaplace({
      bRaw: bCoeffStr,
      aRaw: aCoeffStr,
      rocMode: config.rocMode,
      rocStripIndex: config.rocStripIndex,
      tMin: config.tMin,
      tMax: config.tMax,
      omegaMax: config.omegaMax,
    });
    if (parsed.error || !parsed.config) {
      setCoeffError(parsed.error ?? 'Unable to factor B(s)/A(s).');
      return;
    }
    setCoeffError(null);
    setConfig(parsed.config);
    setNotice(null);
  };

  const updateConfig = (patch: Partial<LaplaceConfig>, clearMeta = false) => {
    setConfig((prev) => ({
      ...prev,
      ...patch,
      ...(clearMeta ? { id: 'custom-lp', metadata: undefined } : {}),
    }));
  };

  const handleSelectPreset = (preset: LaplaceConfig) => {
    const next = structuredClone(preset);
    setConfig(next);
    syncDrafts(next);
    setNotice(null);
  };

  const handleAddRoot = (kind: 'pole' | 'zero', re: number, im: number) => {
    const id = `${kind[0]}-${Date.now() % 100000}`;
    const newEntry: LaplaceRootEntry = {
      id,
      re,
      im,
      conjugatePair: Math.abs(im) > 0.08,
    };
    if (kind === 'pole') {
      updateConfig({ poles: [...config.poles, newEntry] }, true);
    } else {
      updateConfig({ zeros: [...config.zeros, newEntry] }, true);
    }
  };

  const updateRoot = (kind: 'pole' | 'zero', id: string, patch: Partial<LaplaceRootEntry>) => {
    if (kind === 'pole') {
      updateConfig(
        { poles: config.poles.map((p) => (p.id === id ? { ...p, ...patch } : p)) },
        true
      );
    } else {
      updateConfig(
        { zeros: config.zeros.map((z) => (z.id === id ? { ...z, ...patch } : z)) },
        true
      );
    }
  };

  const removeRoot = (kind: 'pole' | 'zero', id: string) => {
    if (kind === 'pole') {
      updateConfig({ poles: config.poles.filter((p) => p.id !== id) }, true);
    } else {
      updateConfig({ zeros: config.zeros.filter((z) => z.id !== id) }, true);
    }
  };

  const handleCopyShareLink = async () => {
    const query = encodeLaplaceToQuery(config, showDb);
    const url = `${window.location.origin}${window.location.pathname}#/lab/laplace?${query}`;
    try {
      await navigator.clipboard.writeText(url);
      setCopiedLink(true);
      window.setTimeout(() => setCopiedLink(false), 2000);
    } catch {
      window.location.hash = `#/lab/laplace?${query}`;
    }
  };

  const handleOpenInBode = () => {
    const bStr = result.numCoeffsDesc.map((v) => Number(v.toFixed(4))).join(', ');
    const aStr = result.denCoeffsDesc.map((v) => Number(v.toFixed(4))).join(', ');
    const q = encodeBodeToQuery({
      id: 'from-laplace',
      name: 'From Laplace',
      bRaw: bStr,
      aRaw: aStr,
      omegaMin: 0.1,
      omegaMax: Math.max(100, Math.round(config.omegaMax * 10)),
      freqUnit: 'rad',
      showAsymptotes: true,
    });
    navigate(`/lab/bode?${q}`);
  };

  const transferFuncLatex = useMemo(() => {
    const numTex = formatSPolyLatex(result.numCoeffsDesc);
    const denTex = formatSPolyLatex(result.denCoeffsDesc);
    return result.denCoeffsDesc.length <= 1 && Math.abs((result.denCoeffsDesc[0] ?? 1) - 1) < 1e-4
      ? String.raw`H(s) = ${numTex}`
      : String.raw`H(s) = \frac{${numTex}}{${denTex}}`;
  }, [result.numCoeffsDesc, result.denCoeffsDesc]);

  const fallbackMeta: SignalMetadata = {
    title: 'Bilateral Laplace Transform & s-Plane ROC',
    latex: String.raw`H(s) = \int_{-\infty}^{\infty} h(t)\,e^{-s t}\,dt, \qquad \text{BIBO stable} \iff \{j\omega\} \subset \text{ROC} \text{ and } M \le N`,
    whatsHappening: `Evaluating ${result.expandedZeros.length} zeros and ${result.expandedPoles.length} poles with ROC ${result.rocLabel}. The system is currently ${result.isBiboStable ? 'BIBO stable' : 'unstable'}.`,
    why: 'Pole real parts σ = Re(p) partition the s-plane into vertical strips. Only proper systems whose ROC encloses the imaginary axis Re(s) = 0 converge on s = jω (valid CTFT) and stay BIBO stable.',
    whatToNotice:
      'Compare Causal, Anti-Causal, and Two-Sided vertical ROC strips without moving any poles—watching h(t) flip sides while algebraic H(s) stays identical.',
    misconception:
      'An RHP pole (Re(p) > 0) does not force instability unless the system is required to be causal.',
  };

  const renderRootList = (kind: 'pole' | 'zero', items: LaplaceRootEntry[]) => (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
      {items.length === 0 && (
        <p className="ui-sans" style={{ margin: 0, fontSize: '0.84rem', color: 'var(--ink-muted)' }}>
          No {kind}s placed. Click &ldquo;Add {kind === 'pole' ? 'Pole' : 'Zero'}&rdquo; or use the s-plane toolbar.
        </p>
      )}
      {items.map((item, idx) => (
        <div
          key={item.id}
          style={{
            padding: '0.55rem 0.65rem',
            borderRadius: 'var(--r-sm)',
            border: '1px solid var(--border-hairline)',
            background: 'var(--paper)',
            display: 'flex',
            flexDirection: 'column',
            gap: '0.45rem',
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.4rem' }}>
            <span className="mono" style={{ fontSize: '0.84rem', fontWeight: 600 }}>
              {kind === 'pole' ? `p${idx + 1}` : `z${idx + 1}`}{' '}
              <span style={{ fontWeight: 400, color: 'var(--ink-muted)' }}>
                (σ = {item.re.toFixed(2)}, ω = {Math.abs(item.im).toFixed(2)})
              </span>
            </span>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem' }}>
              <label
                className="ui-sans"
                style={{ fontSize: '0.78rem', color: 'var(--ink-secondary)', display: 'inline-flex', alignItems: 'center', gap: '0.25rem' }}
              >
                <input
                  type="checkbox"
                  checked={item.conjugatePair}
                  onChange={(e) => updateRoot(kind, item.id, { conjugatePair: e.target.checked })}
                />
                ±conj
              </label>
              <button
                type="button"
                className="btn btn-sm"
                aria-label={`Remove ${kind} ${idx + 1}`}
                style={{ minHeight: '30px', padding: '0.2rem 0.45rem' }}
                onClick={() => removeRoot(kind, item.id)}
              >
                <Trash2 size={13} aria-hidden="true" />
              </button>
            </div>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: '0.5rem' }}>
            <ScrubNumber
              label="Re(s) σ"
              value={item.re}
              min={-15}
              max={15}
              step={0.1}
              accent={kind === 'pole' ? 'output' : 'input'}
              onChange={(re) => updateRoot(kind, item.id, { re })}
            />
            <ScrubNumber
              label="Im(s) ω"
              value={item.im}
              min={-25}
              max={25}
              step={0.1}
              accent={kind === 'pole' ? 'output' : 'input'}
              onChange={(im) => updateRoot(kind, item.id, { im })}
            />
          </div>
        </div>
      ))}
    </div>
  );

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '18px' }}>
      <div className="lab-header-row">
        <h1 className="lab-title">Laplace Transform &amp; s-Plane</h1>
        <span className="lab-subtitle">
          Drag poles and zeros directly on the s-plane, switch vertical Regions of Convergence, and connect jω to the CTFT.
        </span>
      </div>

      {notice && (
        <div
          className="notebook-sheet ui-sans"
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '0.75rem',
            padding: '0.7rem 1rem',
            background: 'var(--pen-highlight)',
            borderColor: 'var(--pen-highlight-border)',
          }}
        >
          <span style={{ fontSize: '0.92rem' }}>{notice}</span>
          <button type="button" className="btn btn-sm" onClick={() => setNotice(null)}>
            Dismiss
          </button>
        </div>
      )}

      {result.warnings.length > 0 && (
        <div
          role="status"
          style={{
            padding: '0.75rem 1rem',
            borderRadius: 'var(--r-md)',
            border: '1px solid var(--pen-output)',
            background: 'var(--pen-output-wash)',
            color: 'var(--pen-output-text)',
            fontSize: '0.92rem',
            lineHeight: 1.5,
          }}
        >
          {result.warnings.map((w, i) => (
            <div key={i}>{w}</div>
          ))}
        </div>
      )}

      <PresetBar ariaLabel="Laplace presets">
        {LAPLACE_PRESETS.map((preset) => {
          const isSelected = config.id === preset.id;
          return (
            <button
              key={preset.id}
              type="button"
              className={`preset-chip${isSelected ? ' is-selected' : ''}`}
              aria-pressed={isSelected}
              onClick={() => handleSelectPreset(preset)}
            >
              <PresetSparkline preset={toSparklineSignal(preset)} />
              <span>{preset.name}</span>
            </button>
          );
        })}
      </PresetBar>

      <div className="playground-layout">
        <aside className="lab-bench-panel" aria-label="Laplace pole-zero and ROC controls">
          <div className="notebook-sheet lab-bench-stack">
            <section className="lab-bench-section">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.5rem' }}>
                <h2 style={{ margin: 0, fontSize: '1.08rem', fontWeight: 600 }}>Transfer Function H(s)</h2>
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={handleCopyShareLink}
                  style={{ minHeight: '34px' }}
                >
                  {copiedLink ? <Check size={14} aria-hidden="true" /> : <Copy size={14} aria-hidden="true" />}
                  {copiedLink ? 'Copied' : 'Share Link'}
                </button>
              </div>

              <div
                style={{
                  padding: '0.45rem 0.65rem',
                  borderRadius: 'var(--r-sm)',
                  border: '1px solid var(--border-hairline)',
                  background: 'var(--paper)',
                }}
              >
                <EquationBlock latex={transferFuncLatex} displayMode />
              </div>

              <ScrubNumber
                label="Gain K"
                value={config.gain}
                min={-15}
                max={15}
                step={0.1}
                onChange={(gain) => updateConfig({ gain }, true)}
              />

              <div
                className="ui-sans"
                style={{
                  padding: '0.55rem 0.65rem',
                  borderRadius: 'var(--r-sm)',
                  border: '1px solid var(--border-hairline)',
                  background: 'var(--paper)',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '0.45rem',
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.4rem' }}>
                  <span style={{ fontSize: '0.82rem', fontWeight: 600, color: 'var(--ink)' }}>
                    Polynomial B(s)/A(s) (descending s)
                  </span>
                  <button
                    type="button"
                    className="btn btn-sm"
                    style={{ minHeight: '30px', padding: '0.2rem 0.55rem' }}
                    onClick={handleApplyPolyCoeffs}
                  >
                    Solve Roots
                  </button>
                </div>
                <div>
                  <label htmlFor="lp-b-coeffs" style={{ fontSize: '0.76rem', color: 'var(--ink-secondary)', display: 'block', marginBottom: '0.15rem' }}>
                    Numerator B(s) [b_M … b_0]
                  </label>
                  <input
                    id="lp-b-coeffs"
                    type="text"
                    className="input mono"
                    value={bCoeffStr}
                    onChange={(e) => {
                      setBCoeffStr(e.target.value);
                      setCoeffError(null);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') handleApplyPolyCoeffs();
                    }}
                    aria-invalid={Boolean(coeffError)}
                    placeholder="e.g. 2 or 1, 0"
                  />
                </div>
                <div>
                  <label htmlFor="lp-a-coeffs" style={{ fontSize: '0.76rem', color: 'var(--ink-secondary)', display: 'block', marginBottom: '0.15rem' }}>
                    Denominator A(s) [a_N … a_0]
                  </label>
                  <input
                    id="lp-a-coeffs"
                    type="text"
                    className="input mono"
                    value={aCoeffStr}
                    onChange={(e) => {
                      setACoeffStr(e.target.value);
                      setCoeffError(null);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') handleApplyPolyCoeffs();
                    }}
                    aria-invalid={Boolean(coeffError)}
                    placeholder="e.g. 1, 2, 5"
                  />
                </div>
                {coeffError && (
                  <p role="alert" style={{ margin: 0, fontSize: '0.78rem', color: 'var(--pen-output-text)' }}>
                    {coeffError}
                  </p>
                )}
              </div>

              <button type="button" className="btn btn-sm" onClick={handleOpenInBode}>
                <span>View Bode Plot H(jω)</span>
                <ArrowRight size={14} aria-hidden="true" />
              </button>
            </section>

            <section className="lab-bench-section">
              <h2 style={{ margin: 0, fontSize: '1.08rem', fontWeight: 600 }}>Region of Convergence (ROC)</h2>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: '0.4rem' }}>
                {(
                  [
                    { id: 'causal', label: 'Causal', hint: 'Re(s) > σ_max' },
                    { id: 'anticausal', label: 'Anti-Causal', hint: 'Re(s) < σ_min' },
                    { id: 'two-sided', label: 'Two-Sided', hint: 'Vertical strip' },
                  ] as Array<{ id: LaplaceRocMode; label: string; hint: string }>
                ).map((m) => {
                  const active = config.rocMode === m.id;
                  const disabled = m.id === 'two-sided' && result.availableStrips.length === 0;
                  return (
                    <button
                      key={m.id}
                      type="button"
                      className="btn btn-sm"
                      aria-pressed={active}
                      disabled={disabled}
                      style={{
                        flexDirection: 'column',
                        alignItems: 'flex-start',
                        gap: '0.08rem',
                        padding: '0.42rem 0.5rem',
                        height: 'auto',
                        whiteSpace: 'normal',
                        textAlign: 'left',
                        background: active ? 'var(--pen-input-wash)' : undefined,
                        borderColor: active ? 'var(--pen-input)' : undefined,
                        color: active ? 'var(--pen-input)' : undefined,
                      }}
                      onClick={() => updateConfig({ rocMode: m.id }, false)}
                    >
                      <span style={{ fontWeight: 600, fontSize: '0.8rem' }}>{m.label}</span>
                      <span style={{ fontSize: '0.7rem', opacity: 0.8 }}>{m.hint}</span>
                    </button>
                  );
                })}
              </div>

              {config.rocMode === 'two-sided' && result.availableStrips.length > 1 && (
                <div className="ui-sans" style={{ display: 'flex', flexDirection: 'column', gap: '0.3rem' }}>
                  <span style={{ fontSize: '0.82rem', color: 'var(--ink-secondary)' }}>Select strip:</span>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.35rem' }}>
                    {result.availableStrips.map((strip, idx) => (
                      <button
                        key={strip.label}
                        type="button"
                        className={`chip-pill mono${config.rocStripIndex === idx ? ' is-selected' : ''}`}
                        onClick={() => updateConfig({ rocStripIndex: idx }, false)}
                      >
                        {strip.label}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              <div className="ui-sans" style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: '0.45rem' }}>
                <div>
                  <label htmlFor="lp-tmin" style={{ fontSize: '0.78rem', color: 'var(--ink-secondary)', display: 'block', marginBottom: '0.18rem' }}>
                    t min
                  </label>
                  <input
                    id="lp-tmin"
                    type="number"
                    step={0.5}
                    className="input mono tabular"
                    value={tMinStr}
                    onChange={(e) => {
                      const raw = e.target.value;
                      setTMinStr(raw);
                      const v = Number(raw);
                      if (raw.trim() !== '' && Number.isFinite(v) && v < config.tMax) {
                        updateConfig({ tMin: v }, false);
                      }
                    }}
                  />
                </div>
                <div>
                  <label htmlFor="lp-tmax" style={{ fontSize: '0.78rem', color: 'var(--ink-secondary)', display: 'block', marginBottom: '0.18rem' }}>
                    t max
                  </label>
                  <input
                    id="lp-tmax"
                    type="number"
                    step={0.5}
                    className="input mono tabular"
                    value={tMaxStr}
                    onChange={(e) => {
                      const raw = e.target.value;
                      setTMaxStr(raw);
                      const v = Number(raw);
                      if (raw.trim() !== '' && Number.isFinite(v) && v > config.tMin) {
                        updateConfig({ tMax: v }, false);
                      }
                    }}
                  />
                </div>
                <div>
                  <label htmlFor="lp-wmax" style={{ fontSize: '0.78rem', color: 'var(--ink-secondary)', display: 'block', marginBottom: '0.18rem' }}>
                    ω max
                  </label>
                  <input
                    id="lp-wmax"
                    type="number"
                    step={1}
                    className="input mono tabular"
                    value={wMaxStr}
                    onChange={(e) => {
                      const raw = e.target.value;
                      setWMaxStr(raw);
                      const v = Number(raw);
                      if (raw.trim() !== '' && Number.isFinite(v) && v >= 1) {
                        updateConfig({ omegaMax: v }, false);
                      }
                    }}
                  />
                </div>
              </div>
            </section>

            <section className="lab-bench-section">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <h2 style={{ margin: 0, fontSize: '1.05rem', fontWeight: 600 }}>Poles (×)</h2>
                <button type="button" className="btn btn-sm" onClick={() => handleAddRoot('pole', -1, 1.5)}>
                  <Plus size={14} aria-hidden="true" />
                  Add Pole
                </button>
              </div>
              {renderRootList('pole', config.poles)}
            </section>

            <section className="lab-bench-section">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <h2 style={{ margin: 0, fontSize: '1.05rem', fontWeight: 600 }}>Zeros (○)</h2>
                <button type="button" className="btn btn-sm" onClick={() => handleAddRoot('zero', -2, 0)}>
                  <Plus size={14} aria-hidden="true" />
                  Add Zero
                </button>
              </div>
              {renderRootList('zero', config.zeros)}
            </section>
          </div>
        </aside>

        <div className="lab-main-stack">
          <LaplacePlots
            result={result}
            showDb={showDb}
            onShowDbChange={setShowDb}
            onUpdateConfig={updateConfig}
            onAddRoot={handleAddRoot}
          />
          <TeachingPanel metadata={config.metadata ?? fallbackMeta} />
        </div>
      </div>
    </div>
  );
}
