import type { ComponentType } from 'react';
import type { DeviceType } from '../domain/types';
import { useI18n } from '../i18n';
import {
  DinRailBreaker,
  FuseBox,
  Info,
  Plus,
  RelayModule,
  ShieldCheck,
  SurgeArrester,
  type IconProps,
} from './IconMCP';

export const DEVICE_DRAG_MIME = 'application/x-cuadrolab-device';

interface LibraryItem {
  type: DeviceType;
  icon: ComponentType<IconProps>;
  group: 'protection' | 'control';
  modules: string;
  accent: string;
}

const ITEMS: LibraryItem[] = [
  { type: 'iga', icon: FuseBox, group: 'protection', modules: '2–4 M', accent: 'orange' },
  { type: 'rcd', icon: ShieldCheck, group: 'protection', modules: '2–4 M', accent: 'blue' },
  { type: 'mcb', icon: DinRailBreaker, group: 'protection', modules: '2–4 M', accent: 'slate' },
  { type: 'spd', icon: SurgeArrester, group: 'protection', modules: '2–4 M', accent: 'yellow' },
  { type: 'contactor', icon: RelayModule, group: 'control', modules: '2–4 M', accent: 'violet' },
];

interface LibraryProps {
  onAdd: (type: DeviceType) => void;
  onOpenCompliance: () => void;
}

export function Library({ onAdd, onOpenCompliance }: LibraryProps) {
  const { t } = useI18n();

  const renderItem = (item: LibraryItem) => {
    const Icon = item.icon;
    const title = t(`deviceTypes.${item.type}.full`);
    const description = t(`library.${item.type}.description`);
    return (
      <button
        key={item.type}
        type="button"
        className={`library-item accent-${item.accent}`}
        draggable
        onClick={() => onAdd(item.type)}
        aria-label={t('library.addAria', { name: title })}
        onDragStart={(event) => {
          event.dataTransfer.setData(DEVICE_DRAG_MIME, item.type);
          event.dataTransfer.setData('text/plain', item.type);
          event.dataTransfer.effectAllowed = 'copy';
        }}
      >
        <span className="library-icon" aria-hidden="true">
          <Icon size={22} />
        </span>
        <span className="library-copy">
          <span className="library-name">{title}</span>
          <span className="library-description">{description}</span>
          <span className="library-meta">
            <span className="library-code">{t(`deviceTypes.${item.type}`)}</span>
            <span className="library-modules">{item.modules}</span>
          </span>
        </span>
        <span className="library-add" aria-hidden="true">
          <Plus size={15} />
        </span>
      </button>
    );
  };

  return (
    <aside className="library-panel" aria-label={t('a11y.library')}>
      <div className="panel-heading">
        <p className="panel-kicker">{t('library.title')}</p>
        <p className="panel-subtitle">{t('library.subtitle')}</p>
      </div>

      <div className="library-scroll">
        <p className="library-group">{t('library.group.protection')}</p>
        <div className="library-list">
          {ITEMS.filter((item) => item.group === 'protection').map(renderItem)}
        </div>

        <p className="library-group">{t('library.group.control')}</p>
        <div className="library-list">{ITEMS.filter((item) => item.group === 'control').map(renderItem)}</div>

        <div className="tip-card">
          <div className="tip-card-head">
            <span className="tip-icon" aria-hidden="true">
              <Info size={16} />
            </span>
            <span className="tip-label">{t('library.tipLabel')}</span>
          </div>
          <p className="tip-text">{t('library.tip')}</p>
          <button type="button" className="link-btn" onClick={onOpenCompliance}>
            {t('library.tipAction')}
            <span aria-hidden="true">→</span>
          </button>
        </div>
      </div>
    </aside>
  );
}
