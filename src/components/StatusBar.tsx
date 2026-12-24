import type { SaveState } from '../state/useWorkspace';
import { useI18n } from '../i18n';
import { ShieldCheck } from './IconMCP';

export function StatusBar({
  saveState,
  online,
  storageError = false,
}: {
  saveState: SaveState;
  online: boolean;
  storageError?: boolean;
}) {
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
      {storageError ? (
        <span className="statusbar-note statusbar-warning" role="alert">
          {t('statusbar.storageFull')}
        </span>
      ) : (
        <span className="statusbar-note">{t('projects.localNote')}</span>
      )}
      <span className="statusbar-spacer" />
      {!online ? (
        <span className="statusbar-offline" role="status">
          <span className="offline-dot" aria-hidden="true" />
          {t('statusbar.offline')}
        </span>
      ) : null}
      <span className="statusbar-standard">
        <ShieldCheck size={14} />
        {t('statusbar.rebt')}
      </span>
    </footer>
  );
}
