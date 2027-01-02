import { useEffect, useRef, useState } from 'react';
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

export interface UseLabWorkerResult {
  timeResults: Record<string, EvaluatedSignal>;
  freqResults: Record<string, LabWorkerFreqEntry>;
  computingFreq: boolean;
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
  const pendingReqRef = useRef<{
    signals: LabWorkerSignalInput[];
    viewMode: LabViewMode;
    freqBoundsCtHz: [number, number];
    freqBoundsDtRad: [number, number];
  } | null>(null);
  const viewModeRef = useRef<LabViewMode>(viewMode);
  viewModeRef.current = viewMode;

  const [timeResults, setTimeResults] = useState<Record<string, EvaluatedSignal>>(() => {
    const initial: Record<string, EvaluatedSignal> = {};
    for (const s of signals) {
      if (s.visible) initial[s.id] = evaluateSignal(s.definition);
    }
    return initial;
  });
  const [freqResults, setFreqResults] = useState<Record<string, LabWorkerFreqEntry>>({});
  const [computingFreq, setComputingFreq] = useState(false);

  const dispatchNextIfPending = () => {
    const w = workerRef.current;
    const next = pendingReqRef.current;
    if (!w || !next) {
      inFlightRef.current = false;
      return;
    }
    pendingReqRef.current = null;
    inFlightRef.current = true;
    const gen = ++generationRef.current;
    w.postMessage({
      generation: gen,
      signals: next.signals,
      viewMode: next.viewMode,
      freqBoundsCtHz: next.freqBoundsCtHz,
      freqBoundsDtRad: next.freqBoundsDtRad,
    });
  };

  useEffect(() => {
    if (typeof Worker === 'undefined') return;
    const w = new Worker(new URL('../workers/signalWorker.ts', import.meta.url), {
      type: 'module',
    });
    w.onmessage = (ev: MessageEvent<LabWorkerResponse>) => {
      const msg = ev.data;
      if (msg.generation === generationRef.current) {
        if (msg.kind === 'time') {
          setTimeResults(msg.timeResults);
          if (viewModeRef.current === 'time') {
            setComputingFreq(false);
            dispatchNextIfPending();
          }
        } else {
          setFreqResults(msg.freqResults);
          setComputingFreq(false);
          dispatchNextIfPending();
        }
      } else {
        dispatchNextIfPending();
      }
    };
    workerRef.current = w;
    return () => {
      w.terminate();
      workerRef.current = null;
    };
    // Intentionally initialize Worker once on mount; generation check filters stale responses.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!workerRef.current) {
      const gen = ++generationRef.current;
      void gen;
      const nextTime: Record<string, EvaluatedSignal> = {};
      const nextFreq: Record<string, LabWorkerFreqEntry> = {};
      for (const sig of signals) {
        if (!sig.visible) continue;
        nextTime[sig.id] = evaluateSignal(sig.definition);
        if (viewMode !== 'time') {
          if (sig.definition.domain === 'ct') {
            nextFreq[sig.id] = {
              id: sig.id,
              domain: 'ct',
              ctft: evaluateCtft({
                id: sig.definition.id,
                name: sig.definition.name,
                expression: sig.definition.expression,
                tMin: sig.definition.tMin,
                tMax: sig.definition.tMax,
                numSamples: sig.definition.numSamples,
                freqUnit: 'hz',
                fMin: freqBoundsCtHz[0],
                fMax: freqBoundsCtHz[1],
                numFreqPoints: 480,
                params: sig.definition.params,
              }),
            };
          } else {
            nextFreq[sig.id] = {
              id: sig.id,
              domain: 'dt',
              dtft: evaluateDtft({
                id: sig.definition.id,
                name: sig.definition.name,
                expression: sig.definition.expression,
                nMin: sig.definition.nMin,
                nMax: sig.definition.nMax,
                freqUnit: 'rad',
                omegaMin: freqBoundsDtRad[0],
                omegaMax: freqBoundsDtRad[1],
                numFreqPoints: 480,
                params: sig.definition.params,
              }),
            };
          }
        }
      }
      setTimeResults(nextTime);
      if (viewMode !== 'time') setFreqResults(nextFreq);
      setComputingFreq(false);
      return;
    }

    if (viewMode !== 'time') setComputingFreq(true);
    if (inFlightRef.current) {
      pendingReqRef.current = { signals, viewMode, freqBoundsCtHz, freqBoundsDtRad };
      return;
    }
    inFlightRef.current = true;
    const gen = ++generationRef.current;
    workerRef.current.postMessage({
      generation: gen,
      signals,
      viewMode,
      freqBoundsCtHz,
      freqBoundsDtRad,
    });
  }, [signals, viewMode, freqBoundsCtHz, freqBoundsDtRad]);

  return { timeResults, freqResults, computingFreq };
}
