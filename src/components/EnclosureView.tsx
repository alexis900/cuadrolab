import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type DragEvent,
  type KeyboardEvent,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import { clamp, deviceModules } from '../domain/calc';
import { deviceIssues } from '../domain/compliance';
import { MODULES_PER_ROW, rowsForEnclosure } from '../domain/rebt';
import { isDeviceLive, switchOf } from '../domain/simulation';
import type { Analysis, Device, DeviceType, Project } from '../domain/types';
import { useI18n } from '../i18n';
import { DeviceCard } from './DeviceCard';
import { DEVICE_DRAG_MIME, MOVE_DRAG_MIME } from './dragTypes';
import { Plus, Refresh } from './IconMCP';

const ZOOM_MIN = 0.6;
const ZOOM_MAX = 1.5;
const ZOOM_STEP = 0.1;

interface EnclosureViewProps {
  project: Project;
  analysis: Analysis;
  mode: 'design' | 'simulation';
  selectedId?: string | null;
  onSelectDevice?: (deviceId: string) => void;
  onDropLibrary?: (type: DeviceType, rail: number, desiredSlot: number) => void;
  onMoveDevice?: (deviceId: string, rail: number, desiredSlot: number) => void;
  onToggleDevice?: (deviceId: string) => void;
  onNudgeDevice?: (deviceId: string, dx: number, dy: number) => void;
  onDeleteDevice?: (deviceId: string) => void;
  onDuplicateDevice?: (deviceId: string) => void;
}

interface DraggingState {
  kind: 'move' | 'library';
  deviceId?: string;
  modules: number;
}

interface DropTarget {
  rail: number;
  slot: number;
  modules: number;
}

const DEVICE_TYPES: readonly DeviceType[] = ['iga', 'rcd', 'mcb', 'spd', 'contactor'];

function isDeviceType(value: string): value is DeviceType {
  return (DEVICE_TYPES as readonly string[]).includes(value);
}

export function EnclosureView({
  project,
  analysis,
  mode,
  selectedId = null,
  onSelectDevice,
  onDropLibrary,
  onMoveDevice,
  onToggleDevice,
  onNudgeDevice,
  onDeleteDevice,
  onDuplicateDevice,
}: EnclosureViewProps) {
  const { t, formatNumber } = useI18n();
  const [dragging, setDragging] = useState<DraggingState | null>(null);
  const [dropTarget, setDropTarget] = useState<DropTarget | null>(null);
  const [zoom, setZoom] = useState(1);
  const [panning, setPanning] = useState(false);
  const viewportRef = useRef<HTMLDivElement>(null);
  const panRef = useRef<{
    pointerId: number;
    x: number;
    y: number;
    left: number;
    top: number;
  } | null>(null);

  const rows = rowsForEnclosure(project.enclosureModules);
  const issues = useMemo(() => deviceIssues(analysis), [analysis]);

  const changeZoom = (delta: number) => {
    setZoom((current) =>
      Math.round(clamp(current + delta, ZOOM_MIN, ZOOM_MAX) * 10) / 10,
    );
  };

  const handlePanStart = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.pointerType === 'touch' || event.button !== 0) return;
    const viewport = viewportRef.current;
    if (!viewport || event.target !== event.currentTarget) return;
    panRef.current = {
      pointerId: event.pointerId,
      x: event.clientX,
      y: event.clientY,
      left: viewport.scrollLeft,
      top: viewport.scrollTop,
    };
    viewport.setPointerCapture(event.pointerId);
    setPanning(true);
  };

  const handlePanMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const pan = panRef.current;
    const viewport = viewportRef.current;
    if (!pan || !viewport) return;
    viewport.scrollLeft = pan.left - (event.clientX - pan.x);
    viewport.scrollTop = pan.top - (event.clientY - pan.y);
  };

  const handlePanEnd = () => {
    const pan = panRef.current;
    const viewport = viewportRef.current;
    if (pan && viewport?.hasPointerCapture(pan.pointerId)) {
      viewport.releasePointerCapture(pan.pointerId);
    }
    panRef.current = null;
    setPanning(false);
  };

  useEffect(() => {
    const clear = () => {
      setDragging(null);
      setDropTarget(null);
    };
    window.addEventListener('dragend', clear);
    return () => window.removeEventListener('dragend', clear);
  }, []);

  const defaultDragModules = (): number => (project.system === 'tri' ? 4 : 2);

  const resolveModules = (event: DragEvent<HTMLDivElement>): number | null => {
    const types = Array.from(event.dataTransfer.types);
    if (types.includes(MOVE_DRAG_MIME)) {
      return dragging?.kind === 'move' ? dragging.modules : null;
    }
    if (types.includes(DEVICE_DRAG_MIME)) return defaultDragModules();
    return dragging?.modules ?? null;
  };

  const computeSlot = (clientX: number, element: HTMLDivElement, modules: number): number => {
    const rect = element.getBoundingClientRect();
    if (rect.width <= 0) return 0;
    const moduleWidth = rect.width / MODULES_PER_ROW;
    const desired = (clientX - rect.left) / moduleWidth - modules / 2;
    return clamp(Math.round(desired), 0, MODULES_PER_ROW - modules);
  };

  const handleDragOver = (event: DragEvent<HTMLDivElement>, rail: number) => {
    if (mode !== 'design') return;
    const types = Array.from(event.dataTransfer.types);
    const isMove = types.includes(MOVE_DRAG_MIME);
    const isLibrary = types.includes(DEVICE_DRAG_MIME);
    if (!isMove && !isLibrary) return;

    event.preventDefault();
    event.dataTransfer.dropEffect = isMove ? 'move' : 'copy';
    const modules = resolveModules(event);
    if (modules === null) return;
    const slot = computeSlot(event.clientX, event.currentTarget, modules);
    setDropTarget((previous) =>
      previous && previous.rail === rail && previous.slot === slot && previous.modules === modules
        ? previous
        : { rail, slot, modules },
    );
  };

  const handleDragLeave = (event: DragEvent<HTMLDivElement>) => {
    const next = event.relatedTarget as Node | null;
    if (!next || !event.currentTarget.contains(next)) {
      setDropTarget(null);
    }
  };

  const handleDrop = (event: DragEvent<HTMLDivElement>, rail: number) => {
    if (mode !== 'design') return;
    const types = Array.from(event.dataTransfer.types);
    const isMove = types.includes(MOVE_DRAG_MIME);
    const isLibrary = types.includes(DEVICE_DRAG_MIME);
    if (!isMove && !isLibrary) return;
    event.preventDefault();

    const modules =
      isMove && dragging?.kind === 'move'
        ? dragging.modules
        : defaultDragModules();
    const fallback =
      dropTarget && dropTarget.rail === rail ? dropTarget.slot : null;
    const slot = event.clientX
      ? computeSlot(event.clientX, event.currentTarget, modules)
      : (fallback ?? 0);

    if (isMove) {
      const deviceId =
        event.dataTransfer.getData(MOVE_DRAG_MIME) ||
        (dragging?.kind === 'move' ? dragging.deviceId : '');
      if (deviceId) onMoveDevice?.(deviceId, rail, slot);
    } else if (isLibrary) {
      const type = event.dataTransfer.getData(DEVICE_DRAG_MIME);
      if (isDeviceType(type)) onDropLibrary?.(type, rail, slot);
    }

    setDragging(null);
    setDropTarget(null);
  };

  const handleDeviceKeyDown = (event: KeyboardEvent<HTMLButtonElement>, device: Device) => {
    if (mode !== 'design') return;
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'd') {
      event.preventDefault();
      onDuplicateDevice?.(device.id);
      return;
    }
    if (event.key === 'Delete' || event.key === 'Backspace') {
      event.preventDefault();
      onDeleteDevice?.(device.id);
      return;
    }
    const moves: Record<string, [number, number]> = {
      ArrowLeft: [-1, 0],
      ArrowRight: [1, 0],
      ArrowUp: [0, -1],
      ArrowDown: [0, 1],
    };
    const move = moves[event.key];
    if (move) {
      event.preventDefault();
      onNudgeDevice?.(device.id, move[0], move[1]);
    }
  };

  const spaceUsedOnRail = (rail: number): number =>
    project.devices
      .filter((device) => device.rail === rail)
      .reduce((sum, device) => sum + deviceModules(device), 0);

  return (
    <div
      className={`board-canvas${mode === 'simulation' ? ' is-simulation' : ''}`}
      style={{ '--board-rows': String(rows) } as CSSProperties}
      role="region"
      aria-label={t('a11y.board')}
    >
      <span className="blueprint-corner blueprint-corner-tl" aria-hidden="true" />
      <span className="blueprint-corner blueprint-corner-tr" aria-hidden="true" />
      <span className="blueprint-corner blueprint-corner-bl" aria-hidden="true" />
      <span className="blueprint-corner blueprint-corner-br" aria-hidden="true" />
      <span className="blueprint-meta blueprint-meta-left" aria-hidden="true">
        CGMP-01 · REBT
      </span>
      <span className="blueprint-meta blueprint-meta-right" aria-hidden="true">
        {project.ipRating} · {project.ikRating}
      </span>

      <div
        ref={viewportRef}
        className={`board-viewport${panning ? ' is-panning' : ''}`}
        title={t('board.panHint')}
        onPointerDown={handlePanStart}
        onPointerMove={handlePanMove}
        onPointerUp={handlePanEnd}
        onPointerCancel={handlePanEnd}
      >
        <div
          className="board-stage"
          style={{ '--board-zoom': String(zoom) } as CSSProperties}
        >
          <div className="enclosure">
        <div className="enclosure-top">
          <span className="enclosure-screw" aria-hidden="true" />
          <div className="enclosure-title">
            <span className="enclosure-brand">CuadroLab</span>
            <span className="enclosure-name">{t('board.enclosureName')}</span>
          </div>
          <span className="enclosure-chip">
            {t('board.enclosureChip', { modules: project.enclosureModules, rows })}
          </span>
        </div>

        <div className="enclosure-plate">
          {Array.from({ length: rows }, (_, rail) => {
            const devices = project.devices.filter((device) => device.rail === rail);
            const preview = dropTarget?.rail === rail ? dropTarget : null;
            const used = spaceUsedOnRail(rail);
            return (
              <div className="board-row" key={rail}>
                <div className="rail-label" aria-hidden="true">
                  <span className="rail-index">{String(rail + 1).padStart(2, '0')}</span>
                  <span className="rail-count">{used}/12</span>
                </div>
                <div
                  className={`rail${preview ? ' has-drop' : ''}${
                    devices.length === 0 ? ' is-empty' : ''
                  }`}
                  data-rail={rail}
                  aria-label={t('board.railAria', {
                    number: rail + 1,
                    used,
                    total: MODULES_PER_ROW,
                  })}
                  onDragOver={(event) => handleDragOver(event, rail)}
                  onDragLeave={handleDragLeave}
                  onDrop={(event) => handleDrop(event, rail)}
                >
                  <div className="rail-slots" aria-hidden="true">
                    {Array.from({ length: MODULES_PER_ROW }, (_, slot) => (
                      <span key={slot} className="rail-slot" />
                    ))}
                  </div>
                  {devices.length === 0 && !preview ? (
                    <span className="rail-empty" aria-hidden="true">
                      {t('board.railEmpty')}
                    </span>
                  ) : null}
                  {devices.map((device) => {
                    const isSim = mode === 'simulation';
                    return (
                      <DeviceCard
                        key={device.id}
                        device={device}
                        selected={mode === 'design' && selectedId === device.id}
                        issue={issues.get(device.id)}
                        mode={mode}
                        switchState={isSim ? switchOf(project, device.id) : 'on'}
                        live={isSim ? isDeviceLive(project, device) : false}
                        onSelect={onSelectDevice}
                        onToggle={onToggleDevice}
                        onDragStartDevice={(deviceId, modules) =>
                          setDragging({ kind: 'move', deviceId, modules })
                        }
                        onDragEndDevice={() => {
                          setDragging(null);
                          setDropTarget(null);
                        }}
                        onDeviceKeyDown={handleDeviceKeyDown}
                      />
                    );
                  })}
                  {preview ? (
                    <span
                      className="drop-preview"
                      style={{ gridColumn: `${preview.slot + 1} / span ${preview.modules}` }}
                      aria-hidden="true"
                    />
                  ) : null}
                </div>
              </div>
            );
          })}
        </div>

        <div className="enclosure-foot" aria-hidden="true">
          <span>{mode === 'simulation' ? t('board.simHint') : t('board.hint')}</span>
          <span className="enclosure-foot-tag">18 mm / M</span>
        </div>
          </div>
        </div>
      </div>

      <div className="zoom-controls" role="group" aria-label={t('board.zoomAria')}>
        <button
          type="button"
          onClick={() => changeZoom(-ZOOM_STEP)}
          disabled={zoom <= ZOOM_MIN + 0.001}
          aria-label={t('board.zoomOut')}
          title={t('board.zoomOut')}
        >
          <span aria-hidden="true">−</span>
        </button>
        <span className="zoom-value" aria-live="polite">
          {formatNumber(Math.round(zoom * 100))} %
        </span>
        <button
          type="button"
          onClick={() => changeZoom(ZOOM_STEP)}
          disabled={zoom >= ZOOM_MAX - 0.001}
          aria-label={t('board.zoomIn')}
          title={t('board.zoomIn')}
        >
          <Plus size={14} />
        </button>
        <span className="zoom-divider" aria-hidden="true" />
        <button
          type="button"
          className="zoom-reset"
          onClick={() => setZoom(1)}
          disabled={Math.abs(zoom - 1) < 0.001}
          aria-label={t('board.zoomReset')}
          title={t('board.zoomReset')}
        >
          <Refresh size={13} />
        </button>
      </div>
    </div>
  );
}
