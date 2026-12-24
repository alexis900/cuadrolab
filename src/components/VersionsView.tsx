import { useMemo, useState } from 'react';
import { compareProjects, type ProjectComparison } from '../domain/compare';
import type { CheckStatus, Project } from '../domain/types';
import { useI18n } from '../i18n';
import { projectDisplayName } from '../i18n/display';
import { CircleCheck, Layers, Refresh, Trash, WarningTriangle, XCircle } from './IconMCP';
import type { ToastTone } from './Toasts';

interface VersionsViewProps {
  project: Project;
  projects: Project[];
  onCreateSnapshot: (name: string) => void;
  onDeleteSnapshot: (snapshotId: string) => void;
  onRestoreSnapshot: (snapshotId: string) => void;
  onNotify: (key: string, tone?: ToastTone) => void;
}

function statusIcon(status: CheckStatus) {
  if (status === 'pass') return <CircleCheck size={14} />;
  if (status === 'warn') return <WarningTriangle size={14} />;
  return <XCircle size={14} />;
}

export function VersionsView({
  project,
  projects,
  onCreateSnapshot,
  onDeleteSnapshot,
  onRestoreSnapshot,
  onNotify,
}: VersionsViewProps) {
  const { locale, t, formatNumber, formatDate } = useI18n();
  const [name, setName] = useState('');
  const [compareA, setCompareA] = useState('current');
  const [compareB, setCompareB] = useState('current');

  const resolveOption = (value: string): Project | null => {
    if (value === 'current') return project;
    if (value.startsWith('snapshot:')) {
      const snapshot = project.snapshots.find((item) => item.id === value.slice(9));
      return snapshot ? { ...snapshot.project, snapshots: [] } : null;
    }
    if (value.startsWith('project:')) {
      return projects.find((item) => item.id === value.slice(8)) ?? null;
    }
    return null;
  };

  const projectA = resolveOption(compareA) ?? project;
  const projectB = resolveOption(compareB) ?? project;
  const comparison: ProjectComparison = useMemo(
    () => compareProjects(projectA, projectB),
    [projectA, projectB],
  );

  const stateOptions = (
    <>
      <option value="current">{t('versions.current')}</option>
      {project.snapshots.length > 0 ? (
        <optgroup label={t('versions.snapshotsTitle')}>
          {project.snapshots.map((snapshot) => (
            <option key={snapshot.id} value={`snapshot:${snapshot.id}`}>
              {t('versions.snapshotOption', {
                name: snapshot.name,
                date: formatDate(snapshot.createdAt, { dateStyle: 'medium' }),
              })}
            </option>
          ))}
        </optgroup>
      ) : null}
      {projects.some((item) => item.id !== project.id) ? (
        <optgroup label={t('versions.projectsTitle')}>
          {projects
            .filter((item) => item.id !== project.id)
            .map((item) => (
              <option key={item.id} value={`project:${item.id}`}>
                {projectDisplayName(item, locale, t)}
              </option>
            ))}
        </optgroup>
      ) : null}
    </>
  );

  const formatSolarValue = (
    key: (typeof comparison.solar.changed)[number]['key'],
    value: number | boolean | null,
  ): string => {
    if (value === null) return t('versions.solar.none');
    if (typeof value === 'boolean') {
      return value ? t('versions.solar.yes') : t('versions.solar.no');
    }
    switch (key) {
      case 'installedKwp':
        return `${formatNumber(value, { maximumFractionDigits: 2 })} kWp`;
      case 'annualProductionKwh':
      case 'selfConsumedKwh':
        return `${formatNumber(value, { maximumFractionDigits: 0 })} kWh`;
      case 'annualSavingsEur':
        return `${formatNumber(value, { style: 'currency', currency: 'EUR', maximumFractionDigits: 0 })}`;
      case 'paybackYears':
        return `${formatNumber(value, { maximumFractionDigits: 1 })}`;
      default:
        return String(value);
    }
  };

  const saveSnapshot = () => {
    const trimmed = name.trim();
    if (!trimmed) return;
    onCreateSnapshot(trimmed);
    setName('');
    onNotify('versions.created', 'success');
  };

  return (
    <div className="versions-view">
      <header className="solar-heading">
        <div>
          <p className="board-kicker">{t('versions.kicker')}</p>
          <h1 className="board-title">{t('versions.title')}</h1>
          <p className="board-subtitle">{t('versions.subtitle')}</p>
        </div>
      </header>

      <div className="versions-layout">
        <section className="solar-card versions-snapshots">
          <div className="solar-card-head">
            <h2>{t('versions.snapshotsTitle')}</h2>
            <span className="count-badge">{project.snapshots.length}</span>
          </div>
          <div className="versions-save-row">
            <label className="field">
              <span className="field-label">{t('versions.snapshotName')}</span>
              <input
                className="input"
                type="text"
                maxLength={60}
                value={name}
                placeholder={t('versions.snapshotNamePlaceholder')}
                onChange={(event) => setName(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter') {
                    event.preventDefault();
                    saveSnapshot();
                  }
                }}
              />
            </label>
            <button
              type="button"
              className="btn btn-primary"
              disabled={name.trim().length === 0}
              onClick={saveSnapshot}
            >
              <Layers size={15} />
              {t('versions.save')}
            </button>
          </div>
          {project.snapshots.length === 0 ? (
            <p className="report-empty">{t('versions.empty')}</p>
          ) : (
            <ul className="versions-list">
              {[...project.snapshots].reverse().map((snapshot) => (
                <li key={snapshot.id} className="versions-item">
                  <div>
                    <strong>{snapshot.name}</strong>
                    <span>
                      {t('versions.updated', {
                        date: formatDate(snapshot.createdAt, {
                          dateStyle: 'medium',
                          timeStyle: 'short',
                        }),
                      })}
                    </span>
                  </div>
                  <div className="versions-item-actions">
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      onClick={() => {
                        onRestoreSnapshot(snapshot.id);
                        onNotify('versions.restored', 'success');
                      }}
                    >
                      <Refresh size={14} />
                      {t('versions.restore')}
                    </button>
                    <button
                      type="button"
                      className="icon-btn"
                      aria-label={`${t('versions.delete')} ${snapshot.name}`}
                      title={t('versions.delete')}
                      onClick={() => {
                        onDeleteSnapshot(snapshot.id);
                        onNotify('versions.deleted', 'info');
                      }}
                    >
                      <Trash size={15} />
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>

        <div className="versions-main">
          <section className="solar-card">
            <div className="solar-card-head">
              <h2>{t('versions.compareTitle')}</h2>
            </div>
            <div className="field-grid versions-selectors">
              <label className="field">
                <span className="field-label">{t('versions.compareA')}</span>
                <select
                  className="input"
                  value={compareA}
                  onChange={(event) => setCompareA(event.target.value)}
                >
                  {stateOptions}
                </select>
              </label>
              <label className="field">
                <span className="field-label">{t('versions.compareB')}</span>
                <select
                  className="input"
                  value={compareB}
                  onChange={(event) => setCompareB(event.target.value)}
                >
                  {stateOptions}
                </select>
              </label>
            </div>
            <p className="section-hint">{t('versions.projectsHint')}</p>

            <div className="report-table-wrap">
              <table className="report-table versions-metrics">
                <thead>
                  <tr>
                    <th>{t('versions.metrics')}</th>
                    <th>{t('versions.compareA')}</th>
                    <th>{t('versions.compareB')}</th>
                  </tr>
                </thead>
                <tbody>
                  <tr>
                    <td>{t('versions.metric.status')}</td>
                    <td>
                      <span className={`report-pill ${comparison.a.rebtStatus}`}>
                        {statusIcon(comparison.a.rebtStatus)}
                        {t(`report.compliance.${comparison.a.rebtStatus}`)}
                      </span>
                    </td>
                    <td>
                      <span className={`report-pill ${comparison.b.rebtStatus}`}>
                        {statusIcon(comparison.b.rebtStatus)}
                        {t(`report.compliance.${comparison.b.rebtStatus}`)}
                      </span>
                    </td>
                  </tr>
                  <tr>
                    <td>{t('versions.metric.circuits')}</td>
                    <td>{formatNumber(comparison.a.circuits)}</td>
                    <td>{formatNumber(comparison.b.circuits)}</td>
                  </tr>
                  <tr>
                    <td>{t('versions.metric.power')}</td>
                    <td>{formatNumber(comparison.a.totalPower)} W</td>
                    <td>{formatNumber(comparison.b.totalPower)} W</td>
                  </tr>
                  <tr>
                    <td>{t('versions.metric.checks')}</td>
                    <td>
                      {comparison.a.checksPassed} / {comparison.a.checksTotal}
                    </td>
                    <td>
                      {comparison.b.checksPassed} / {comparison.b.checksTotal}
                    </td>
                  </tr>
                  <tr>
                    <td>{t('versions.metric.score')}</td>
                    <td>{formatNumber(comparison.a.score)} %</td>
                    <td>{formatNumber(comparison.b.score)} %</td>
                  </tr>
                  <tr>
                    <td>{t('versions.metric.modules')}</td>
                    <td>{formatNumber(comparison.a.usedModules)}</td>
                    <td>{formatNumber(comparison.b.usedModules)}</td>
                  </tr>
                  <tr>
                    <td>{t('versions.metric.solar')}</td>
                    <td>
                      {comparison.a.solarEnabled
                        ? `${formatNumber(comparison.a.solarKwp, { maximumFractionDigits: 2 })} kWp · ${formatNumber(comparison.a.solarProductionKwh, { maximumFractionDigits: 0 })} kWh`
                        : t('versions.solar.no')}
                    </td>
                    <td>
                      {comparison.b.solarEnabled
                        ? `${formatNumber(comparison.b.solarKwp, { maximumFractionDigits: 2 })} kWp · ${formatNumber(comparison.b.solarProductionKwh, { maximumFractionDigits: 0 })} kWh`
                        : t('versions.solar.no')}
                    </td>
                  </tr>
                  <tr>
                    <td>{t('versions.metric.budget')}</td>
                    <td>
                      {formatNumber(comparison.a.budgetTotalEur, {
                        style: 'currency',
                        currency: 'EUR',
                        maximumFractionDigits: 2,
                      })}
                    </td>
                    <td>
                      {formatNumber(comparison.b.budgetTotalEur, {
                        style: 'currency',
                        currency: 'EUR',
                        maximumFractionDigits: 2,
                      })}
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>

            <section className="versions-diff">
              <h3 className="form-section-title">{t('versions.checksDiff')}</h3>
              {comparison.checks.changed.length === 0 &&
              comparison.checks.added.length === 0 &&
              comparison.checks.removed.length === 0 ? (
                <p className="report-empty">{t('versions.checksNoChanges')}</p>
              ) : (
                <ul className="versions-diff-list">
                  {comparison.checks.changed.map((change) => (
                    <li key={change.id} className="versions-diff-row">
                      <span className={`report-pill ${change.b}`}>
                        {t(`report.compliance.${change.b}`)}
                      </span>
                      <span>
                        {t('versions.checkChanged', {
                          check: t(`checks.${change.id}.title`),
                          from: t(`report.compliance.${change.a}`),
                          to: t(`report.compliance.${change.b}`),
                        })}
                      </span>
                    </li>
                  ))}
                  {comparison.checks.added.map((id) => (
                    <li key={`added-${id}`} className="versions-diff-row">
                      <span className="report-pill pass">+</span>
                      <span>{t('versions.checkAdded', { check: t(`checks.${id}.title`) })}</span>
                    </li>
                  ))}
                  {comparison.checks.removed.map((id) => (
                    <li key={`removed-${id}`} className="versions-diff-row">
                      <span className="report-pill fail">−</span>
                      <span>{t('versions.checkRemoved', { check: t(`checks.${id}.title`) })}</span>
                    </li>
                  ))}
                </ul>
              )}
            </section>

            <section className="versions-diff">
              <h3 className="form-section-title">{t('versions.budgetDiff')}</h3>
              <p className="report-counts">
                {t('versions.budgetDelta', {
                  delta: formatNumber(comparison.budget.deltaEur, {
                    style: 'currency',
                    currency: 'EUR',
                    maximumFractionDigits: 2,
                  }),
                })}
              </p>
              {comparison.budget.changedLines.length === 0 ? (
                <p className="report-empty">{t('versions.budgetNoChanges')}</p>
              ) : (
                <ul className="versions-diff-list">
                  {comparison.budget.changedLines.map((line, index) => (
                    <li key={`${line.conceptKey}-${index}`} className="versions-diff-row">
                      <span>
                        {t('versions.budgetLine', {
                          concept: t(line.conceptKey, line.params),
                          qtyA: formatNumber(line.quantityA),
                          qtyB: formatNumber(line.quantityB),
                          totalA: formatNumber(line.totalA, { maximumFractionDigits: 2 }),
                          totalB: formatNumber(line.totalB, { maximumFractionDigits: 2 }),
                        })}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </section>

            <section className="versions-diff">
              <h3 className="form-section-title">{t('versions.solarDiff')}</h3>
              {comparison.solar.changed.length === 0 ? (
                <p className="report-empty">{t('versions.solarNoChanges')}</p>
              ) : (
                <ul className="versions-diff-list">
                  {comparison.solar.changed.map((change) => (
                    <li key={change.key} className="versions-diff-row">
                      <span>
                        {t('versions.solarValue', {
                          key: t(`versions.solar.${change.key}`),
                          from: formatSolarValue(change.key, change.a),
                          to: formatSolarValue(change.key, change.b),
                        })}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </section>
        </div>
      </div>
    </div>
  );
}
