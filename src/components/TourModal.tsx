import { useEffect, useState } from 'react';
import { useI18n } from '../i18n';
import { Modal } from './Modal';

interface TourModalProps {
  open: boolean;
  onClose: () => void;
}

const STEPS = [
  { titleKey: 'tour.step1Title', bodyKey: 'tour.step1Body' },
  { titleKey: 'tour.step2Title', bodyKey: 'tour.step2Body' },
  { titleKey: 'tour.step3Title', bodyKey: 'tour.step3Body' },
  { titleKey: 'tour.step4Title', bodyKey: 'tour.step4Body' },
] as const;

export function TourModal({ open, onClose }: TourModalProps) {
  const { t } = useI18n();
  const [step, setStep] = useState(0);

  useEffect(() => {
    if (open) setStep(0);
  }, [open]);

  const current = STEPS[step]!;
  const last = step === STEPS.length - 1;

  return (
    <Modal open={open} onClose={onClose} title={t('tour.title')} subtitle={t('tour.subtitle')} size="md">
      <div className="tour-body">
        <p className="tour-progress">
          {t('tour.progress', { current: step + 1, total: STEPS.length })}
        </p>
        <div className="tour-dots" aria-hidden="true">
          {STEPS.map((_, index) => (
            <span key={index} className={`tour-dot${index === step ? ' active' : ''}`} />
          ))}
        </div>
        <section className="tour-step" aria-live="polite">
          <h3>{t(current.titleKey)}</h3>
          <p>{t(current.bodyKey)}</p>
        </section>
        <div className="modal-actions tour-actions">
          <button type="button" className="btn btn-secondary" onClick={onClose}>
            {t('tour.skip')}
          </button>
          <span className="tour-action-spacer" />
          <button
            type="button"
            className="btn btn-secondary"
            disabled={step === 0}
            onClick={() => setStep((value) => Math.max(0, value - 1))}
          >
            {t('tour.prev')}
          </button>
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => {
              if (last) onClose();
              else setStep((value) => value + 1);
            }}
          >
            {last ? t('tour.finish') : t('tour.next')}
          </button>
        </div>
      </div>
    </Modal>
  );
}
