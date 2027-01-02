import { evaluateCtft, type CtftResult } from '../core/signal/ctft';
import { evaluateDtft, type DtftResult } from '../core/signal/dtft';
import { evaluateSignal } from '../core/signal/evaluate';
import type { EvaluatedSignal, SignalDefinition } from '../core/signal/types';

export type LabViewMode = 'time' | 'freq' | 'both';

export interface LabWorkerSignalInput {
  id: string;
  colorIndex: number;
  visible: boolean;
  definition: SignalDefinition;
}

export interface LabWorkerRequest {
  generation: number;
  signals: LabWorkerSignalInput[];
  viewMode: LabViewMode;
  freqBoundsCtHz: [number, number];
  freqBoundsDtRad: [number, number];
}

export interface LabWorkerTimeResponse {
  kind: 'time';
  generation: number;
  timeResults: Record<string, EvaluatedSignal>;
}

export interface LabWorkerFreqEntry {
  id: string;
  domain: 'ct' | 'dt';
  ctft?: CtftResult;
  dtft?: DtftResult;
}

export interface LabWorkerFreqResponse {
  kind: 'freq';
  generation: number;
  freqResults: Record<string, LabWorkerFreqEntry>;
}

export type LabWorkerResponse = LabWorkerTimeResponse | LabWorkerFreqResponse;

const ctx = self as unknown as {
  onmessage: ((ev: MessageEvent<LabWorkerRequest>) => void) | null;
  postMessage: (msg: LabWorkerResponse) => void;
};

ctx.onmessage = (ev: MessageEvent<LabWorkerRequest>) => {
  const { generation, signals, viewMode, freqBoundsCtHz, freqBoundsDtRad } = ev.data;

  // Stage 1: Evaluate time-domain signals immediately so slider scrubs feel instant
  const timeResults: Record<string, EvaluatedSignal> = {};
  for (const sig of signals) {
    if (!sig.visible) continue;
    timeResults[sig.id] = evaluateSignal(sig.definition);
  }
  ctx.postMessage({ kind: 'time', generation, timeResults });

  // Stage 2: If Frequency view is open, run unmodified CTFT/DTFT engine off main thread
  if (viewMode === 'time') return;

  const freqResults: Record<string, LabWorkerFreqEntry> = {};
  for (const sig of signals) {
    if (!sig.visible) continue;
    const def = sig.definition;
    if (def.domain === 'ct') {
      const ctft = evaluateCtft({
        id: def.id,
        name: def.name,
        expression: def.expression,
        tMin: def.tMin,
        tMax: def.tMax,
        numSamples: def.numSamples,
        freqUnit: 'hz',
        fMin: freqBoundsCtHz[0],
        fMax: freqBoundsCtHz[1],
        numFreqPoints: 480,
        params: def.params,
      });
      freqResults[sig.id] = { id: sig.id, domain: 'ct', ctft };
    } else {
      const dtft = evaluateDtft({
        id: def.id,
        name: def.name,
        expression: def.expression,
        nMin: def.nMin,
        nMax: def.nMax,
        freqUnit: 'rad',
        omegaMin: freqBoundsDtRad[0],
        omegaMax: freqBoundsDtRad[1],
        numFreqPoints: 480,
        params: def.params,
      });
      freqResults[sig.id] = { id: sig.id, domain: 'dt', dtft };
    }
  }
  ctx.postMessage({ kind: 'freq', generation, freqResults });
};
