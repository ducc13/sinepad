import type { MathNode } from 'mathjs';
import { ALLOWED_CONSTANTS, ALLOWED_FUNCTIONS, parseSafeAst } from '../math/sandbox';
import type { SignalParameter } from './types';

export const MAX_AUTO_SLIDERS = 6;

const JOINED_FUNC_PREFIXES = [
  'sinc',
  'rect',
  'sign',
  'ramp',
  'delta',
  'abs',
  'exp',
  'sin',
  'cos',
  'tan',
  'tri',
  'sgn',
  'log',
  'sqrt',
  'u',
];

function detectTypoOrWrongVar(sym: string, varName: 't' | 'n', hasDomainVarInAst: boolean): string | null {
  if (/^\d*pit$/i.test(sym)) {
    return 'Did you mean `2*pi*t` (use `*` between `pi` and `t`)?';
  }
  if (/^\d*pin$/i.test(sym)) {
    return 'Did you mean `2*pi*n` (use `*` between `pi` and `n`)?';
  }
  const piMatch = sym.match(/^(\d*)pi([a-zA-Z0-9_]+)$/i);
  if (piMatch) {
    return `Did you mean \`pi*${piMatch[2]}\`?`;
  }

  for (const fn of JOINED_FUNC_PREFIXES) {
    if (sym.toLowerCase() === `${fn}${varName}`) {
      return `Did you mean \`${fn}(${varName})\`?`;
    }
    const altVar = varName === 't' ? 'n' : 't';
    if (sym.toLowerCase() === `${fn}${altVar}`) {
      return `Did you mean \`${fn}(${varName})\`?`;
    }
  }

  if (varName === 't' && (sym === 'x' || sym === 'y')) {
    return `\`${sym}\` isn't the time variable; use \`t\`.`;
  }
  if (varName === 'n' && (sym === 'x' || sym === 'y' || (sym === 't' && !hasDomainVarInAst))) {
    return `\`${sym}\` isn't the discrete index variable; use \`n\`.`;
  }

  return null;
}

function defaultParamSpec(name: string): SignalParameter {
  if (/^(f|f0|f1|f2|fc|B)$/i.test(name)) {
    return { name, label: name, value: 1, min: 0.1, max: 10, step: 0.1 };
  }
  if (/^(w|w0|omega|omega0)$/i.test(name)) {
    return { name, label: name, value: 2, min: 0, max: 12.56, step: 0.05 };
  }
  if (/^(phi|theta|phase)$/i.test(name)) {
    return { name, label: name, value: 0, min: -3.14, max: 3.14, step: 0.05 };
  }
  if (/^(a|alpha|sigma|tau)$/i.test(name)) {
    return { name, label: name, value: 1, min: 0, max: 5, step: 0.05 };
  }
  if (/^(W|T)$/.test(name)) {
    return { name, label: name, value: 2, min: 0.2, max: 8, step: 0.1 };
  }
  if (/^(A|K|gain|b|c)$/.test(name)) {
    return { name, label: name, value: 1, min: -5, max: 5, step: 0.1 };
  }
  return { name, label: name, value: 1, min: -5, max: 5, step: 0.05 };
}

export interface AutoSliderSyncResult {
  params: SignalParameter[];
  hint?: string;
  capNotice?: string;
  blockedSymbols: string[];
  parseFailed: boolean;
}

/**
 * Inspects free symbols in `expression` using Math.js's sandbox AST and keeps `params`
 * synced without turning typoed names (`pit`, `sint`, lone `x`/`y`) into spurious sliders.
 */
export function syncAutoParams(
  expression: string,
  domain: 'ct' | 'dt',
  existingParams: SignalParameter[]
): AutoSliderSyncResult {
  const trimmed = expression.trim();
  if (!trimmed) {
    return {
      params: existingParams,
      blockedSymbols: [],
      parseFailed: false,
    };
  }

  let root: MathNode;
  try {
    root = parseSafeAst(trimmed);
  } catch {
    // Preserve existing sliders mid-edit when syntax is temporarily incomplete
    return {
      params: existingParams,
      blockedSymbols: [],
      parseFailed: true,
    };
  }

  const varName = domain === 'ct' ? 't' : 'n';
  let hasDomainVarInAst = false;
  const discovered: string[] = [];
  const seen = new Set<string>();

  root.traverse((node, _path, parent) => {
    if (node.type !== 'SymbolNode') return;
    const isCallee =
      parent &&
      parent.type === 'FunctionNode' &&
      (parent as unknown as { fn: MathNode }).fn === node;
    if (isCallee) return;

    const symName = (node as unknown as { name: string }).name;
    if (symName === varName) {
      hasDomainVarInAst = true;
      return;
    }
    if (ALLOWED_FUNCTIONS.has(symName) || ALLOWED_CONSTANTS.has(symName)) return;
    if (!seen.has(symName)) {
      seen.add(symName);
      discovered.push(symName);
    }
  });

  const existingMap = new Map(existingParams.map((p) => [p.name, p]));
  const blockedSymbols: string[] = [];
  let firstHint: string | undefined;
  const nextParams: SignalParameter[] = [];
  let capHit = false;

  for (const sym of discovered) {
    const typoHint = detectTypoOrWrongVar(sym, varName, hasDomainVarInAst);
    if (typoHint) {
      blockedSymbols.push(sym);
      if (!firstHint) firstHint = typoHint;
      continue;
    }

    if (nextParams.length >= MAX_AUTO_SLIDERS) {
      capHit = true;
      continue;
    }

    const existing = existingMap.get(sym);
    nextParams.push(existing ? existing : defaultParamSpec(sym));
  }

  return {
    params: nextParams,
    hint: firstHint,
    capNotice: capHit
      ? `Slider limit reached: at most ${MAX_AUTO_SLIDERS} parameter sliders per signal are shown automatically.`
      : undefined,
    blockedSymbols,
    parseFailed: false,
  };
}
