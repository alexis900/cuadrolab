import type {
  Analysis,
  Device,
  Project,
  ProjectSettingsPatch,
  SettingsSection,
} from '../domain/types';
import { useI18n } from '../i18n';
import { CompliancePanel } from './CompliancePanel';
import { DeviceInspector } from './DeviceInspector';
import { CircleCheck, ShieldCheck, WarningTriangle, XCircle } from './IconMCP';
import { SettingsPanel } from './SettingsPanel';

export type InspectorTab = 'props' | 'rebt';

interface InspectorProps {
  project: Project;
  analysis: Analysis;
  selectedDevice: Device | null;
  tab: InspectorTab;
  onChangeTab: (tab: InspectorTab) => void;
  onUpdateSettings: (patch: ProjectSettingsPatch) => void;
  onUpdateDevice: (device: Device) => void;
  onMoveToRow: (deviceId: string, rail: number, slot: number) => void;
  onDuplicateDevice: (deviceId: string) => void;
  onDeleteDevice: (deviceId: string) => void;
  onSetCircuitRcd: (mcbId: string, rcdId: string | null) => void;
  onApplyRecommendedSection: (mcbId: string) => void;
  onClearSelection: () => void;
  onOpenDevice: (deviceId: string) => void;
  onOpenSettings: (section: SettingsSection) => void;
  settingsFocus: { section: SettingsSection; nonce: number } | null;
}

export function Inspector({
  project,
  analysis,
  selectedDevice,
  tab,
  onChangeTab,
  onUpdateSettings,
  onUpdateDevice,
  onMoveToRow,
  onDuplicateDevice,
  onDeleteDevice,
  onSetCircuitRcd,
  onApplyRecommendedSection,
  onClearSelection,
  onOpenDevice,
  onOpenSettings,
  settingsFocus,
}: InspectorProps) {
  const { t } = useI18n();
  const issueCount = analysis.counts.fail + analysis.counts.warn;
  const issueTone =
    analysis.counts.fail > 0 ? 'fail' : analysis.counts.warn > 0 ? 'warn' : 'pass';

  return (
    <aside className="inspector-panel" aria-label={t('a11y.inspector')}>
      <div className="inspector-tabs" role="tablist" aria-label={t('a11y.inspector')}>
        <button
          id="inspector-tab-props"
          type="button"
          role="tab"
          aria-selected={tab === 'props'}
          aria-controls="inspector-panel-content"
          className={`inspector-tab${tab === 'props' ? ' active' : ''}`}
          onClick={() => onChangeTab('props')}
        >
          {t('inspector.props')}
        </button>
        <button
          id="inspector-tab-rebt"
          type="button"
          role="tab"
          aria-selected={tab === 'rebt'}
          aria-controls="inspector-panel-content"
          className={`inspector-tab${tab === 'rebt' ? ' active' : ''}`}
          onClick={() => onChangeTab('rebt')}
        >
          <ShieldCheck size={16} />
          {t('inspector.rebt')}
          <span
            className={`tab-badge tab-badge-${issueTone}`}
            aria-label={t('inspector.rebtTabAria', { count: issueCount })}
          >
            {issueTone === 'pass' ? (
              <CircleCheck size={13} />
            ) : issueTone === 'warn' ? (
              <WarningTriangle size={12} />
            ) : (
              <XCircle size={12} />
            )}
            {issueCount > 0 ? issueCount : null}
          </span>
        </button>
      </div>

      <div
        id="inspector-panel-content"
        className="inspector-scroll"
        role="tabpanel"
        aria-labelledby={tab === 'props' ? 'inspector-tab-props' : 'inspector-tab-rebt'}
      >
        {tab === 'rebt' ? (
          <CompliancePanel
            project={project}
            analysis={analysis}
            onOpenDevice={onOpenDevice}
            onOpenSettings={onOpenSettings}
          />
        ) : selectedDevice ? (
          <DeviceInspector
            project={project}
            analysis={analysis}
            device={selectedDevice}
            onUpdate={onUpdateDevice}
            onMoveToRow={onMoveToRow}
            onDuplicate={onDuplicateDevice}
            onDelete={onDeleteDevice}
            onSetCircuitRcd={onSetCircuitRcd}
            onApplyRecommendedSection={onApplyRecommendedSection}
            onClose={onClearSelection}
          />
        ) : (
          <SettingsPanel
            project={project}
            onUpdateSettings={onUpdateSettings}
            focusSection={settingsFocus?.section ?? null}
            focusNonce={settingsFocus?.nonce ?? 0}
          />
        )}
      </div>
    </aside>
  );
}
