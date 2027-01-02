import { memo, useRef, useState } from 'react';
import { ChevronUp, PanelLeftClose, Plus } from 'lucide-react';
import type { AutoSliderSyncResult } from '../../core/signal/autoParams';
import type { SignalDefinition } from '../../core/signal/types';
import { SignalRow, type LabSignalItem } from './SignalRow';

interface SignalDrawerProps {
  signals: LabSignalItem[];
  selectedId: string;
  signalErrors: Record<string, string | undefined>;
  autoFeedback: Record<string, AutoSliderSyncResult>;
  desktopOpen: boolean;
  onToggleDesktopOpen: () => void;
  onSelectSignal: (id: string) => void;
  onAddSignal: () => void;
  onUpdateDefinition: (id: string, patch: Partial<SignalDefinition>, clearPresetMeta?: boolean) => void;
  onParamPreview: (id: string, paramName: string, nextValue: number) => void;
  onParamCommit: (id: string, paramName: string, nextValue: number) => void;
  onDomainChange: (id: string, domain: 'ct' | 'dt') => void;
  onCycleColor: (id: string) => void;
  onToggleVisible: (id: string) => void;
  onRemoveSignal: (id: string) => void;
}

export type SheetSnap = 'peek' | 'half' | 'full';

export const SignalDrawer = memo(function SignalDrawer({
  signals,
  selectedId,
  signalErrors,
  autoFeedback,
  desktopOpen,
  onToggleDesktopOpen,
  onSelectSignal,
  onAddSignal,
  onUpdateDefinition,
  onParamPreview,
  onParamCommit,
  onDomainChange,
  onCycleColor,
  onToggleVisible,
  onRemoveSignal,
}: SignalDrawerProps) {
  const [sheetSnap, setSheetSnap] = useState<SheetSnap>('half');
  const dragStartRef = useRef<{ y: number; startSnap: SheetSnap } | null>(null);

  const cycleSheetSnap = () => {
    setSheetSnap((s) => (s === 'peek' ? 'half' : s === 'half' ? 'full' : 'peek'));
  };

  const handleHandlePointerDown = (e: React.PointerEvent<HTMLButtonElement>) => {
    e.currentTarget.setPointerCapture?.(e.pointerId);
    dragStartRef.current = { y: e.clientY, startSnap: sheetSnap };
  };

  const handleHandlePointerUp = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (!dragStartRef.current) return;
    const dy = e.clientY - dragStartRef.current.y;
    const start = dragStartRef.current.startSnap;
    dragStartRef.current = null;
    if (Math.abs(dy) < 18) {
      cycleSheetSnap();
      return;
    }
    if (dy < -24) {
      setSheetSnap(start === 'peek' ? 'half' : 'full');
    } else if (dy > 24) {
      setSheetSnap(start === 'full' ? 'half' : 'peek');
    }
  };

  return (
    <aside
      className={`lab-signal-drawer snap-${sheetSnap}${desktopOpen ? ' is-open' : ' is-collapsed'}`}
      aria-label="Signals list"
    >
      <div className="lab-sheet-grab-row">
        <button
          type="button"
          className="lab-sheet-handle"
          aria-label={`Signals bottom sheet (${sheetSnap}). Tap or drag to resize.`}
          aria-expanded={sheetSnap !== 'peek'}
          onPointerDown={handleHandlePointerDown}
          onPointerUp={handleHandlePointerUp}
        >
          <span className="lab-sheet-pill" aria-hidden="true" />
          <span className="ui-sans lab-sheet-handle-label">
            Signals ({signals.length})
            <ChevronUp
              size={14}
              aria-hidden="true"
              style={{
                transform: sheetSnap === 'full' ? 'rotate(180deg)' : 'rotate(0deg)',
              }}
            />
          </span>
        </button>
        <button
          type="button"
          className="btn btn-sm lab-sheet-add-btn"
          onClick={onAddSignal}
          aria-label="Add signal"
        >
          <Plus size={15} aria-hidden="true" />
          <span>Add</span>
        </button>
      </div>

      <div className="lab-drawer-header ui-sans">
        <h2 className="lab-drawer-title">Signals</h2>
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem' }}>
          <button type="button" className="btn btn-sm" onClick={onAddSignal} aria-label="Add signal">
            <Plus size={15} aria-hidden="true" />
            <span>Add</span>
          </button>
          <button
            type="button"
            className="btn btn-sm lab-drawer-collapse-btn"
            onClick={onToggleDesktopOpen}
            aria-label="Collapse signals panel"
            title="Collapse signals panel"
          >
            <PanelLeftClose size={15} aria-hidden="true" />
          </button>
        </div>
      </div>

      <div className="lab-drawer-scroll">
        {signals.map((sig, index) => (
          <SignalRow
            key={sig.id}
            item={sig}
            index={index}
            isSelected={sig.id === selectedId}
            canRemove={signals.length > 1}
            errorText={signalErrors[sig.id]}
            autoHint={autoFeedback[sig.id]?.hint}
            capNotice={autoFeedback[sig.id]?.capNotice}
            onSelect={onSelectSignal}
            onUpdateDefinition={onUpdateDefinition}
            onParamPreview={onParamPreview}
            onParamCommit={onParamCommit}
            onDomainChange={onDomainChange}
            onCycleColor={onCycleColor}
            onToggleVisible={onToggleVisible}
            onRemove={onRemoveSignal}
          />
        ))}
      </div>
    </aside>
  );
});
