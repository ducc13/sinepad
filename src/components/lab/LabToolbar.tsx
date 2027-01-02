import { useEffect, useRef, useState } from 'react';
import {
  ArrowRight,
  BookOpen,
  Check,
  ChevronDown,
  Copy,
  PanelLeftOpen,
  Send,
  Square,
  Volume2,
} from 'lucide-react';
import { SYLLABUS_MODULES } from '../../core/modules';
import { SIGNAL_PRESETS } from '../../core/signal/presets';
import type { SignalDefinition } from '../../core/signal/types';
import type { LabViewMode } from '../../workers/signalWorker';

interface LabToolbarProps {
  drawerOpen: boolean;
  onOpenDrawer: () => void;
  viewMode: LabViewMode;
  onViewModeChange: (mode: LabViewMode) => void;
  complexMode: 're-im' | 'mag-phase';
  onComplexModeChange: (mode: 're-im' | 'mag-phase') => void;
  playingAudio: boolean;
  onToggleAudio: () => void;
  copiedLink: boolean;
  onCopyShareLink: () => void;
  onLoadPreset: (preset: SignalDefinition) => void;
  onSendToModule: (path: string, label: string) => void;
}

export function LabToolbar({
  drawerOpen,
  onOpenDrawer,
  viewMode,
  onViewModeChange,
  complexMode,
  onComplexModeChange,
  playingAudio,
  onToggleAudio,
  copiedLink,
  onCopyShareLink,
  onLoadPreset,
  onSendToModule,
}: LabToolbarProps) {
  const [examplesOpen, setExamplesOpen] = useState(false);
  const [sendOpen, setSendOpen] = useState(false);
  const examplesRef = useRef<HTMLDivElement | null>(null);
  const sendRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setExamplesOpen(false);
        setSendOpen(false);
      }
    };
    const onDown = (e: MouseEvent) => {
      if (examplesRef.current && !examplesRef.current.contains(e.target as Node)) {
        setExamplesOpen(false);
      }
      if (sendRef.current && !sendRef.current.contains(e.target as Node)) {
        setSendOpen(false);
      }
    };
    window.addEventListener('keydown', onKey);
    window.addEventListener('mousedown', onDown);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('mousedown', onDown);
    };
  }, []);

  const targetModules = SYLLABUS_MODULES.filter((m) => m.active && m.path !== '/lab');

  return (
    <div className="lab-toolbar ui-sans" role="toolbar" aria-label="Lab workspace controls">
      <div className="lab-toolbar-group">
        {!drawerOpen && (
          <button
            type="button"
            className="btn btn-sm"
            onClick={onOpenDrawer}
            aria-label="Open signals panel"
          >
            <PanelLeftOpen size={15} aria-hidden="true" />
            <span>Signals</span>
          </button>
        )}

        <div className="lab-segmented" role="group" aria-label="Domain view mode">
          {(
            [
              { id: 'time', label: 'Time' },
              { id: 'freq', label: 'Frequency' },
              { id: 'both', label: 'Both' },
            ] as Array<{ id: LabViewMode; label: string }>
          ).map((item) => (
            <button
              key={item.id}
              type="button"
              className={viewMode === item.id ? 'is-active' : undefined}
              aria-pressed={viewMode === item.id}
              onClick={() => onViewModeChange(item.id)}
            >
              {item.label}
            </button>
          ))}
        </div>

        <div className="lab-segmented" role="group" aria-label="Complex trace representation">
          <button
            type="button"
            className={complexMode === 're-im' ? 'is-active' : undefined}
            aria-pressed={complexMode === 're-im'}
            onClick={() => onComplexModeChange('re-im')}
          >
            Re / Im
          </button>
          <button
            type="button"
            className={complexMode === 'mag-phase' ? 'is-active' : undefined}
            aria-pressed={complexMode === 'mag-phase'}
            onClick={() => onComplexModeChange('mag-phase')}
          >
            |X| / ∠
          </button>
        </div>
      </div>

      <div className="lab-toolbar-group">
        <div className="lab-menu-wrap" ref={examplesRef}>
          <button
            type="button"
            className="btn btn-sm"
            aria-haspopup="menu"
            aria-expanded={examplesOpen}
            onClick={() => {
              setExamplesOpen((v) => !v);
              setSendOpen(false);
            }}
          >
            <BookOpen size={14} aria-hidden="true" />
            <span>Examples</span>
            <ChevronDown size={13} aria-hidden="true" />
          </button>

          {examplesOpen && (
            <div className="lab-dropdown-menu" role="menu" aria-label="Example signals">
              {SIGNAL_PRESETS.map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  role="menuitem"
                  className="lab-dropdown-item"
                  onClick={() => {
                    onLoadPreset(structuredClone(preset));
                    setExamplesOpen(false);
                  }}
                >
                  <span className="lab-dropdown-title">{preset.name}</span>
                  <span className="mono lab-dropdown-sub">{preset.expression}</span>
                </button>
              ))}
            </div>
          )}
        </div>

        <button
          type="button"
          className="btn btn-sm"
          onClick={onToggleAudio}
          aria-pressed={playingAudio}
          title="Play selected signal via Web Audio (safe clamped gain)"
        >
          {playingAudio ? <Square size={14} aria-hidden="true" /> : <Volume2 size={14} aria-hidden="true" />}
          <span>{playingAudio ? 'Stop' : 'Listen'}</span>
        </button>

        <button type="button" className="btn btn-sm" onClick={onCopyShareLink}>
          {copiedLink ? <Check size={14} aria-hidden="true" /> : <Copy size={14} aria-hidden="true" />}
          <span>{copiedLink ? 'Copied' : 'Share'}</span>
        </button>

        <div className="lab-menu-wrap" ref={sendRef}>
          <button
            type="button"
            className="btn btn-sm"
            aria-haspopup="menu"
            aria-expanded={sendOpen}
            onClick={() => {
              setSendOpen((v) => !v);
              setExamplesOpen(false);
            }}
          >
            <Send size={14} aria-hidden="true" />
            <span>Send to</span>
            <ChevronDown size={13} aria-hidden="true" />
          </button>

          {sendOpen && (
            <div className="lab-dropdown-menu align-right" role="menu" aria-label="Send active signal to another lab">
              {targetModules.map((mod) => (
                <button
                  key={mod.path}
                  type="button"
                  role="menuitem"
                  className="lab-dropdown-item-row"
                  onClick={() => {
                    onSendToModule(mod.path, mod.label);
                    setSendOpen(false);
                  }}
                >
                  <span>{mod.label}</span>
                  <ArrowRight size={13} aria-hidden="true" />
                </button>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
