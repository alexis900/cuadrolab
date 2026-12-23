import { useI18n } from '../i18n';
import {
  Activity,
  Download,
  FileText,
  Gauge,
  Grid,
  Hierarchy,
  LayoutDashboard,
  Printer,
} from './IconMCP';

export type ViewId = 'design' | 'schematic' | 'loads' | 'simulation' | 'report';

interface ToolbarProps {
  activeView: ViewId;
  onChangeView: (view: ViewId) => void;
  onOpenTemplates: () => void;
  onExport: () => void;
  onPrint: () => void;
}

const VIEWS: Array<{ id: ViewId; icon: typeof LayoutDashboard }> = [
  { id: 'design', icon: LayoutDashboard },
  { id: 'schematic', icon: Hierarchy },
  { id: 'loads', icon: Gauge },
  { id: 'simulation', icon: Activity },
  { id: 'report', icon: FileText },
];

export function Toolbar({
  activeView,
  onChangeView,
  onOpenTemplates,
  onExport,
  onPrint,
}: ToolbarProps) {
  const { t } = useI18n();

  return (
    <div className="toolbar">
      <div className="view-tabs" role="tablist" aria-label={t('views.aria')}>
        {VIEWS.map(({ id, icon: Icon }) => (
          <button
            key={id}
            id={`view-tab-${id}`}
            type="button"
            role="tab"
            aria-selected={activeView === id}
            aria-controls={`view-panel-${id}`}
            className={`view-tab${activeView === id ? ' active' : ''}`}
            onClick={() => onChangeView(id)}
          >
            <Icon size={17} />
            <span>{t(`views.${id}`)}</span>
          </button>
        ))}
      </div>

      <div className="toolbar-actions">
        <button type="button" className="btn btn-ghost" onClick={onOpenTemplates}>
          <Grid size={16} />
          <span className="btn-label">{t('toolbar.templates')}</span>
        </button>
        <button type="button" className="btn btn-ghost" onClick={onExport}>
          <Download size={16} />
          <span className="btn-label">{t('toolbar.export')}</span>
        </button>
        {activeView === 'report' ? (
          <button type="button" className="btn btn-primary" onClick={onPrint}>
            <Printer size={16} />
            <span>{t('toolbar.print')}</span>
          </button>
        ) : null}
      </div>
    </div>
  );
}
