import { useI18n } from '../i18n';
import {
  Activity,
  Copy,
  Download,
  FileText,
  Gauge,
  Grid,
  Hierarchy,
  Layers,
  LayoutDashboard,
  Paste,
  Printer,
  Redo2,
  Sun,
  Tag,
  Undo2,
} from './IconMCP';

export type ViewId =
  | 'design'
  | 'schematic'
  | 'loads'
  | 'solar'
  | 'simulation'
  | 'report'
  | 'labels'
  | 'versions';

interface ToolbarProps {
  activeView: ViewId;
  onChangeView: (view: ViewId) => void;
  onOpenTemplates: () => void;
  onExport: () => void;
  onPrint: () => void;
  canUndo: boolean;
  canRedo: boolean;
  onUndo: () => void;
  onRedo: () => void;
  canCopy: boolean;
  canPaste: boolean;
  onCopy: () => void;
  onPaste: () => void;
}

const VIEWS: Array<{ id: ViewId; icon: typeof LayoutDashboard }> = [
  { id: 'design', icon: LayoutDashboard },
  { id: 'schematic', icon: Hierarchy },
  { id: 'loads', icon: Gauge },
  { id: 'solar', icon: Sun },
  { id: 'simulation', icon: Activity },
  { id: 'report', icon: FileText },
  { id: 'labels', icon: Tag },
  { id: 'versions', icon: Layers },
];

export function Toolbar({
  activeView,
  onChangeView,
  onOpenTemplates,
  onExport,
  onPrint,
  canUndo,
  canRedo,
  onUndo,
  onRedo,
  canCopy,
  canPaste,
  onCopy,
  onPaste,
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
        <div className="toolbar-group" role="group" aria-label={t('toolbar.editHistoryAria')}>
          <button
            type="button"
            className="tool-icon-btn"
            onClick={onUndo}
            disabled={!canUndo}
            aria-label={t('toolbar.undo')}
            title={t('toolbar.undo')}
          >
            <Undo2 size={17} />
          </button>
          <button
            type="button"
            className="tool-icon-btn"
            onClick={onRedo}
            disabled={!canRedo}
            aria-label={t('toolbar.redo')}
            title={t('toolbar.redo')}
          >
            <Redo2 size={17} />
          </button>
        </div>

        <span className="toolbar-divider" aria-hidden="true" />

        <div className="toolbar-group" role="group" aria-label={t('toolbar.clipboardAria')}>
          <button
            type="button"
            className="tool-icon-btn"
            onClick={onCopy}
            disabled={!canCopy}
            aria-label={t('toolbar.copy')}
            title={t('toolbar.copy')}
          >
            <Copy size={16} />
          </button>
          <button
            type="button"
            className="tool-icon-btn"
            onClick={onPaste}
            disabled={!canPaste}
            aria-label={t('toolbar.paste')}
            title={t('toolbar.paste')}
          >
            <Paste size={16} />
          </button>
        </div>

        <span className="toolbar-divider" aria-hidden="true" />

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
