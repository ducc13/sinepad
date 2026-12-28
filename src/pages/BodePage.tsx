import { useEffect, useMemo, useState } from 'react';
import { ArrowRight, Check, Copy } from 'lucide-react';
import { useLocation, useNavigate } from 'react-router-dom';
import { BodePlots } from '../components/BodePlots';
import { EquationBlock } from '../components/EquationBlock';
import { PresetBar } from '../components/PresetBar';
import { PresetSparkline } from '../components/PresetSparkline';
import { TeachingPanel } from '../components/TeachingPanel';
import {
  BODE_PRESETS,
  createDefaultBodeConfig,
  evaluateBode,
  type BodeConfig,
  type BodeFreqUnit,
} from '../core/signal/bode';
import type { SignalDefinition, SignalMetadata } from '../core/signal/types';
import { decodeBodeFromQuery, encodeBodeToQuery, encodeLaplaceToQuery } from '../core/signal/urlCodec';
import { polyCoeffsToLaplace } from '../core/signal/laplace';

const SPARKLINE_BY_ID: Record<string, string> = {
  'rc-lpf': 'exp(-t)*u(t)',
  'rlc-resonance': 'exp(-0.5*t)*sin(2*pi*t)*u(t)',
  'lead-compensator': '0.5*(delta(t) + 2*exp(-2*t)*u(t))',
  'bandpass-2nd': 'exp(-0.4*t)*cos(2*pi*t)*u(t)',
  'rhp-zero': 'u(t) - 2*exp(-2*t)*u(t)',
};

function toSparklineSignal(cfg: BodeConfig): SignalDefinition {
  return {
    id: cfg.id,
    name: cfg.name,
    domain: 'ct',
    expression: SPARKLINE_BY_ID[cfg.id] ?? 'exp(-t)*u(t)',
    tMin: -2,
    tMax: 5,
    numSamples: 100,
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
    if (Math.abs(c) < 1e-6) continue;
    const pwr = deg - i;
    const absC = Number(Math.abs(c).toFixed(3));
    const varPart = pwr === 0 ? '' : pwr === 1 ? 's' : `s^{${pwr}}`;
    const coeffStr = varPart && Math.abs(absC - 1) < 1e-6 ? '' : String(absC);
    const term = `${coeffStr}${varPart}`;
    if (parts.length === 0) {
      parts.push(c < 0 ? `-${term}` : term);
    } else {
      parts.push(`${c < 0 ? ' - ' : ' + '}${term}`);
    }
  }
  return parts.length > 0 ? parts.join('') : '0';
}

export function BodePage() {
  const location = useLocation();
  const navigate = useNavigate();
  const [config, setConfig] = useState<BodeConfig>(() => createDefaultBodeConfig());
  const [wMinStr, setWMinStr] = useState(() => String(BODE_PRESETS[0].omegaMin));
  const [wMaxStr, setWMaxStr] = useState(() => String(BODE_PRESETS[0].omegaMax));
  const [notice, setNotice] = useState<string | null>(null);
  const [copiedLink, setCopiedLink] = useState(false);

  const syncDrafts = (next: BodeConfig) => {
    setWMinStr(String(next.omegaMin));
    setWMaxStr(String(next.omegaMax));
  };

  useEffect(() => {
    if (!location.search) return;
    const decoded = decodeBodeFromQuery(location.search);
    if (!decoded) return;
    setConfig((prev) => {
      const next: BodeConfig = {
        ...prev,
        ...decoded.config,
        id: 'shared-bd',
        name: 'Shared Bode Plot',
        metadata: undefined,
      };
      syncDrafts(next);
      return next;
    });
    setNotice('Loaded shared Frequency Response / Bode transfer function from URL.');
  }, [location.search]);

  const result = useMemo(() => evaluateBode(config), [config]);

  const updateConfig = (patch: Partial<BodeConfig>, clearMeta = false) => {
    setConfig((prev) => ({
      ...prev,
      ...patch,
      ...(clearMeta ? { id: 'custom-bd', metadata: undefined } : {}),
    }));
  };

  const handleSelectPreset = (preset: BodeConfig) => {
    const next = structuredClone(preset);
    setConfig(next);
    syncDrafts(next);
    setNotice(null);
  };

  const handleCopyShareLink = async () => {
    const query = encodeBodeToQuery(config);
    const url = `${window.location.origin}${window.location.pathname}#/lab/bode?${query}`;
    try {
      await navigator.clipboard.writeText(url);
      setCopiedLink(true);
      window.setTimeout(() => setCopiedLink(false), 2000);
    } catch {
      window.location.hash = `#/lab/bode?${query}`;
    }
  };

  const handleOpenInLaplace = () => {
    const parsed = polyCoeffsToLaplace({
      bRaw: config.bRaw,
      aRaw: config.aRaw,
      rocMode: 'causal',
      rocStripIndex: 0,
      tMin: -1,
      tMax: 5,
      omegaMax: Math.min(50, Math.max(12, Math.round(config.omegaMax * 0.2))),
    });
    if (parsed.config) {
      const query = encodeLaplaceToQuery(parsed.config, true);
      navigate(`/lab/laplace?${query}`);
    }
  };

  const transferFuncLatex = useMemo(() => {
    if (result.error || result.numCoeffsDesc.length === 0) return String.raw`H(s) = \frac{B(s)}{A(s)}`;
    const numTex = formatSPolyLatex(result.numCoeffsDesc);
    const denTex = formatSPolyLatex(result.denCoeffsDesc);
    return result.denCoeffsDesc.length <= 1 && Math.abs((result.denCoeffsDesc[0] ?? 1) - 1) < 1e-4
      ? String.raw`H(s) = ${numTex}`
      : String.raw`H(s) = \frac{${numTex}}{${denTex}}`;
  }, [result.error, result.numCoeffsDesc, result.denCoeffsDesc]);

  const fallbackMeta: SignalMetadata = {
    title: 'Bode Plots & Continuous-Time Frequency Response H(jω)',
    latex: String.raw`\left|H(j\omega)\right|_{\text{dB}} = 20\log_{10}\left|H(j\omega)\right|, \qquad \angle H(j\omega) = \arg H(j\omega)`,
    whatsHappening: `Evaluating magnitude (dB) and unwrapped phase across log frequency ω ∈ [${config.omegaMin}, ${config.omegaMax}] rad/s (${result.corners.length} corner break frequencies).`,
    why: 'Logarithmic magnitude converts pole/zero factors into additive straight-line slopes (±20 dB/dec per simple pole/zero), making cutoff frequencies and high-frequency roll-off immediately readable.',
    whatToNotice:
      'Toggle "Asymptotes" on Fig. 1 and Fig. 2 to compare exact resonant peaks and −3 dB corner breaks against piecewise straight-line approximations.',
    misconception:
      'A flat 0 dB Bode magnitude does not mean zero phase delay—non-minimum-phase RHP zeros preserve |H(jω)| while doubling the phase lag!',
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '18px' }}>
      <div className="lab-header-row">
        <h1 className="lab-title">Frequency Response &amp; Bode Plots</h1>
        <span className="lab-subtitle">
          Plot logarithmic magnitude (20·log₁₀|H| in dB), unwrapped phase, straight-line asymptotes, and pole–zero break frequencies.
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

      <PresetBar ariaLabel="Bode presets">
        {BODE_PRESETS.map((preset) => {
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

      <div className="playground-grid">
        <aside className="lab-controls-col" aria-label="Transfer function and frequency axis controls">
          <div className="lab-bench-sheet">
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

              <div className="ui-sans" style={{ display: 'flex', flexDirection: 'column', gap: '0.55rem' }}>
                <div>
                  <label htmlFor="bd-b-coeffs" style={{ fontSize: '0.8rem', color: 'var(--ink-secondary)', display: 'block', marginBottom: '0.18rem' }}>
                    Numerator B(s) [descending s]
                  </label>
                  <input
                    id="bd-b-coeffs"
                    type="text"
                    className="input mono"
                    value={config.bRaw}
                    onChange={(e) => updateConfig({ bRaw: e.target.value }, true)}
                    placeholder="e.g. 10 or 5, 10"
                  />
                </div>
                <div>
                  <label htmlFor="bd-a-coeffs" style={{ fontSize: '0.8rem', color: 'var(--ink-secondary)', display: 'block', marginBottom: '0.18rem' }}>
                    Denominator A(s) [descending s]
                  </label>
                  <input
                    id="bd-a-coeffs"
                    type="text"
                    className="input mono"
                    value={config.aRaw}
                    onChange={(e) => updateConfig({ aRaw: e.target.value }, true)}
                    placeholder="e.g. 1, 10 or 1, 4, 100"
                  />
                </div>
              </div>

              <button
                type="button"
                className="btn btn-sm"
                onClick={handleOpenInLaplace}
                disabled={Boolean(result.error)}
              >
                <span>Inspect Poles &amp; ROC in s-Plane</span>
                <ArrowRight size={14} aria-hidden="true" />
              </button>
            </section>

            <section className="lab-bench-section">
              <h2 style={{ margin: 0, fontSize: '1.08rem', fontWeight: 600 }}>Frequency Axis</h2>

              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: '0.4rem' }}>
                {(
                  [
                    { id: 'rad', label: 'ω (rad/s)' },
                    { id: 'hz', label: 'f (Hz)' },
                  ] as Array<{ id: BodeFreqUnit; label: string }>
                ).map((u) => {
                  const active = config.freqUnit === u.id;
                  return (
                    <button
                      key={u.id}
                      type="button"
                      className="btn btn-sm"
                      aria-pressed={active}
                      style={{
                        background: active ? 'var(--pen-input-wash)' : undefined,
                        borderColor: active ? 'var(--pen-input)' : undefined,
                        color: active ? 'var(--pen-input)' : undefined,
                      }}
                      onClick={() => updateConfig({ freqUnit: u.id }, false)}
                    >
                      {u.label}
                    </button>
                  );
                })}
              </div>

              <div className="ui-sans" style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: '0.5rem' }}>
                <div>
                  <label htmlFor="bd-wmin" style={{ fontSize: '0.78rem', color: 'var(--ink-secondary)', display: 'block', marginBottom: '0.18rem' }}>
                    ω min (rad/s)
                  </label>
                  <input
                    id="bd-wmin"
                    type="number"
                    step={0.1}
                    min={0.001}
                    className="input mono tabular"
                    value={wMinStr}
                    onChange={(e) => {
                      const raw = e.target.value;
                      setWMinStr(raw);
                      const v = Number(raw);
                      if (raw.trim() !== '' && Number.isFinite(v) && v > 0 && v < config.omegaMax) {
                        updateConfig({ omegaMin: v }, false);
                      }
                    }}
                  />
                </div>
                <div>
                  <label htmlFor="bd-wmax" style={{ fontSize: '0.78rem', color: 'var(--ink-secondary)', display: 'block', marginBottom: '0.18rem' }}>
                    ω max (rad/s)
                  </label>
                  <input
                    id="bd-wmax"
                    type="number"
                    step={10}
                    min={1}
                    className="input mono tabular"
                    value={wMaxStr}
                    onChange={(e) => {
                      const raw = e.target.value;
                      setWMaxStr(raw);
                      const v = Number(raw);
                      if (raw.trim() !== '' && Number.isFinite(v) && v > config.omegaMin) {
                        updateConfig({ omegaMax: v }, false);
                      }
                    }}
                  />
                </div>
              </div>
            </section>

          </div>
        </aside>

        <div className="lab-plot-col">
          <BodePlots
            result={result}
            onToggleAsymptotes={(showAsymptotes) => updateConfig({ showAsymptotes }, false)}
          />

          <section className="notebook-sheet" aria-label="Factored corner break frequencies" style={{ display: 'flex', flexDirection: 'column', gap: '0.6rem' }}>
            <h2 style={{ margin: 0, fontSize: '1.05rem', fontWeight: 600 }}>Factored Corner Breaks</h2>
            <div className="ui-sans" style={{ display: 'flex', flexWrap: 'wrap', gap: '0.45rem', fontSize: '0.86rem' }}>
              {result.originOrder !== 0 && (
                <div className="mono" style={{ padding: '0.35rem 0.55rem', background: 'var(--paper)', borderRadius: 'var(--r-sm)', border: '1px solid var(--border-hairline)' }}>
                  s^{result.originOrder}: {result.originOrder > 0 ? `+${20 * result.originOrder}` : 20 * result.originOrder} dB/dec, {90 * result.originOrder}°
                </div>
              )}
              {result.corners.length === 0 ? (
                <p style={{ margin: 0, color: 'var(--ink-muted)' }}>No non-origin corner breaks.</p>
              ) : (
                result.corners.map((c, idx) => (
                  <div
                    key={`${c.label}-${idx}`}
                    className="mono"
                    style={{
                      padding: '0.35rem 0.55rem',
                      borderRadius: 'var(--r-sm)',
                      border: '1px solid var(--border-hairline)',
                      background: 'var(--paper)',
                      color: c.kind === 'pole' ? 'var(--pen-output-text)' : 'var(--pen-input)',
                    }}
                  >
                    {c.label} {config.freqUnit === 'hz' ? 'Hz' : 'rad/s'}
                  </div>
                ))
              )}
            </div>
          </section>

          <TeachingPanel metadata={config.metadata ?? fallbackMeta} />
        </div>
      </div>
    </div>
  );
}
