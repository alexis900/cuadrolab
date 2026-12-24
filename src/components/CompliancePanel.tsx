import type {
  Analysis,
  CheckCategory,
  CheckResult,
  Project,
  SettingsSection,
} from '../domain/types';
import { useI18n } from '../i18n';
import { deviceTitle } from '../i18n/display';
import {
  CircleCheck,
  Info,
  ShieldCheck,
  WarningTriangle,
  XCircle,
} from './IconMCP';

interface CompliancePanelProps {
  project: Project;
  analysis: Analysis;
  onOpenDevice: (deviceId: string) => void;
  onOpenSettings: (section: SettingsSection) => void;
}

const CATEGORY_ORDER: CheckCategory[] = [
  'panel',
  'circuits',
  'enclosure',
  'earthing',
  'practice',
];
const STATUS_WEIGHT: Record<CheckResult['status'], number> = { fail: 0, warn: 1, pass: 2 };

function SortIcon({ status }: { status: CheckResult['status'] }) {
  if (status === 'pass') return <CircleCheck size={18} />;
  if (status === 'warn') return <WarningTriangle size={18} />;
  return <XCircle size={18} />;
}

function CheckRow({
  check,
  project,
  onOpenDevice,
  onOpenSettings,
}: {
  check: CheckResult;
  project: Project;
  onOpenDevice: (deviceId: string) => void;
  onOpenSettings: (section: SettingsSection) => void;
}) {
  const { locale, t } = useI18n();
  const title = t(`checks.${check.id}.title`);
  const messageKey = `checks.${check.id}.${check.status}${check.variant ?? ''}`;
  const message = t(messageKey, check.params);
  const target = check.deviceIds.length
    ? project.devices.find((device) => device.id === check.deviceIds[0])
    : undefined;

  return (
    <li className={`check-row check-${check.status}`}>
      <span className="check-icon" aria-hidden="true">
        <SortIcon status={check.status} />
      </span>
      <div className="check-content">
        <div className="check-head">
          <span className="check-title">{title}</span>
          <span
            className="check-ref"
            aria-label={t('rebt.standardRefAria', { standard: check.standard })}
          >
            {check.standard}
          </span>
        </div>
        <p className="check-message">{message}</p>
        {check.status !== 'pass' && (target || check.setting) ? (
          <div className="rebt-actions">
            {target ? (
              <button
                type="button"
                className="rebt-open"
                onClick={() => onOpenDevice(target.id)}
              >
                {t('rebt.openDevice', { name: deviceTitle(target, locale, t) })}
                <span aria-hidden="true">→</span>
              </button>
            ) : null}
            {check.setting ? (
              <button
                type="button"
                className="rebt-open"
                onClick={() => onOpenSettings(check.setting!)}
              >
                {t('rebt.openSettings')}
                <span aria-hidden="true">→</span>
              </button>
            ) : null}
          </div>
        ) : null}
      </div>
    </li>
  );
}

export function CompliancePanel({
  project,
  analysis,
  onOpenDevice,
  onOpenSettings,
}: CompliancePanelProps) {
  const { t, formatNumber } = useI18n();
  const { checks, counts, status, score } = analysis;

  const incidents = checks
    .filter((check) => check.status !== 'pass')
    .sort(
      (a, b) =>
        STATUS_WEIGHT[a.status] - STATUS_WEIGHT[b.status] ||
        CATEGORY_ORDER.indexOf(a.category) - CATEGORY_ORDER.indexOf(b.category),
    );
  const passed = checks.filter((check) => check.status === 'pass');

  const summaryIcon =
    status === 'pass' ? (
      <CircleCheck size={20} />
    ) : status === 'warn' ? (
      <WarningTriangle size={20} />
    ) : (
      <XCircle size={20} />
    );

  const ringRadius = 26;
  const circumference = 2 * Math.PI * ringRadius;

  return (
    <div className="inspector-body compliance-body">
      <div className={`rebt-summary rebt-summary-${status}`}>
        <div className="rebt-ring" aria-hidden="true">
          <svg viewBox="0 0 64 64" width="64" height="64">
            <circle className="rebt-ring-track" cx="32" cy="32" r={ringRadius} fill="none" strokeWidth="6" />
            <circle
              className="rebt-ring-value"
              cx="32"
              cy="32"
              r={ringRadius}
              fill="none"
              strokeWidth="6"
              strokeLinecap="round"
              strokeDasharray={`${(score / 100) * circumference} ${circumference}`}
              transform="rotate(-90 32 32)"
            />
          </svg>
          <span className="rebt-ring-text">{formatNumber(score)}%</span>
        </div>
        <div className="rebt-summary-copy">
          <span className="rebt-summary-status">
            {summaryIcon}
            {t(`rebt.summary.${status}`)}
          </span>
          <p className="rebt-score">{t('rebt.score', { passed: counts.pass, total: counts.total })}</p>
          <p className="rebt-issues">
            {t('rebt.issuesCount', { count: counts.fail + counts.warn })}
          </p>
        </div>
      </div>

      {incidents.length === 0 ? (
        <div className="rebt-empty">
          <ShieldCheck size={20} />
          <p>{t('rebt.noIssues')}</p>
        </div>
      ) : (
        <section className="rebt-section">
          <div className="section-heading-row">
            <h3 className="form-section-title">{t('rebt.issuesTitle')}</h3>
            <span className="count-badge count-badge-danger">{incidents.length}</span>
          </div>
          <ul className="check-list">
            {incidents.map((check, index) => (
              <CheckRow
                key={`${check.id}-${check.status}-${index}`}
                check={check}
                project={project}
                onOpenDevice={onOpenDevice}
                onOpenSettings={onOpenSettings}
              />
            ))}
          </ul>
        </section>
      )}

      <details className="passed-details" open={incidents.length === 0}>
        <summary>
          <span className="passed-summary-left">
            <CircleCheck size={17} />
            {t('rebt.passedTitle', { count: passed.length })}
          </span>
          <span className="passed-chevron" aria-hidden="true">
            ▾
          </span>
        </summary>
        <div className="passed-content">
          {CATEGORY_ORDER.map((category) => {
            const items = passed.filter((check) => check.category === category);
            if (items.length === 0) return null;
            return (
              <div key={category} className="passed-group">
                <h4>{t(`rebt.category.${category}`)}</h4>
                <ul className="check-list">
                  {items.map((check, index) => (
                    <CheckRow
                      key={`${check.id}-${index}`}
                      check={check}
                      project={project}
                      onOpenDevice={onOpenDevice}
                      onOpenSettings={onOpenSettings}
                    />
                  ))}
                </ul>
              </div>
            );
          })}
        </div>
      </details>

      <div className="inline-note rebt-note">
        <Info size={16} />
        <div>
          <p>{t('rebt.disclaimer')}</p>
          <p className="rebt-scope">{t('rebt.scope')}</p>
        </div>
      </div>
    </div>
  );
}
