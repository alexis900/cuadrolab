import { useI18n } from '../i18n';
import {
  DinRailBreaker,
  FileText,
  FuseBox,
  Info,
  ShieldCheck,
} from './IconMCP';
import { Modal } from './Modal';

interface HelpModalProps {
  open: boolean;
  onClose: () => void;
  onOpenTour: () => void;
}

const STEPS = [
  { icon: FuseBox, titleKey: 'help.step1.title', bodyKey: 'help.step1.body' },
  { icon: DinRailBreaker, titleKey: 'help.step2.title', bodyKey: 'help.step2.body' },
  { icon: ShieldCheck, titleKey: 'help.step3.title', bodyKey: 'help.step3.body' },
  { icon: FileText, titleKey: 'help.step4.title', bodyKey: 'help.step4.body' },
] as const;

const SHORTCUTS = [
  'help.shortcutSelect',
  'help.shortcutMove',
  'help.shortcutDelete',
  'help.shortcutDuplicate',
  'help.shortcutCopyPaste',
  'help.shortcutUndo',
  'help.shortcutSim',
] as const;

const SCOPE = [
  'help.scope17',
  'help.scope18',
  'help.scope19',
  'help.scope22',
  'help.scope23',
  'help.scope24',
  'help.scope25',
  'help.scope30',
] as const;

export function HelpModal({ open, onClose, onOpenTour }: HelpModalProps) {
  const { t } = useI18n();
  return (
    <Modal
      open={open}
      onClose={onClose}
      title={t('help.title')}
      subtitle={t('help.subtitle')}
      size="lg"
    >
      <div className="help-steps">
        {STEPS.map((step) => {
          const Icon = step.icon;
          return (
            <div className="help-step" key={step.titleKey}>
              <span className="help-step-icon" aria-hidden="true">
                <Icon size={20} />
              </span>
              <div>
                <h3>{t(step.titleKey)}</h3>
                <p>{t(step.bodyKey)}</p>
              </div>
            </div>
          );
        })}
      </div>

      <div className="help-columns">
        <section className="help-panel">
          <h3>{t('help.shortcutsTitle')}</h3>
          <ul className="help-shortcuts">
            {SHORTCUTS.map((key) => (
              <li key={key}>{t(key)}</li>
            ))}
          </ul>
        </section>
        <section className="help-panel">
          <h3>{t('help.scopeTitle')}</h3>
          <ul className="help-scope">
            {SCOPE.map((key) => (
              <li key={key}>{t(key)}</li>
            ))}
          </ul>
        </section>
      </div>

      <div className="help-disclaimer">
        <Info size={17} />
        <p>{t('help.scopeDisclaimer')}</p>
      </div>
      <div className="modal-actions">
        <button type="button" className="btn btn-secondary" onClick={onOpenTour}>
          {t('tour.open')}
        </button>
      </div>
    </Modal>
  );
}
