import { TEMPLATES, type TemplateId } from '../domain/templates';
import { useI18n } from '../i18n';
import { Modal } from './Modal';

interface TemplatesModalProps {
  open: boolean;
  onClose: () => void;
  onSelectTemplate: (templateId: TemplateId) => void;
}

interface PreviewBlock {
  span: number;
  tone: 'iga' | 'rcd' | 'mcb' | 'spd';
}

const PREVIEWS: Record<TemplateId, PreviewBlock[][]> = {
  elevated: [
    [
      { span: 2, tone: 'iga' },
      { span: 2, tone: 'rcd' },
      { span: 2, tone: 'rcd' },
      { span: 2, tone: 'spd' },
    ],
    Array.from({ length: 5 }, () => ({ span: 2, tone: 'mcb' as const })),
    Array.from({ length: 4 }, () => ({ span: 2, tone: 'mcb' as const })),
  ],
  'elevated-solar': [
    [
      { span: 2, tone: 'iga' },
      { span: 2, tone: 'rcd' },
      { span: 2, tone: 'rcd' },
      { span: 2, tone: 'spd' },
    ],
    Array.from({ length: 5 }, () => ({ span: 2, tone: 'mcb' as const })),
    Array.from({ length: 4 }, () => ({ span: 2, tone: 'mcb' as const })),
  ],
  basic: [
    [
      { span: 2, tone: 'iga' },
      { span: 2, tone: 'rcd' },
      { span: 2, tone: 'spd' },
    ],
    Array.from({ length: 5 }, () => ({ span: 2, tone: 'mcb' as const })),
  ],
  commercial: [
    [
      { span: 2, tone: 'iga' },
      { span: 2, tone: 'rcd' },
      { span: 2, tone: 'rcd' },
      { span: 2, tone: 'spd' },
    ],
    Array.from({ length: 5 }, () => ({ span: 2, tone: 'mcb' as const })),
    Array.from({ length: 3 }, () => ({ span: 2, tone: 'mcb' as const })),
  ],
  blank: [[], [], []],
};

export function TemplatesModal({ open, onClose, onSelectTemplate }: TemplatesModalProps) {
  const { t } = useI18n();

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={t('templates.title')}
      subtitle={t('templates.subtitle')}
      size="lg"
    >
      <div className="template-grid">
        {TEMPLATES.map((template) => {
          const isBlank = template.circuitCount === 0;
          return (
            <button
              key={template.id}
              type="button"
              className={`template-card${template.featured ? ' is-featured' : ''}`}
              onClick={() => onSelectTemplate(template.id)}
            >
              <span className="template-preview" aria-hidden="true">
                {PREVIEWS[template.id].map((row, rowIndex) => (
                  <span
                    key={rowIndex}
                    className={`mini-rail${isBlank ? ' is-blank' : ''}`}
                  >
                    {row.map((block, blockIndex) => (
                      <span
                        key={blockIndex}
                        className={`mini-block mini-${block.tone}`}
                        style={{ gridColumn: `span ${block.span}` }}
                      />
                    ))}
                  </span>
                ))}
              </span>
              <span className="template-copy">
                <span className="template-topline">
                  <span className="template-name">{t(template.nameKey)}</span>
                  {template.featured ? (
                    <span className="template-badge">{t('templates.featured')}</span>
                  ) : null}
                </span>
                <span className="template-description">{t(template.descriptionKey)}</span>
                <span className="template-meta">
                  <span className="template-chip">
                    {isBlank
                      ? t('templates.blankCircuits')
                      : t('templates.circuits', { count: template.circuitCount })}
                  </span>
                  <span className="template-chip">
                    {t('templates.modules', { count: template.enclosureModules })}
                  </span>
                </span>
                <span className="template-use">
                  {t('templates.use')}
                  <span aria-hidden="true">→</span>
                </span>
              </span>
            </button>
          );
        })}
      </div>
    </Modal>
  );
}
