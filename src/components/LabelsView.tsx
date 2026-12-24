import { useMemo, useState } from 'react';
import { getRcds } from '../domain/calc';
import { encodeProjectLink, type DeepLinkTarget } from '../domain/deepLink';
import type { Project } from '../domain/types';
import { useI18n } from '../i18n';
import { mcbName, projectDisplayName } from '../i18n/display';
import { deviceSpecification, sortedDevices } from '../utils/exportBom';
import { createQrDataUrl } from '../utils/qr';
import {
  Info,
  Printer,
  QrCode,
  Tag,
  WarningTriangle,
} from './IconMCP';

interface LabelsViewProps {
  project: Project;
  onGoToDesign: () => void;
}

const TARGETS: readonly DeepLinkTarget[] = ['project', 'report'];

export function LabelsView({ project, onGoToDesign }: LabelsViewProps) {
  const { locale, t, formatNumber, formatDate } = useI18n();
  const [target, setTarget] = useState<DeepLinkTarget>('project');
  const projectName = projectDisplayName(project, locale, t);
  const generated = formatDate(new Date(), { dateStyle: 'long', timeStyle: 'short' });

  const devices = useMemo(() => sortedDevices(project), [project]);
  const rcdLabels = useMemo(
    () => new Map(getRcds(project).map((rcd) => [rcd.id, rcd.label])),
    [project],
  );
  const baseUrl =
    typeof window !== 'undefined'
      ? window.location.href.split('#')[0]!
      : 'https://alexis900.github.io/cuadrolab/';
  const link = useMemo(
    () => encodeProjectLink(project, target, baseUrl),
    [project, target, baseUrl],
  );
  const qr = useMemo(() => createQrDataUrl(link), [link]);
  const targetLabel = t(`labels.target.${target}`);

  return (
    <div className="labels-view">
      <header className="labels-heading">
        <div>
          <p className="board-kicker">{t('labels.kicker')}</p>
          <h1 className="board-title">{t('labels.title')}</h1>
          <p className="board-subtitle">{t('labels.subtitle')}</p>
        </div>

        {devices.length > 0 ? (
          <div className="labels-actions no-print">
            <div className="labels-target" role="group" aria-label={t('labels.qrTargetAria')}>
              <span className="labels-target-label">
                <QrCode size={15} aria-hidden="true" />
                {t('labels.qrTargetAria')}
              </span>
              <div className="segmented-control">
                {TARGETS.map((value) => (
                  <button
                    key={value}
                    type="button"
                    className={target === value ? 'active' : ''}
                    aria-pressed={target === value}
                    onClick={() => setTarget(value)}
                  >
                    {t(`labels.target.${value}`)}
                  </button>
                ))}
              </div>
            </div>
            <button type="button" className="btn btn-primary" onClick={() => window.print()}>
              <Printer size={16} />
              {t('labels.print')}
            </button>
          </div>
        ) : null}
      </header>

      {devices.length === 0 ? (
        <div className="labels-empty">
          <span className="labels-empty-icon" aria-hidden="true">
            <Tag size={28} />
          </span>
          <h2>{t('labels.emptyTitle')}</h2>
          <p>{t('labels.emptyBody')}</p>
          <button type="button" className="btn btn-primary" onClick={onGoToDesign}>
            {t('rebt.sim.goDesign')}
          </button>
        </div>
      ) : (
        <article className="labels-sheet">
          <header className="labels-sheet-head">
            <div className="labels-sheet-brand">
              <span className="labels-sheet-logo" aria-hidden="true">
                <Tag size={20} />
              </span>
              <div>
                <strong>{t('labels.sheetTitle')}</strong>
                <small>{projectName}</small>
              </div>
            </div>
            <div className="labels-sheet-meta">
              <span>{t('labels.count', { count: devices.length })}</span>
              <span>{t('labels.generated', { date: generated })}</span>
            </div>
          </header>

          {!qr.ok ? (
            <p className="labels-qr-warning no-print" role="status">
              <WarningTriangle size={16} aria-hidden="true" />
              {t('labels.qrTooLarge')}
            </p>
          ) : null}

          <div className="labels-grid">
            {devices.map((device) => {
              const title =
                device.type === 'mcb'
                  ? `${device.code} · ${mcbName(device, locale, t)}`
                  : device.label;
              const rcdLabel =
                device.type === 'mcb' && device.rcdId
                  ? (rcdLabels.get(device.rcdId) ?? null)
                  : null;
              const spec = deviceSpecification(device, t, formatNumber);

              return (
                <section
                  key={device.id}
                  className={`label-card label-card-${device.type}`}
                  aria-label={title}
                >
                  <div className="label-main">
                    <div className="label-head">
                      <span className="label-type">{t(`deviceTypes.${device.type}`)}</span>
                      <span className="label-type-full">
                        {t(`deviceTypes.${device.type}.full`)}
                      </span>
                      {rcdLabel ? <span className="label-rcd">{rcdLabel}</span> : null}
                    </div>
                    <h2 className="label-title">{title}</h2>
                    <p className="label-spec">{spec}</p>
                  </div>

                  {qr.ok ? (
                    <figure className="label-qr">
                      <img
                        src={qr.dataUrl}
                        alt={t('labels.qrAlt', { target: targetLabel })}
                        width={72}
                        height={72}
                        data-qr-link={link}
                        data-qr-target={target}
                      />
                      <figcaption>{t(`labels.qrCaption.${target}`)}</figcaption>
                    </figure>
                  ) : null}
                </section>
              );
            })}
          </div>

          <footer className="labels-sheet-foot">
            <Info size={14} aria-hidden="true" />
            <p>{t('labels.note')}</p>
          </footer>
        </article>
      )}
    </div>
  );
}
