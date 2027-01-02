import { useCallback, useEffect, useRef, useState } from 'react';
import { evaluateCtft } from '../core/signal/ctft';
import { evaluateDtft } from '../core/signal/dtft';
import { evaluateSignal } from '../core/signal/evaluate';
import type { EvaluatedSignal } from '../core/signal/types';
import type {
  LabViewMode,
  LabWorkerFreqEntry,
  LabWorkerResponse,
  LabWorkerSignalInput,
} from '../workers/signalWorker';

export const PREVIEW_MAX_SAMPLES = 1024;

export interface UseLabWorkerResult {
  timeResults: Record<string, EvaluatedSignal>;
  freqResults: Record<string, LabWorkerFreqEntry>;
  computingFreq: boolean;
  requestParamPreview: (signalId: string, paramName: string, nextValue: number) => void;
  clearPreviewOverrides: () => void;
}

interface PendingDispatch {
  signals: LabWorkerSignalInput[];
  viewMode: LabViewMode;
  freqBoundsCtHz: [number, number];
  freqBoundsDtRad: [number, number];
  previewMaxSamples?: number;
}

function applyParamOverrides(
  signals: LabWorkerSignalInput[],
  overrides: Map<string, Map<string, number>>
): LabWorkerSignalInput[] {
  if (overrides.size === 0) return signals;
  return signals.map((s) => {
    const map = overrides.get(s.id);
    if (!map || map.size === 0) return s;
    return {
      ...s,
      definition: {
        ...s.definition,
        params: s.definition.params.map((p) =>
          map.has(p.name) ? { ...p, value: map.get(p.name)! } : p
        ),
      },
    };
  });
}

export function useLabWorker(
  signals: LabWorkerSignalInput[],
  viewMode: LabViewMode,
  freqBoundsCtHz: [number, number],
  freqBoundsDtRad: [number, number]
): UseLabWorkerResult {
  const workerRef = useRef<Worker | null>(null);
  const generationRef = useRef(0);
  const inFlightRef = useRef(false);
  const rafCoalesceIdRef = useRef<number | null>(null);
  const rafQueuedRef = useRef<PendingDispatch | null>(null);
  const workerQueuedRef = useRef<PendingDispatch | null>(null);

  const previewOverridesRef = useRef<Map<string, Map<string, number>>>(new Map());
  const latestCommittedRef = useRef({ signals, viewMode, freqBoundsCtHz, freqBoundsDtRad });
  latestCommittedRef.current = { signals, viewMode, freqBoundsCtHz, freqBoundsDtRad };

  const [timeResults, setTimeResults] = useState<Record<string, EvaluatedSignal>>(() => {
    const initial: Record<string, EvaluatedSignal> = {};
    for (const s of signals) {
      if (s.visible) initial[s.id] = evaluateSignal(s.definition);
    }
    return initial;
  });
  const [freqResults, setFreqResults] = useState<Record<string, LabWorkerFreqEntry>>({});
  const [computingFreq, setComputingFreq] = useState(false);

  const flushFallbackSync = useCallback((job: PendingDispatch) => {
    const nextTime: Record<string, EvaluatedSignal> = {};
    const nextFreq: Record<string, LabWorkerFreqEntry> = {};
    const pMax = job.previewMaxSamples;
    for (const sig of job.signals) {
      if (!sig.visible) continue;
      const def =
        pMax && pMax > 0 && sig.definition.domain === 'ct' && sig.definition.numSamples > pMax
          ? { ...sig.definition, numSamples: pMax }
          : sig.definition;
      nextTime[sig.id] = evaluateSignal(def);
      if (job.viewMode !== 'time') {
        const nf = pMax ? 220 : 480;
        if (def.domain === 'ct') {
          nextFreq[sig.id] = {
            id: sig.id,
            domain: 'ct',
            ctft: evaluateCtft({
              id: def.id,
              name: def.name,
              expression: def.expression,
              tMin: def.tMin,
              tMax: def.tMax,
              numSamples: def.numSamples,
              freqUnit: 'hz',
              fMin: job.freqBoundsCtHz[0],
              fMax: job.freqBoundsCtHz[1],
              numFreqPoints: nf,
              params: def.params,
            }),
          };
        } else {
          nextFreq[sig.id] = {
            id: sig.id,
            domain: 'dt',
            dtft: evaluateDtft({
              id: def.id,
              name: def.name,
              expression: def.expression,
              nMin: def.nMin,
              nMax: def.nMax,
              freqUnit: 'rad',
              omegaMin: job.freqBoundsDtRad[0],
              omegaMax: job.freqBoundsDtRad[1],
              numFreqPoints: nf,
              params: def.params,
            }),
          };
        }
      }
    }
    setTimeResults(nextTime);
    if (job.viewMode !== 'time') setFreqResults(nextFreq);
    setComputingFreq(false);
  }, []);

  const sendWorkerJob = useCallback((job: PendingDispatch) => {
    const w = workerRef.current;
    if (!w) {
      flushFallbackSync(job);
      return;
    }
    if (inFlightRef.current) {
      workerQueuedRef.current = job;
      return;
    }
    inFlightRef.current = true;
    const gen = ++generationRef.current;
    if (job.viewMode !== 'time') setComputingFreq(true);
    w.postMessage({
      generation: gen,
      signals: job.signals,
      viewMode: job.viewMode,
      freqBoundsCtHz: job.freqBoundsCtHz,
      freqBoundsDtRad: job.freqBoundsDtRad,
      previewMaxSamples: job.previewMaxSamples,
    });
  }, [flushFallbackSync]);

  // Coalesce rapid drag calls to at most ONE worker dispatch per animation frame
  const scheduleCoalescedDispatch = useCallback(
    (job: PendingDispatch) => {
      rafQueuedRef.current = job;
      if (typeof window === 'undefined' || typeof window.requestAnimationFrame !== 'function') {
        const j = rafQueuedRef.current;
        rafQueuedRef.current = null;
        if (j) sendWorkerJob(j);
        return;
      }
      if (rafCoalesceIdRef.current !== null) return;
      rafCoalesceIdRef.current = window.requestAnimationFrame(() => {
        rafCoalesceIdRef.current = null;
        const j = rafQueuedRef.current;
        rafQueuedRef.current = null;
        if (j) sendWorkerJob(j);
      });
    },
    [sendWorkerJob]
  );

  useEffect(() => {
    if (typeof Worker === 'undefined') return;
    const w = new Worker(new URL('../workers/signalWorker.ts', import.meta.url), {
      type: 'module',
    });
    w.onmessage = (ev: MessageEvent<LabWorkerResponse>) => {
      const msg = ev.data;
      if (msg.generation === generationRef.current) {
        if (msg.kind === 'time') {
          if (Object.keys(msg.timeResults).length > 0) {
            setTimeResults((prev) => ({ ...prev, ...msg.timeResults }));
          }
          if (latestCommittedRef.current.viewMode === 'time') {
            setComputingFreq(false);
            inFlightRef.current = false;
            const next = workerQueuedRef.current;
            workerQueuedRef.current = null;
            if (next) sendWorkerJob(next);
          }
        } else {
          setFreqResults(msg.freqResults);
          setComputingFreq(false);
          inFlightRef.current = false;
          const next = workerQueuedRef.current;
          workerQueuedRef.current = null;
          if (next) sendWorkerJob(next);
        }
      } else if (msg.kind === 'freq' || latestCommittedRef.current.viewMode === 'time') {
        inFlightRef.current = false;
        const next = workerQueuedRef.current;
        workerQueuedRef.current = null;
        if (next) sendWorkerJob(next);
      }
    };
    workerRef.current = w;
    return () => {
      w.terminate();
      workerRef.current = null;
      if (rafCoalesceIdRef.current !== null) {
        window.cancelAnimationFrame(rafCoalesceIdRef.current);
        rafCoalesceIdRef.current = null;
      }
    };
  }, [sendWorkerJob]);

  // Full-resolution dispatch on committed signals/view/bounds changes
  useEffect(() => {
    previewOverridesRef.current.clear();
    if (rafCoalesceIdRef.current !== null) {
      window.cancelAnimationFrame(rafCoalesceIdRef.current);
      rafCoalesceIdRef.current = null;
      rafQueuedRef.current = null;
    }
    sendWorkerJob({
      signals,
      viewMode,
      freqBoundsCtHz,
      freqBoundsDtRad,
      previewMaxSamples: undefined,
    });
  }, [signals, viewMode, freqBoundsCtHz, freqBoundsDtRad, sendWorkerJob]);

  const requestParamPreview = useCallback(
    (signalId: string, paramName: string, nextValue: number) => {
      let pMap = previewOverridesRef.current.get(signalId);
      if (!pMap) {
        pMap = new Map();
        previewOverridesRef.current.set(signalId, pMap);
      }
      pMap.set(paramName, nextValue);
      const cur = latestCommittedRef.current;
      scheduleCoalescedDispatch({
        signals: applyParamOverrides(cur.signals, previewOverridesRef.current),
        viewMode: cur.viewMode,
        freqBoundsCtHz: cur.freqBoundsCtHz,
        freqBoundsDtRad: cur.freqBoundsDtRad,
        previewMaxSamples: PREVIEW_MAX_SAMPLES,
      });
    },
    [scheduleCoalescedDispatch]
  );

  const clearPreviewOverrides = useCallback(() => {
    previewOverridesRef.current.clear();
  }, []);

  return { timeResults, freqResults, computingFreq, requestParamPreview, clearPreviewOverrides };
}
