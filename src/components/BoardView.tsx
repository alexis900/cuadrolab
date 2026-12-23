import { rowsForEnclosure } from '../domain/rebt';
import type { Analysis, DeviceType, Project } from '../domain/types';
import { useI18n } from '../i18n';
import { EnclosureView } from './EnclosureView';
import { Bolt, CircuitBoard, ConsumerUnit, Gauge, Layers } from './IconMCP';

interface BoardViewProps {
  project: Project;
  analysis: Analysis;
  selectedId: string | null;
  onSelectDevice: (deviceId: string | null) => void;
  onAddDeviceAt: (type: DeviceType, rail: number, desiredSlot: number) => void;
  onMoveDevice: (deviceId: string, rail: number, desiredSlot: number) => void;
  onNudgeDevice: (deviceId: string, dx: number, dy: number) => void;
  onDeleteDevice: (deviceId: string) => void;
  onDuplicateDevice: (deviceId: string) => void;
}

export function BoardView({
  project,
  analysis,
  selectedId,
  onSelectDevice,
  onAddDeviceAt,
  onMoveDevice,
  onNudgeDevice,
  onDeleteDevice,
  onDuplicateDevice,
}: BoardViewProps) {
  const { t, formatNumber } = useI18n();
  const rows = rowsForEnclosure(project.enclosureModules);
  const isDwelling = project.installation === 'dwelling';
  const subtitle = isDwelling
    ? t('board.subtitleDwelling', {
        installation: t(`installations.${project.installation}`),
        grade: t(`grades.${project.grade}`),
        system: t(`systems.${project.system}`),
      })
    : t('board.subtitleOther', {
        installation: t(`installations.${project.installation}`),
        system: t(`systems.${project.system}`),
      });

  const summary = analysis.summary;

  return (
    <section className="board-column">
      <div className="board-heading">
        <div>
          <p className="board-kicker">{t('board.kicker')}</p>
          <h1 className="board-title">{t('board.title')}</h1>
          <p className="board-subtitle">{subtitle}</p>
        </div>
        <span className="board-chip">
          <ConsumerUnit size={16} />
          {t('board.enclosureChip', { modules: project.enclosureModules, rows })}
        </span>
      </div>

      <EnclosureView
        project={project}
        analysis={analysis}
        mode="design"
        selectedId={selectedId}
        onSelectDevice={(deviceId) => onSelectDevice(deviceId)}
        onDropLibrary={(type, rail, slot) => onAddDeviceAt(type, rail, slot)}
        onMoveDevice={onMoveDevice}
        onToggleDevice={() => undefined}
        onNudgeDevice={onNudgeDevice}
        onDeleteDevice={onDeleteDevice}
        onDuplicateDevice={onDuplicateDevice}
      />

      <div className="stats-row">
        <article className="stat-card">
          <span className="stat-icon stat-icon-orange" aria-hidden="true">
            <Bolt size={18} />
          </span>
          <div className="stat-copy">
            <span className="stat-label">{t('stats.power')}</span>
            <strong className="stat-value">{formatNumber(summary.totalPower)} W</strong>
            <span className="stat-caption">{t('stats.powerCaption')}</span>
          </div>
        </article>
        <article className="stat-card">
          <span className="stat-icon stat-icon-teal" aria-hidden="true">
            <Gauge size={18} />
          </span>
          <div className="stat-copy">
            <span className="stat-label">{t('stats.current')}</span>
            <strong className="stat-value">{formatNumber(summary.demandCurrent)} A</strong>
            <span className="stat-caption">{t('stats.currentCaption')}</span>
          </div>
        </article>
        <article className="stat-card">
          <span className="stat-icon stat-icon-blue" aria-hidden="true">
            <CircuitBoard size={18} />
          </span>
          <div className="stat-copy">
            <span className="stat-label">{t('stats.circuits')}</span>
            <strong className="stat-value">{formatNumber(summary.circuitCount)}</strong>
            <span className="stat-caption">{t('stats.circuitsCaption')}</span>
          </div>
        </article>
        <article className="stat-card">
          <span className="stat-icon stat-icon-slate" aria-hidden="true">
            <Layers size={18} />
          </span>
          <div className="stat-copy">
            <span className="stat-label">{t('stats.occupancy')}</span>
            <strong className="stat-value">
              {formatNumber(summary.usedModules)}/{formatNumber(summary.enclosureModules)} M
            </strong>
            <span className="stat-caption">
              {t('stats.freeModules', { count: summary.freeModules })}
            </span>
          </div>
        </article>
      </div>
    </section>
  );
}
