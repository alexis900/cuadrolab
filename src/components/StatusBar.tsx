import type { SaveState } from '../state/useWorkspace';
import { useI18n } from '../i18n';
import { ShieldCheck } from './IconMCP';

export function StatusBar({ saveState }: { saveState: SaveState }) {
  const { t } = useI18n();
  return (
    <footer className="statusbar">
      <span className={`save-state save-${saveState}`}>
        <span className="save-dot" aria-hidden="true" />
        {saveState === 'saving' ? t('statusbar.saving') : t('statusbar.saved')}
      </span>
      <span className="statusbar-sep" aria-hidden="true">
        ·
      </span>
      <span className="statusbar-note">{t('projects.localNote')}</span>
      <span className="statusbar-spacer" />
      <span className="statusbar-standard">
        <ShieldCheck size={14} />
        {t('statusbar.rebt')}
      </span>
    </footer>
  );
}
