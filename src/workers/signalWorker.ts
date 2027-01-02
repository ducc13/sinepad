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
  /** During live slider/scrub drags, cap CT points at <= ~2048 for smooth 60fps preview. */
  previewMaxSamples?: number;
}

export interface LabWorkerTimeResponse {
  kind: 'time';
  generation: number;
  isPreview: boolean;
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
  isPreview: boolean;
  freqResults: Record<string, LabWorkerFreqEntry>;
}

export type LabWorkerResponse = LabWorkerTimeResponse | LabWorkerFreqResponse;

const ctx = self as unknown as {
  onmessage: ((ev: MessageEvent<LabWorkerRequest>) => void) | null;
  postMessage: (msg: LabWorkerResponse) => void;
};

const timeCache = new Map<string, { sigKey: string; result: EvaluatedSignal }>();
const lastPostedKey = new Map<string, string>();

function buildSignalKey(def: SignalDefinition, effectiveSamples: number): string {
  const pStr = def.params.map((p) => `${p.name}=${p.value}`).join(',');
  return `${def.domain}|${def.expression}|${def.tMin}|${def.tMax}|${effectiveSamples}|${def.nMin}|${def.nMax}|${pStr}`;
}

function getEffectiveDef(def: SignalDefinition, previewMaxSamples?: number): SignalDefinition {
  if (previewMaxSamples && previewMaxSamples > 0 && def.domain === 'ct' && def.numSamples > previewMaxSamples) {
    return { ...def, numSamples: previewMaxSamples };
  }
  return def;
}

ctx.onmessage = (ev: MessageEvent<LabWorkerRequest>) => {
  const { generation, signals, viewMode, freqBoundsCtHz, freqBoundsDtRad, previewMaxSamples } = ev.data;
  const isPreview = Boolean(previewMaxSamples && previewMaxSamples > 0);

  // Stage 1: Evaluate time-domain signals; only send changed signals back over postMessage
  const timeResults: Record<string, EvaluatedSignal> = {};
  const activeIds = new Set<string>();
  const effectiveDefs = new Map<string, SignalDefinition>();

  for (const sig of signals) {
    activeIds.add(sig.id);
    if (!sig.visible) continue;
    const effDef = getEffectiveDef(sig.definition, previewMaxSamples);
    effectiveDefs.set(sig.id, effDef);
    const key = buildSignalKey(effDef, effDef.numSamples);
    let evaluated: EvaluatedSignal;
    const cached = timeCache.get(sig.id);
    if (cached && cached.sigKey === key) {
      evaluated = cached.result;
    } else {
      evaluated = evaluateSignal(effDef);
      timeCache.set(sig.id, { sigKey: key, result: evaluated });
    }
    if (lastPostedKey.get(sig.id) !== key) {
      lastPostedKey.set(sig.id, key);
      timeResults[sig.id] = evaluated;
    }
  }
  for (const cachedId of timeCache.keys()) {
    if (!activeIds.has(cachedId)) {
      timeCache.delete(cachedId);
      lastPostedKey.delete(cachedId);
    }
  }
  ctx.postMessage({ kind: 'time', generation, isPreview, timeResults });

  // Stage 2: Frequency transform if Frequency or Both view is active
  if (viewMode === 'time') return;

  const numFreqPoints = isPreview ? 220 : 480;
  const freqResults: Record<string, LabWorkerFreqEntry> = {};
  for (const sig of signals) {
    if (!sig.visible) continue;
    const def = effectiveDefs.get(sig.id) ?? sig.definition;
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
        numFreqPoints,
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
        numFreqPoints,
        params: def.params,
      });
      freqResults[sig.id] = { id: sig.id, domain: 'dt', dtft };
    }
  }
  ctx.postMessage({ kind: 'freq', generation, isPreview, freqResults });
};
