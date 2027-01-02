import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { ExplainDrawer } from '../components/lab/ExplainDrawer';
import { LabToolbar } from '../components/lab/LabToolbar';
import { LinkedViewsPanel, type LinkedViewsHandle } from '../components/lab/LinkedViews';
import { SignalDrawer } from '../components/lab/SignalDrawer';
import type { LabSignalItem } from '../components/lab/SignalRow';
import { useSignalContext } from '../context/SignalContext';
import { playSynthesizedAudio, stopAudioPlayback } from '../core/audio/synthPlayback';
import { DEFAULT_CT_SAMPLES, DEFAULT_DT_SAMPLES } from '../core/math/conventions';
import { syncAutoParams, type AutoSliderSyncResult } from '../core/signal/autoParams';
import { LAB_CURVE_PALETTE } from '../core/signal/labPalette';
import { createDefaultSignal } from '../core/signal/presets';
import type { SignalDefinition } from '../core/signal/types';
import { decodeLabFromQuery, encodeLabToQuery } from '../core/signal/urlCodec';
import type { LabViewMode } from '../workers/signalWorker';

const EXTRA_EXPRESSIONS_CT = [
  '0.8 * cos(2*pi*2*t) * rect(t/4)',
  'sinc(1.5*t)',
  'exp(-0.5*t) * u(t)',
  'tri(t/2)',
  'sin(2*pi*3*t)',
];

const EXTRA_EXPRESSIONS_DT = [
  '0.8^n * u(n)',
  'cos(0.4*pi*n)',
  'delta(n) - 0.5*delta(n - 2)',
];

function createLabSignalFromDef(def: SignalDefinition, colorIndex: number, visible = true): LabSignalItem {
  return {
    id: `sig-${Math.random().toString(36).slice(2, 9)}`,
    colorIndex: ((colorIndex % LAB_CURVE_PALETTE.length) + LAB_CURVE_PALETTE.length) % LAB_CURVE_PALETTE.length,
    visible,
    definition: def,
  };
}

export function PlaygroundPage() {
  const { activeSignal, setActiveSignal, sendToModule } = useSignalContext();
  const location = useLocation();
  const navigate = useNavigate();

  const [signals, setSignals] = useState<LabSignalItem[]>(() => [
    createLabSignalFromDef(activeSignal, 0, true),
  ]);
  const [selectedId, setSelectedId] = useState<string>(() => '');
  const [drawerOpen, setDrawerOpen] = useState(true);
  const [viewMode, setViewMode] = useState<LabViewMode>('time');
  const [complexMode, setComplexMode] = useState<'re-im' | 'mag-phase'>('re-im');
  const [autoFeedback, setAutoFeedback] = useState<Record<string, AutoSliderSyncResult>>({});
  const [signalErrors, setSignalErrors] = useState<Record<string, string | undefined>>({});
  const [copiedLink, setCopiedLink] = useState(false);
  const [playingAudio, setPlayingAudio] = useState(false);
  const [audioNotice, setAudioNotice] = useState<string | null>(null);

  const linkedViewsRef = useRef<LinkedViewsHandle | null>(null);

  const effectiveSelectedId = useMemo(() => {
    if (signals.some((s) => s.id === selectedId)) return selectedId;
    return signals[0]?.id ?? '';
  }, [signals, selectedId]);

  const hydratedSearchRef = useRef<string>('');

  // Stop any playing audio on unmount
  useEffect(() => () => stopAudioPlayback(), []);

  // Decode legacy ?s=... or multi-signal ?ls=... URL links
  useEffect(() => {
    if (!location.search || hydratedSearchRef.current === location.search) return;
    const decoded = decodeLabFromQuery(location.search);
    if (!decoded || decoded.signals.length === 0) return;

    hydratedSearchRef.current = location.search;
    const base = createDefaultSignal();
    const hydrated: LabSignalItem[] = decoded.signals.map((entry, idx) => {
      const def: SignalDefinition = {
        ...base,
        ...entry.definition,
        id: `shared-${idx}`,
        name: entry.definition.name || `Signal ${idx + 1}`,
        params: entry.definition.params ?? [],
        metadata: undefined,
      };
      return createLabSignalFromDef(def, entry.colorIndex, entry.visible);
    });

    setSignals(hydrated);
    const chosen = hydrated[decoded.selectedIndex ?? 0] ?? hydrated[0];
    setSelectedId(chosen.id);
    setActiveSignal(chosen.definition);
    if (decoded.viewMode) setViewMode(decoded.viewMode);
    if (decoded.complexMode) setComplexMode(decoded.complexMode);
  }, [location.search, setActiveSignal]);

  // Keep selected signal mirrored in shared SignalContext for cross-module handoffs
  useEffect(() => {
    const chosen = signals.find((s) => s.id === effectiveSelectedId);
    if (chosen) {
      setActiveSignal(chosen.definition);
    }
  }, [signals, effectiveSelectedId, setActiveSignal]);

  // Derive frequency bounds cleanly from parameter frequencies
  const freqBoundsCtHz = useMemo<[number, number]>(() => {
    let maxF = 5;
    for (const sig of signals) {
      if (!sig.visible || sig.definition.domain !== 'ct') continue;
      for (const p of sig.definition.params) {
        if (/^(f|fc|f0|B)$/i.test(p.name)) {
          maxF = Math.max(maxF, Math.abs(p.value) * 2.2);
        }
      }
    }
    const bound = Math.min(40, Math.ceil(maxF));
    return [-bound, bound];
  }, [signals]);

  const freqBoundsDtRad = useMemo<[number, number]>(() => [-Math.PI, Math.PI], []);

  const handleUpdateDefinition = useCallback(
    (id: string, patch: Partial<SignalDefinition>, clearPresetMeta = false) => {
      setSignals((prev) =>
        prev.map((item) => {
          if (item.id !== id) return item;
          const nextDef: SignalDefinition = {
            ...item.definition,
            ...patch,
            ...(clearPresetMeta ? { id: 'custom', name: 'Custom Signal', metadata: undefined } : {}),
          };

          if (patch.expression !== undefined || patch.domain !== undefined) {
            const sync = syncAutoParams(nextDef.expression, nextDef.domain, nextDef.params);
            nextDef.params = sync.params;
            setAutoFeedback((fb) => ({ ...fb, [id]: sync }));
          }

          return { ...item, definition: nextDef };
        })
      );
    },
    []
  );

  // Live preview during slider/scrub drags: zero React state update in PlaygroundPage!
  const handleParamPreview = useCallback((id: string, paramName: string, nextValue: number) => {
    linkedViewsRef.current?.requestParamPreview(id, paramName, nextValue);
  }, []);

  // Committed update on drag release or ~150ms idle: syncs state & triggers full-res worker eval
  const handleParamCommit = useCallback((id: string, paramName: string, nextValue: number) => {
    setSignals((prev) =>
      prev.map((item) => {
        if (item.id !== id) return item;
        const currentParam = item.definition.params.find((p) => p.name === paramName);
        if (!currentParam || currentParam.value === nextValue) return item;
        return {
          ...item,
          definition: {
            ...item.definition,
            params: item.definition.params.map((p) =>
              p.name === paramName ? { ...p, value: nextValue } : p
            ),
          },
        };
      })
    );
  }, []);

  const handleDomainChange = useCallback(
    (id: string, nextDomain: 'ct' | 'dt') => {
      setSignals((prev) =>
        prev.map((item) => {
          if (item.id !== id || item.definition.domain === nextDomain) return item;
          const convertedExpr =
            nextDomain === 'dt'
              ? item.definition.expression.replace(/\bt\b/g, 'n')
              : item.definition.expression.replace(/\bn\b/g, 't');
          const sync = syncAutoParams(convertedExpr, nextDomain, item.definition.params);
          setAutoFeedback((fb) => ({ ...fb, [id]: sync }));
          return {
            ...item,
            definition: {
              ...item.definition,
              id: 'custom',
              name: 'Custom Signal',
              domain: nextDomain,
              expression: convertedExpr,
              params: sync.params,
              metadata: undefined,
            },
          };
        })
      );
    },
    []
  );

  const handleAddSignal = useCallback(() => {
    setSignals((prev) => {
      const idx = prev.length;
      const colorIndex = idx % LAB_CURVE_PALETTE.length;
      const selected = prev.find((s) => s.id === effectiveSelectedId) ?? prev[0];
      const domain = selected?.definition.domain ?? 'ct';
      const exprPool = domain === 'dt' ? EXTRA_EXPRESSIONS_DT : EXTRA_EXPRESSIONS_CT;
      const expr = exprPool[(idx - 1) % exprPool.length];
      const sync = syncAutoParams(expr, domain, []);
      const nextItem = createLabSignalFromDef(
        {
          id: `custom-${idx + 1}`,
          name: `Signal ${idx + 1}`,
          domain,
          expression: expr,
          tMin: -3,
          tMax: 5,
          numSamples: DEFAULT_CT_SAMPLES,
          nMin: -10,
          nMax: 20,
          params: sync.params,
        },
        colorIndex,
        true
      );
      setAutoFeedback((fb) => ({ ...fb, [nextItem.id]: sync }));
      setSelectedId(nextItem.id);
      return [...prev, nextItem];
    });
  }, [effectiveSelectedId]);

  const handleRemoveSignal = useCallback((id: string) => {
    setSignals((prev) => {
      if (prev.length <= 1) return prev;
      return prev.filter((item) => item.id !== id);
    });
  }, []);

  const handleToggleVisible = useCallback((id: string) => {
    setSignals((prev) =>
      prev.map((item) => (item.id === id ? { ...item, visible: !item.visible } : item))
    );
  }, []);

  const handleCycleColor = useCallback((id: string) => {
    setSignals((prev) =>
      prev.map((item) =>
        item.id === id
          ? { ...item, colorIndex: (item.colorIndex + 1) % LAB_CURVE_PALETTE.length }
          : item
      )
    );
  }, []);

  const handleLoadPreset = useCallback(
    (preset: SignalDefinition) => {
      const targetId = effectiveSelectedId;
      if (!targetId) return;
      setAutoFeedback((fb) => ({
        ...fb,
        [targetId]: { params: preset.params, blockedSymbols: [], parseFailed: false },
      }));
      setSignals((prev) =>
        prev.map((item) =>
          item.id === targetId
            ? {
                ...item,
                visible: true,
                definition: {
                  ...preset,
                  numSamples: preset.domain === 'ct' ? preset.numSamples || DEFAULT_CT_SAMPLES : DEFAULT_DT_SAMPLES,
                },
              }
            : item
        )
      );
    },
    [effectiveSelectedId]
  );

  const handleCopyShareLink = async () => {
    const selectedIndex = Math.max(
      0,
      signals.findIndex((s) => s.id === effectiveSelectedId)
    );
    const query = encodeLabToQuery({
      signals: signals.map((s) => ({
        colorIndex: s.colorIndex,
        visible: s.visible,
        definition: s.definition,
      })),
      selectedIndex,
      viewMode,
      complexMode,
    });
    const url = `${window.location.origin}${window.location.pathname}#/lab?${query}`;
    try {
      await navigator.clipboard.writeText(url);
      setCopiedLink(true);
      window.setTimeout(() => setCopiedLink(false), 1800);
    } catch {
      window.location.hash = `#/lab?${query}`;
    }
  };

  const handleToggleAudio = async () => {
    if (playingAudio) {
      stopAudioPlayback();
      setPlayingAudio(false);
      setAudioNotice(null);
      return;
    }
    const evalSig = linkedViewsRef.current?.getTimeResult(effectiveSelectedId);
    const sigItem = signals.find((s) => s.id === effectiveSelectedId) ?? signals[0];
    if (!evalSig || !sigItem || evalSig.xValues.length < 2) {
      setAudioNotice('Nothing audible in current signal.');
      return;
    }

    const res = await playSynthesizedAudio(
      {
        xValues: evalSig.xValues,
        samples: evalSig.re,
        domain: sigItem.definition.domain,
      },
      () => {
        setPlayingAudio(false);
        setAudioNotice(null);
      }
    );

    if (res.started) {
      setPlayingAudio(true);
      const scaleText = res.timeScale === 1 ? '1× real-time' : `${res.timeScale}× into audible range`;
      setAudioNotice(`Playing safely clamped waveform (${scaleText})`);
    } else {
      setPlayingAudio(false);
      setAudioNotice(res.error ?? 'Could not play waveform.');
    }
  };

  const handleSendTo = (path: string, label: string) => {
    const sig = signals.find((s) => s.id === effectiveSelectedId)?.definition ?? activeSignal;
    sendToModule(label, sig);
    navigate(path);
  };

  const handleFrameSample = useCallback((deltaMs: number) => {
    const win = window as unknown as { __sinepadFrameDeltas?: number[] };
    if (!win.__sinepadFrameDeltas) win.__sinepadFrameDeltas = [];
    win.__sinepadFrameDeltas.push(deltaMs);
    if (win.__sinepadFrameDeltas.length > 600) {
      win.__sinepadFrameDeltas.splice(0, win.__sinepadFrameDeltas.length - 600);
    }
  }, []);

  const selectedSignal = signals.find((s) => s.id === effectiveSelectedId) ?? signals[0];

  return (
    <div className="lab-workspace-shell">
      <div className={`lab-workspace-body${drawerOpen ? ' drawer-open' : ' drawer-closed'}`}>
        <SignalDrawer
          signals={signals}
          selectedId={effectiveSelectedId}
          signalErrors={signalErrors}
          autoFeedback={autoFeedback}
          desktopOpen={drawerOpen}
          onToggleDesktopOpen={() => setDrawerOpen((v) => !v)}
          onSelectSignal={setSelectedId}
          onAddSignal={handleAddSignal}
          onUpdateDefinition={handleUpdateDefinition}
          onParamPreview={handleParamPreview}
          onParamCommit={handleParamCommit}
          onDomainChange={handleDomainChange}
          onCycleColor={handleCycleColor}
          onToggleVisible={handleToggleVisible}
          onRemoveSignal={handleRemoveSignal}
        />

        <div className="lab-stage-col">
          <LabToolbar
            drawerOpen={drawerOpen}
            onOpenDrawer={() => setDrawerOpen(true)}
            viewMode={viewMode}
            onViewModeChange={setViewMode}
            complexMode={complexMode}
            onComplexModeChange={setComplexMode}
            playingAudio={playingAudio}
            onToggleAudio={handleToggleAudio}
            copiedLink={copiedLink}
            onCopyShareLink={handleCopyShareLink}
            onLoadPreset={handleLoadPreset}
            onSendToModule={handleSendTo}
          />

          {audioNotice && (
            <div className="lab-audio-status ui-sans" role="status">
              <span className="mono">{audioNotice}</span>
              <button
                type="button"
                className="lab-icon-btn"
                onClick={() => {
                  stopAudioPlayback();
                  setPlayingAudio(false);
                  setAudioNotice(null);
                }}
              >
                {playingAudio ? 'Stop' : 'Dismiss'}
              </button>
            </div>
          )}

          <div className="lab-stage-plots">
            <LinkedViewsPanel
              ref={linkedViewsRef}
              signals={signals}
              selectedId={effectiveSelectedId}
              viewMode={viewMode}
              complexMode={complexMode}
              freqBoundsCtHz={freqBoundsCtHz}
              freqBoundsDtRad={freqBoundsDtRad}
              onErrorsChange={setSignalErrors}
              onFrameSample={handleFrameSample}
            />
          </div>

          <ExplainDrawer
            metadata={selectedSignal?.definition.metadata}
            expression={selectedSignal?.definition.expression ?? ''}
            domain={selectedSignal?.definition.domain ?? 'ct'}
          />
        </div>
      </div>
    </div>
  );
}
