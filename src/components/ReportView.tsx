import type { ReactNode } from 'react';
import { buildBudget } from '../domain/budget';
import { deviceModules, getMcbs } from '../domain/calc';
import { analyzeShortCircuit, estimateEarthResistance } from '../domain/powerSystem';
import { rowsForEnclosure } from '../domain/rebt';
import { analyzeSolar } from '../domain/solar';
import type {
  Analysis,
  CheckCategory,
  Device,
  IgaDevice,
  Project,
  RcdDevice,
  SpdDevice,
} from '../domain/types';
import { useI18n } from '../i18n';
import { mcbName, projectDisplayName } from '../i18n/display';
import {
  buildBomTable,
  downloadBomCsv,
  downloadBomXlsx,
} from '../utils/exportBom';
import {
  buildBudgetTable,
  downloadBudgetCsv,
  downloadBudgetXlsx,
} from '../utils/exportBudget';
import {
  CircleCheck,
  Download,
  FuseBox,
  WarningTriangle,
  XCircle,
} from './IconMCP';

interface ReportViewProps {
  project: Project;
  analysis: Analysis;
}

const CATEGORY_ORDER: CheckCategory[] = [
  'panel',
  'circuits',
  'enclosure',
  'earthing',
  'practice',
];

const SECTION_KEYS = [
  'report.section.installation',
  'report.section.loads',
  'report.section.solar',
  'report.section.compliance',
  'report.section.materials',
  'report.section.budget',
  'report.section.notes',
] as const;

function byPosition<T extends Device>(devices: T[]): T[] {
  return [...devices].sort((a, b) => a.rail - b.rail || a.slot - b.slot);
}

export function ReportView({ project, analysis }: ReportViewProps) {
  const { locale, t, formatNumber, formatDate } = useI18n();
  const projectName = projectDisplayName(project, locale, t);
  const generated = formatDate(new Date(), { dateStyle: 'long', timeStyle: 'short' });
  const rows = rowsForEnclosure(project.enclosureModules);

  const iga =
    project.devices.find((device): device is IgaDevice => device.type === 'iga') ?? null;
  const rcds = byPosition(
    project.devices.filter((device): device is RcdDevice => device.type === 'rcd'),
  );
  const spd =
    project.devices.find((device): device is SpdDevice => device.type === 'spd') ?? null;
  const mcbs = getMcbs(project);
  const circuits = analysis.circuits;
  const summary = analysis.summary;
  const devices = byPosition(project.devices);
  const isDwelling = project.installation === 'dwelling';

  const rcdLabelFor = (rcdId: string | null): string => {
    if (!rcdId) return t('report.noRcd');
    return rcds.find((rcd) => rcd.id === rcdId)?.label ?? t('report.noRcd');
  };

  const bomText = devices.map((device) => {
    switch (device.type) {
      case 'iga':
        return t('report.bom.iga', {
          label: device.label,
          rating: formatNumber(device.rating),
          poles: device.poles,
          breaking: formatNumber(device.breakingCapacity),
        });
      case 'rcd':
        return t('report.bom.rcd', {
          label: device.label,
          rating: formatNumber(device.rating),
          sensitivity: device.sensitivity,
          type: device.rcdType,
          poles: device.poles,
        });
      case 'mcb':
        return t('report.bom.mcb', {
          code: device.code,
          name: mcbName(device, locale, t),
          rating: formatNumber(device.rating),
          curve: device.curve,
          poles: device.phaseSystem === 'tri' ? '4P' : '2P',
          section: formatNumber(device.section),
        });
      case 'spd':
        return t('report.bom.spd', {
          label: device.label,
          uc: formatNumber(device.uc),
          in: formatNumber(device.in),
          imax: formatNumber(device.imax),
          up: formatNumber(device.up),
          poles: device.poles,
        });
      case 'contactor':
        return t('report.bom.contactor', {
          label: device.label,
          rating: formatNumber(device.rating),
          coil: formatNumber(device.coilVoltage),
          poles: device.poles,
        });
    }
  });

  const bomTable = buildBomTable(project, locale, t, formatNumber);
  const budget = buildBudget(project);
  const budgetTable = buildBudgetTable(project, locale, t, formatNumber);
  const solarAnalysis = project.solar.enabled ? analyzeSolar(project.solar) : null;
  const documentRef = `CL-${project.createdAt.slice(0, 10).replace(/-/g, '')}-${project.id.slice(-4).toUpperCase()}`;
  const money = (value: number) =>
    formatNumber(value, {
      style: 'currency',
      currency: 'EUR',
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    });
  const shortCircuit = analyzeShortCircuit(project);
  const earthResistance = estimateEarthResistance(
    project.earthResistivityOhmM,
    project.earthRodLengthM,
    project.earthRodCount,
  );
  const earthSchemeKey =
    project.earthingScheme === 'TT' ? 'earthing.tt' : 'earthing.tn-s';

  const statusIcon =
    analysis.status === 'pass' ? (
      <CircleCheck size={17} />
    ) : analysis.status === 'warn' ? (
      <WarningTriangle size={17} />
    ) : (
      <XCircle size={17} />
    );

  return (
    <div className="report-view">
      <article className="report-sheet">
        <section className="report-cover" aria-label={t('report.title')}>
          <div className="report-brand">
            <span className="report-logo" aria-hidden="true">
              <FuseBox size={24} />
            </span>
            <span>
              <strong>CuadroLab</strong>
              <small>{t('report.kicker')}</small>
            </span>
          </div>
          <div className="report-cover-main">
            <p className="report-kicker">{t('report.kicker')}</p>
            <div className="report-cover-title">{t('report.title')}</div>
            <p className="report-cover-project">{projectName}</p>
            <span className={`report-status report-status-${analysis.status}`}>
              {statusIcon}
              {t(`report.compliance.${analysis.status}`)}
            </span>
          </div>
          <dl className="report-meta report-cover-meta">
            <div>
              <dt>{t('report.cover.document')}</dt>
              <dd>{documentRef}</dd>
            </div>
            <div>
              <dt>{t('report.cover.date')}</dt>
              <dd>{generated}</dd>
            </div>
            <div>
              <dt>{t('report.cover.client')}</dt>
              <dd>{project.clientName || t('report.cover.unassigned')}</dd>
            </div>
            <div>
              <dt>{t('report.cover.installer')}</dt>
              <dd>{project.installerName || t('report.cover.unassigned')}</dd>
            </div>
            <div>
              <dt>{t('report.cover.license')}</dt>
              <dd>{project.installerLicense || t('report.cover.unassigned')}</dd>
            </div>
            {project.clientAddress ? (
              <div>
                <dt>{t('settings.clientAddress')}</dt>
                <dd>{project.clientAddress}</dd>
              </div>
            ) : null}
          </dl>
          <p className="report-cover-ref">{t('report.documentRef', { ref: documentRef })}</p>
        </section>

        <section className="report-index">
          <h2>{t('report.index.title')}</h2>
          <ol>
            {SECTION_KEYS.map((key) => (
              <li key={key}>{t(key)}</li>
            ))}
          </ol>
        </section>

        <header className="report-top">
          <div className="report-brand">
            <span className="report-logo" aria-hidden="true">
              <FuseBox size={22} />
            </span>
            <span>
              <strong>CuadroLab</strong>
              <small>{t('report.kicker')}</small>
            </span>
          </div>
          <span className={`report-status report-status-${analysis.status}`}>
            {statusIcon}
            {t(`report.compliance.${analysis.status}`)}
          </span>
        </header>

        <div className="report-title-block">
          <p className="report-kicker">{t('report.kicker')}</p>
          <h1>{t('report.title')}</h1>
          <p className="report-subtitle">
            {projectName} · {t('report.generated', { date: generated })}
          </p>
        </div>

        <section className="report-section">
          <h2>{t('report.section.installation')}</h2>
          <dl className="report-meta">
            <div>
              <dt>{t('report.project')}</dt>
              <dd>{projectName}</dd>
            </div>
            <div>
              <dt>{t('report.installationType')}</dt>
              <dd>{t(`installations.${project.installation}`)}</dd>
            </div>
            {isDwelling ? (
              <div>
                <dt>{t('report.grade')}</dt>
                <dd>{t(`grades.${project.grade}.label`)}</dd>
              </div>
            ) : null}
            <div>
              <dt>{t('report.system')}</dt>
              <dd>{t(`systems.${project.system}`)}</dd>
            </div>
            <div>
              <dt>{t('report.supplyLine')}</dt>
              <dd>{t(`supply.${project.supplyLine}`)}</dd>
            </div>
            <div>
              <dt>{t('report.enclosure')}</dt>
              <dd>
                {t('report.enclosureValue', {
                  modules: project.enclosureModules,
                  rows,
                  ip: project.ipRating,
                  ik: project.ikRating,
                })}
              </dd>
            </div>
            <div>
              <dt>{t('report.location')}</dt>
              <dd>
                {isDwelling
                  ? t('report.locationValue', {
                      room: t(`rooms.${project.room}`),
                      height: formatNumber(project.height),
                    })
                  : `${formatNumber(project.height)} m`}
              </dd>
            </div>
            <div>
              <dt>{t('report.iga')}</dt>
              <dd>
                {iga
                  ? t('report.igaValue', {
                      rating: formatNumber(iga.rating),
                      breaking: formatNumber(iga.breakingCapacity),
                    })
                  : t('report.igaNone')}
              </dd>
            </div>
            <div>
              <dt>{t('report.rcd')}</dt>
              <dd>
                {rcds.length === 0 ? (
                  t('report.rcdNone')
                ) : (
                  <span className="report-inline-list">
                    {rcds.map((rcd) => (
                      <span key={rcd.id}>
                        {t('report.rcdItem', {
                          label: rcd.label,
                          rating: formatNumber(rcd.rating),
                          sensitivity: rcd.sensitivity,
                          type: rcd.rcdType,
                        })}
                      </span>
                    ))}
                  </span>
                )}
              </dd>
            </div>
            <div>
              <dt>{t('report.spd')}</dt>
              <dd>
                {spd
                  ? t('report.spdValue', {
                      label: spd.label,
                      uc: formatNumber(spd.uc),
                      in: formatNumber(spd.in),
                      imax: formatNumber(spd.imax),
                      up: formatNumber(spd.up),
                      poles: spd.poles,
                    })
                  : project.supplyLine === 'underground'
                    ? `${t('report.spdNone')} · ${t('report.notesValue')}`
                    : t('report.spdNone')}
              </dd>
            </div>
            <div>
              <dt>{t('report.shortCircuit')}</dt>
              <dd>
                {t('report.shortCircuitValue', {
                  ik: formatNumber(project.supplyShortCircuitKa, {
                    maximumFractionDigits: 1,
                  }),
                  minIk:
                    shortCircuit.minIkEndKa !== null
                      ? formatNumber(shortCircuit.minIkEndKa, {
                          maximumFractionDigits: 2,
                        })
                      : t('report.none'),
                })}
              </dd>
            </div>
            <div>
              <dt>{t('report.earthing')}</dt>
              <dd>
                {t('report.earthingValue', {
                  scheme: t(earthSchemeKey),
                  section: formatNumber(project.earthConductorSection),
                  resistance: formatNumber(earthResistance, {
                    maximumFractionDigits: 1,
                  }),
                })}
              </dd>
            </div>
          </dl>
        </section>

        <section className="report-section">
          <h2>{t('report.section.loads')}</h2>
          <div className="report-summary-grid">
            <div className="report-stat">
              <span>{t('report.summary.power')}</span>
              <strong>{formatNumber(summary.totalPower)} W</strong>
            </div>
            <div className="report-stat">
              <span>{t('report.summary.current')}</span>
              <strong>{formatNumber(summary.demandCurrent)} A</strong>
            </div>
            <div className="report-stat">
              <span>{t('report.summary.requiredIga')}</span>
              <strong>{formatNumber(Math.ceil(summary.requiredIga * 100) / 100)} A</strong>
            </div>
            <div className="report-stat">
              <span>{t('report.summary.installedIga')}</span>
              <strong>
                {summary.installedIga
                  ? `${formatNumber(summary.installedIga)} A`
                  : t('report.summary.notInstalled')}
              </strong>
            </div>
          </div>

          {circuits.length === 0 ? (
            <p className="report-empty">{t('report.loads.empty')}</p>
          ) : (
            <div className="report-table-wrap">
              <table className="report-table report-table-loads">
                <thead>
                  <tr>
                    <th>{t('report.table.code')}</th>
                    <th>{t('report.table.name')}</th>
                    {project.system === 'tri' ? <th>{t('report.table.phase')}</th> : null}
                    <th>{t('report.table.pia')}</th>
                    <th>{t('report.table.curve')}</th>
                    <th>{t('report.table.cable')}</th>
                    <th>{t('report.table.length')}</th>
                    <th>{t('report.table.power')}</th>
                    <th>{t('report.table.current')}</th>
                    <th>{t('report.table.drop')}</th>
                    <th>{t('report.table.rcd')}</th>
                    <th>{t('report.table.status')}</th>
                  </tr>
                </thead>
                <tbody>
                  {circuits.map((circuit) => {
                    const mcb = mcbs.find((item) => item.id === circuit.deviceId);
                    const circuitName = mcb ? mcbName(mcb, locale, t) : circuit.code;
                    const ok =
                      circuit.current <= circuit.rating + 0.001 &&
                      circuit.rating <= circuit.ampacity + 0.001 &&
                      circuit.dropPercent <= circuit.dropLimitPercent + 0.001;
                    return (
                      <tr key={circuit.deviceId}>
                        <td className="mono">{circuit.code}</td>
                        <td>{circuitName}</td>
                        {project.system === 'tri' ? (
                          <td className="center">{circuit.phase}</td>
                        ) : null}
                        <td className="num">{formatNumber(circuit.rating)} A</td>
                        <td className="center">{mcb?.curve ?? 'C'}</td>
                        <td className="num">{formatNumber(circuit.section)} mm²</td>
                        <td className="num">{formatNumber(circuit.length)} m</td>
                        <td className="num">{formatNumber(circuit.power)} W</td>
                        <td className="num">{formatNumber(circuit.current)} A</td>
                        <td className="num">
                          {formatNumber(circuit.dropPercent, { maximumFractionDigits: 2 })} %
                        </td>
                        <td>{rcdLabelFor(circuit.rcdId)}</td>
                        <td>
                          <span className={`report-pill ${ok ? 'ok' : 'fail'}`}>
                            {ok ? t('report.ok') : t('report.review')}
                          </span>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
                <tfoot>
                  <tr>
                    <td colSpan={project.system === 'tri' ? 7 : 6}>{t('report.total')}</td>
                    <td className="num">{formatNumber(summary.totalPower)} W</td>
                    <td className="num">{formatNumber(summary.demandCurrent)} A</td>
                    <td colSpan={project.system === 'tri' ? 4 : 3} />
                  </tr>
                </tfoot>
              </table>
            </div>
          )}
        </section>

        <section className="report-section">
          <h2>{t('report.section.solar')}</h2>
          {!solarAnalysis ? (
            <p className="report-empty">{t('report.solar.disabled')}</p>
          ) : (
            <>
              <div className="report-summary-grid">
                <div className="report-stat">
                  <span>{t('report.solar.peakPower')}</span>
                  <strong>
                    {formatNumber(solarAnalysis.installedKwp, { maximumFractionDigits: 2 })} kWp
                  </strong>
                </div>
                <div className="report-stat">
                  <span>{t('report.solar.production')}</span>
                  <strong>
                    {t('solar.unit.kwhYear', {
                      value: formatNumber(solarAnalysis.annualProductionKwh, {
                        maximumFractionDigits: 0,
                      }),
                    })}
                  </strong>
                </div>
                <div className="report-stat">
                  <span>{t('report.solar.selfConsumption')}</span>
                  <strong>
                    {t('solar.unit.kwhYear', {
                      value: formatNumber(solarAnalysis.selfConsumedKwh, {
                        maximumFractionDigits: 0,
                      }),
                    })}{' '}
                    · {formatNumber(solarAnalysis.selfSufficiencyPercent, { maximumFractionDigits: 0 })} %
                  </strong>
                </div>
                <div className="report-stat">
                  <span>{t('report.solar.savings')}</span>
                  <strong>
                    {formatNumber(solarAnalysis.annualSavingsEur, {
                      style: 'currency',
                      currency: 'EUR',
                      maximumFractionDigits: 0,
                    })}
                  </strong>
                </div>
              </div>
              <p className="report-counts">
                {t('solar.checksSummary', {
                  passed: solarAnalysis.counts.pass,
                  total: solarAnalysis.counts.total,
                })}{' '}
                · {t(`solar.status.${solarAnalysis.status}`)}
              </p>
              <p className="report-solar-config">
                <strong>{t('report.solar.config')}:</strong>{' '}
                {t('report.solar.configValue', {
                  count: solarAnalysis.totalModules,
                  watts: formatNumber(project.solar.moduleWatts),
                  kwp: formatNumber(solarAnalysis.installedKwp, { maximumFractionDigits: 2 }),
                  perString: project.solar.modulesPerString,
                  strings: project.solar.strings,
                  inverter: formatNumber(project.solar.inverterAcKw),
                  zone: t(`solar.zones.${project.solar.zone}`),
                  orientation: t(`solar.orientations.${project.solar.orientation}`),
                  tilt: formatNumber(project.solar.tiltDegrees),
                })}
                {' · '}
                {t('report.solar.surplus')}:{' '}
                {t('solar.unit.kwhYear', {
                  value: formatNumber(
                    project.solar.mode === 'surplus'
                      ? solarAnalysis.surplusKwh
                      : solarAnalysis.curtailedKwh,
                    { maximumFractionDigits: 0 },
                  ),
                })}
              </p>
              <p className="report-solar-config">
                <strong>{t('report.solar.cabling')}:</strong>{' '}
                {t('report.solar.cablingValue', {
                  dcSection: formatNumber(project.solar.dcCableSection),
                  dcLength: formatNumber(project.solar.dcCableLengthM),
                  dcDrop: formatNumber(solarAnalysis.dcVoltageDropPercent, {
                    maximumFractionDigits: 2,
                  }),
                  acSection: formatNumber(project.solar.acCableSection),
                  acLength: formatNumber(project.solar.acCableLengthM),
                  acDrop: formatNumber(solarAnalysis.acVoltageDropPercent, {
                    maximumFractionDigits: 2,
                  }),
                })}
                {' · '}
                {t('report.solar.fuseLabel')}:{' '}
                {project.solar.dcFuseRatingA > 0
                  ? t('report.solar.fuseValue', {
                      fuse: formatNumber(project.solar.dcFuseRatingA),
                    })
                  : t('report.solar.fuseNone')}
              </p>
              {solarAnalysis.groups.length > 1 || project.solar.shadingPercent > 0 ? (
                <p className="report-solar-config">
                  <strong>{t('report.solar.groups')}:</strong>{' '}
                  {t('report.solar.groupsValue', { count: solarAnalysis.groups.length })}
                  {' · '}
                  {t('report.solar.shading', {
                    shading: formatNumber(project.solar.shadingPercent),
                  })}
                </p>
              ) : null}
              {project.solar.batteryEnabled ? (
                <p className="report-solar-config">
                  <strong>{t('report.solar.battery')}:</strong>{' '}
                  {t('report.solar.batteryValue', {
                    capacity: formatNumber(project.solar.batteryCapacityKwh, {
                      maximumFractionDigits: 1,
                    }),
                    efficiency: formatNumber(project.solar.batteryEfficiencyPercent),
                    cycles: formatNumber(project.solar.batteryCycles),
                  })}
                  {' · '}
                  {t('report.solar.batterySavings', {
                    savings: formatNumber(solarAnalysis.batterySavingsEur, {
                      maximumFractionDigits: 0,
                    }),
                    payback:
                      solarAnalysis.batteryPaybackYears !== null
                        ? t('report.solar.batteryPayback', {
                            years: formatNumber(solarAnalysis.batteryPaybackYears, {
                              maximumFractionDigits: 1,
                            }),
                          })
                        : '',
                  })}
                </p>
              ) : null}
            </>
          )}
        </section>

        <section className="report-section">
          <h2>{t('report.section.compliance')}</h2>
          <p className="report-counts">
            {t('rebt.score', { passed: analysis.counts.pass, total: analysis.counts.total })} ·{' '}
            {t('rebt.issuesCount', { count: analysis.counts.fail + analysis.counts.warn })}
          </p>
          <div className="report-table-wrap">
            <table className="report-table report-table-checks">
              <thead>
                <tr>
                  <th>{t('report.compliance.check')}</th>
                  <th>{t('report.compliance.reference')}</th>
                  <th>{t('report.compliance.result')}</th>
                  <th>{t('report.compliance.detail')}</th>
                </tr>
              </thead>
              <tbody>
                {CATEGORY_ORDER.map((category) => {
                  const items = analysis.checks.filter((check) => check.category === category);
                  if (items.length === 0) return null;
                  return (
                    <FragmentGroup key={category} label={t(`rebt.category.${category}`)}>
                      {items.map((check, index) => (
                        <tr key={`${check.id}-${index}`} className={`check-row-${check.status}`}>
                          <td>{t(`checks.${check.id}.title`)}</td>
                          <td className="mono nowrap">{check.standard}</td>
                          <td>
                            <span className={`report-pill ${check.status}`}>
                              {t(`report.compliance.${check.status}`)}
                            </span>
                          </td>
                          <td>
                            {t(`checks.${check.id}.${check.status}${check.variant ?? ''}`, check.params)}
                          </td>
                        </tr>
                      ))}
                    </FragmentGroup>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>

        <section className="report-section">
          <div className="report-section-head">
            <h2>{t('report.section.materials')}</h2>
            <div className="report-export no-print">
              <button
                type="button"
                className="report-export-btn"
                disabled={devices.length === 0}
                aria-label={t('report.exportCsv')}
                title={t('report.exportCsv')}
                onClick={() => downloadBomCsv(bomTable, projectName)}
              >
                <Download size={14} />
                CSV
              </button>
              <button
                type="button"
                className="report-export-btn"
                disabled={devices.length === 0}
                aria-label={t('report.exportExcel')}
                title={t('report.exportExcel')}
                onClick={() =>
                  downloadBomXlsx(bomTable, t('export.sheetName'), projectName)
                }
              >
                <Download size={14} />
                Excel
              </button>
            </div>
          </div>
          {devices.length === 0 ? (
            <p className="report-empty">{t('report.bom.empty')}</p>
          ) : (
            <>
              <div className="report-table-wrap">
                <table className="report-table report-table-bom">
                  <thead>
                    <tr>
                      <th>{t('report.table.qty')}</th>
                      <th>{t('report.table.designation')}</th>
                      <th>{t('report.table.modules')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {devices.map((device, index) => (
                      <tr key={device.id}>
                        <td className="num">1</td>
                        <td>{bomText[index]}</td>
                        <td className="num">{formatNumber(deviceModules(device))}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <p className="report-total-modules">
                {t('report.totalModules', {
                  used: summary.usedModules,
                  total: summary.enclosureModules,
                  free: summary.freeModules,
                })}
              </p>
            </>
          )}
        </section>

        <section className="report-section">
          <div className="report-section-head">
            <h2>{t('report.section.budget')}</h2>
            <div className="report-export no-print">
              <button
                type="button"
                className="report-export-btn"
                aria-label={t('budget.exportCsv')}
                title={t('budget.exportCsv')}
                onClick={() => downloadBudgetCsv(budgetTable, projectName)}
              >
                <Download size={14} />
                CSV
              </button>
              <button
                type="button"
                className="report-export-btn"
                aria-label={t('budget.exportExcel')}
                title={t('budget.exportExcel')}
                onClick={() =>
                  downloadBudgetXlsx(budgetTable, t('budget.sheetName'), projectName)
                }
              >
                <Download size={14} />
                Excel
              </button>
            </div>
          </div>
          <div className="report-table-wrap">
            <table className="report-table report-table-budget">
              <thead>
                <tr>
                  <th>{t('budget.table.concept')}</th>
                  <th>{t('budget.table.qty')}</th>
                  <th>{t('budget.table.unit')}</th>
                  <th>{t('budget.table.unitPrice')}</th>
                  <th>{t('budget.table.total')}</th>
                </tr>
              </thead>
              <tbody>
                {budget.lines.map((line) => (
                  <tr key={line.id}>
                    <td>{t(line.conceptKey, line.params)}</td>
                    <td className="num">{formatNumber(line.quantity)}</td>
                    <td>{t(`budget.unit.${line.unit}`)}</td>
                    <td className="num">{money(line.unitPriceEur)}</td>
                    <td className="num">{money(line.totalEur)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <dl className="report-budget-summary">
            <div>
              <dt>{t('budget.materials')}</dt>
              <dd>{money(budget.materialsSubtotalEur)}</dd>
            </div>
            <div>
              <dt>{t('budget.labor')}</dt>
              <dd>{money(budget.laborSubtotalEur)}</dd>
            </div>
            <div>
              <dt>{t('budget.subtotal')}</dt>
              <dd>{money(budget.subtotalEur)}</dd>
            </div>
            <div>
              <dt>{t('budget.margin', { percent: formatNumber(budget.marginPercent) })}</dt>
              <dd>{money(budget.marginEur)}</dd>
            </div>
            <div>
              <dt>{t('budget.base')}</dt>
              <dd>{money(budget.baseEur)}</dd>
            </div>
            <div>
              <dt>{t('budget.vat', { percent: formatNumber(budget.vatPercent) })}</dt>
              <dd>{money(budget.vatEur)}</dd>
            </div>
            <div className="report-budget-total">
              <dt>{t('budget.total')}</dt>
              <dd>{money(budget.totalEur)}</dd>
            </div>
          </dl>
          <p className="report-solar-config">{t('budget.note')}</p>
        </section>

        <section className="report-section report-notes">
          <h2>{t('report.section.notes')}</h2>
          <p>{t('report.note.assumptions')}</p>
          <p>{t('report.note.standardCircuits')}</p>
          <p>{t('report.note.engine')}</p>
          <p>{t('report.note.data')}</p>
        </section>

        <section className="report-signatures">
          <h2>{t('report.signatures.title')}</h2>
          <div className="report-signature-grid">
            <div className="report-signature-box">
              <h3>{t('report.signatures.installer')}</h3>
              <p>
                {t('report.signatures.name')}:{' '}
                {project.installerName || t('report.cover.unassigned')}
              </p>
              <p>
                {t('report.signatures.licenseLabel')}:{' '}
                {project.installerLicense || t('report.cover.unassigned')}
              </p>
              <div className="report-signature-line" aria-hidden="true" />
              <p>{t('report.signatures.signature')}</p>
              <p>
                {t('report.signatures.placeDate')}: {generated}
              </p>
            </div>
            <div className="report-signature-box">
              <h3>{t('report.signatures.client')}</h3>
              <p>
                {t('report.signatures.name')}:{' '}
                {project.clientName || t('report.cover.unassigned')}
              </p>
              <div className="report-signature-line" aria-hidden="true" />
              <p>{t('report.signatures.signature')}</p>
              <p>
                {t('report.signatures.placeDate')}: {generated}
              </p>
            </div>
          </div>
        </section>

        <footer className="report-footer">
          {t('report.footer', { project: projectName, date: generated })} ·{' '}
          {t('report.documentRef', { ref: documentRef })}
        </footer>
      </article>
    </div>
  );
}

function FragmentGroup({ label, children }: { label: string; children: ReactNode }) {
  return (
    <>
      <tr className="report-group-row">
        <td colSpan={4}>{label}</td>
      </tr>
      {children}
    </>
  );
}
