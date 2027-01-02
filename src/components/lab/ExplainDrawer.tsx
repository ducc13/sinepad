import { useState } from 'react';
import { AlertTriangle, BookOpen, ChevronDown, ChevronUp, Sparkles } from 'lucide-react';
import { SIGNAL_CONVENTIONS } from '../../core/math/conventions';
import type { SignalMetadata } from '../../core/signal/types';
import { EquationBlock } from '../EquationBlock';

interface ExplainDrawerProps {
  metadata?: SignalMetadata;
  expression: string;
  domain: 'ct' | 'dt';
}

export function ExplainDrawer({ metadata, expression, domain }: ExplainDrawerProps) {
  const [open, setOpen] = useState(false);

  const oneLineNotice =
    metadata?.whatToNotice ||
    `Edit any symbol or variable in ${domain === 'ct' ? 'x(t)' : 'x[n]'} = ${expression} to create live sliders; drag on the canvas to pan or zoom.`;

  return (
    <section className="lab-explain-drawer" aria-label="Explanation and mathematical conventions">
      <button
        type="button"
        className="lab-explain-trigger ui-sans"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
      >
        <div className="lab-explain-preview">
          <Sparkles size={15} style={{ flexShrink: 0, marginTop: 3 }} aria-hidden="true" />
          <p className="lab-explain-notice">
            <strong>What to notice: </strong>
            {oneLineNotice}
          </p>
        </div>
        <span className="lab-explain-btn-label">
          <span>{open ? 'Hide' : 'Explain'}</span>
          {open ? <ChevronUp size={15} aria-hidden="true" /> : <ChevronDown size={15} aria-hidden="true" />}
        </span>
      </button>

      {open && (
        <div className="lab-explain-body">
          {metadata && (
            <div className="lab-explain-meta">
              <div className="lab-explain-meta-head">
                <h3>{metadata.title || 'Signal Notes'}</h3>
                {metadata.latex && <EquationBlock latex={metadata.latex} displayMode={false} />}
              </div>

              {metadata.whatsHappening && (
                <p>
                  <strong>What&apos;s happening: </strong>
                  {metadata.whatsHappening}
                </p>
              )}

              {metadata.why && (
                <p>
                  <strong>WHY: </strong>
                  {metadata.why}
                </p>
              )}

              {metadata.misconception && (
                <p className="lab-explain-misconception">
                  <AlertTriangle size={15} style={{ flexShrink: 0, marginTop: 3 }} aria-hidden="true" />
                  <span>
                    <strong>Common misconception: </strong>
                    {metadata.misconception}
                  </span>
                </p>
              )}
            </div>
          )}

          <div className="lab-explain-conventions">
            <div className="lab-explain-conv-title ui-sans">
              <BookOpen size={15} aria-hidden="true" />
              <strong>Mathematical Conventions (AGENTS.md)</strong>
            </div>
            <div className="lab-explain-conv-list">
              {SIGNAL_CONVENTIONS.map((item) => (
                <div key={item.id} className="lab-explain-conv-item">
                  <div className="lab-explain-conv-item-head">
                    <strong>{item.title}</strong>
                    <code className="mono">{item.symbol}</code>
                  </div>
                  <EquationBlock latex={item.latex} displayMode={false} />
                  <p>{item.description}</p>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
