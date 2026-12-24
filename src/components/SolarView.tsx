import { useId, useMemo, useRef, useState } from 'react';
import {
  SOLAR_CABLE_SECTIONS,
  SOLAR_FUSE_MIN_STRINGS,
  SOLAR_MAX_EXTRA_GROUPS,
  SOLAR_ORIENTATIONS,
  SOLAR_ZONES,
  SOLAR_ZONE_YIELD,
  analyzeSolar,
  optimalTiltForZone,
  type SolarHourlyPoint,
} from '../domain/solar';
import type {
  Project,
  Section,
  SelfConsumptionMode,
  SolarConfig,
  SolarOrientationId,
  SolarStringGroup,
  SolarZoneId,
} from '../domain/types';
import { useI18n } from '../i18n';
import { projectDisplayName } from '../i18n/display';
import { downloadSolarPng, downloadSolarSvg } from '../utils/exportSolar';
import { Field, NumberInput } from './fields';
import {
  Bolt,
  CircleCheck,
  Download,
  FuseBox,
  Gauge,
  Info,
  Plus,
  ShieldCheck,
  Sun,
  WarningTriangle,
  XCircle,
} from './IconMCP';
import { SolarDiagram } from './SolarDiagram';

interface SolarViewProps {
  project: Project;
  onUpdateSolar: (patch: Partial<SolarConfig>) => void;
}

function SolarProfileChart({ hourly }: { hourly: SolarHourlyPoint[] }) {
  const { t, formatNumber } = useI18n();
  const gradientId = `solar-grad-${useId().replace(/:/g, '')}`;

  const width = 680;
  const height = 220;
  const left = 42;
  const right = 14;
  const top = 16;
  const bottom = 28;
  const plotW = width - left - right;
  const plotH = height - top - bottom;

  const peak = Math.max(
    0.5,
    ...hourly.map((point) => Math.max(point.productionKwh, point.consumptionKwh)),
  );
  const maxY = Math.ceil(peak * 2) / 2;

  const pointX = (index: number) => left + ((index + 0.5) / 24) * plotW;
  const pointY = (value: number) => top + plotH - (Math.min(value, maxY) / maxY) * plotH;

  const solarPoints = hourly.map((point, index) => ({
    x: pointX(index),
    y: pointY(point.productionKwh),
  }));
  const loadPoints = hourly.map((point, index) => ({
    x: pointX(index),
    y: pointY(point.consumptionKwh),
  }));

  const solarAreaPath =
    solarPoints.length > 0
      ? `M ${solarPoints[0]!.x} ${top + plotH} ` +
        solarPoints.map((point) => `L ${point.x.toFixed(1)} ${point.y.toFixed(1)}`).join(' ') +
        ` L ${solarPoints[solarPoints.length - 1]!.x} ${top + plotH} Z`
      : '';
  const solarLinePath = solarPoints
    .map((point, index) => `${index === 0 ? 'M' : 'L'} ${point.x.toFixed(1)} ${point.y.toFixed(1)}`)
    .join(' ');
  const loadLinePath = loadPoints
    .map((point, index) => `${index === 0 ? 'M' : 'L'} ${point.x.toFixed(1)} ${point.y.toFixed(1)}`)
    .join(' ');

  const ticks = [0, 0.5, 1];
  const hours = [0, 6, 12, 18, 24];

  return (
    <div className="solar-chart-wrap">
      <div className="solar-legend">
        <span className="solar-legend-item">
          <span className="solar-legend-swatch solar-legend-solar" aria-hidden="true" />
          {t('solar.chart.solar')}
        </span>
        <span className="solar-legend-item">
          <span className="solar-legend-swatch solar-legend-load" aria-hidden="true" />
          {t('solar.chart.load')}
        </span>
        <span className="solar-chart-unit">{t('solar.chart.unit')}</span>
      </div>
      <svg
        className="solar-chart"
        viewBox={`0 0 ${width} ${height}`}
        role="img"
        aria-label={t('solar.chart.aria')}
      >
        <defs>
          <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#f0b429" stopOpacity="0.42" />
            <stop offset="100%" stopColor="#f0b429" stopOpacity="0.06" />
          </linearGradient>
        </defs>

        {ticks.map((tick) => {
          const y = top + plotH - tick * plotH;
          return (
            <g key={tick}>
              <line
                className="solar-chart-grid"
                x1={left}
                y1={y}
                x2={width - right}
                y2={y}
              />
              <text className="solar-chart-axis" x={left - 7} y={y + 3} textAnchor="end">
                {formatNumber(maxY * tick, { maximumFractionDigits: 1 })}
              </text>
            </g>
          );
        })}

        {hours.map((hour) => {
          const x = left + (hour / 24) * plotW;
          return (
            <g key={hour}>
              <line
                className="solar-chart-grid solar-chart-grid-v"
                x1={x}
                y1={top}
                x2={x}
                y2={top + plotH}
              />
              <text
                className="solar-chart-axis"
                x={x}
                y={height - 9}
                textAnchor={hour === 0 ? 'start' : hour === 24 ? 'end' : 'middle'}
              >
                {hour === 24 ? '24 h' : `${String(hour).padStart(2, '0')}`}
              </text>
            </g>
          );
        })}

        <path d={solarAreaPath} fill={`url(#${gradientId})`} />
        <path
          d={solarLinePath}
          fill="none"
          stroke="#e2a41a"
          strokeWidth="2.2"
          strokeLinejoin="round"
          strokeLinecap="round"
        />
        <path
          d={loadLinePath}
          fill="none"
          stroke="#23708f"
          strokeWidth="2.2"
          strokeDasharray="5 3"
          strokeLinejoin="round"
          strokeLinecap="round"
        />
      </svg>
    </div>
  );
}

function CheckStatusIcon({ status }: { status: 'pass' | 'warn' | 'fail' }) {
  if (status === 'pass') return <CircleCheck size={18} />;
  if (status === 'warn') return <WarningTriangle size={18} />;
  return <XCircle size={18} />;
}

export function SolarView({ project, onUpdateSolar }: SolarViewProps) {
  const { t, formatNumber, locale } = useI18n();
  const solar = project.solar;
  const analysis = useMemo(() => analyzeSolar(solar), [solar]);
  const svgRef = useRef<SVGSVGElement>(null);
  const [exporting, setExporting] = useState<'svg' | 'png' | null>(null);
  const projectName = projectDisplayName(project, locale, t);

  const handleExport = async (format: 'svg' | 'png') => {
    if (!svgRef.current) return;
    setExporting(format);
    try {
      if (format === 'svg') await downloadSolarSvg(svgRef.current, projectName);
      else await downloadSolarPng(svgRef.current, projectName);
    } finally {
      setExporting(null);
    }
  };

  const updateExtraGroup = (index: number, patch: Partial<SolarStringGroup>) => {
    onUpdateSolar({
      extraGroups: solar.extraGroups.map((group, groupIndex) =>
        groupIndex === index ? { ...group, ...patch } : group,
      ),
    });
  };

  const fmt = (value: number, decimals = 0) =>
    formatNumber(value, { maximumFractionDigits: decimals });
  const kwhYear = (value: number) => t('solar.unit.kwhYear', { value: fmt(value, 0) });
  const eur = (value: number) =>
    formatNumber(value, {
      style: 'currency',
      currency: 'EUR',
      maximumFractionDigits: 0,
    });

  const paybackCaption =
    analysis.paybackYears !== null
      ? t('solar.payback', {
          count: analysis.paybackYears,
          years: fmt(analysis.paybackYears, 1),
        })
      : t('solar.noPayback');

  const fuseCheck = analysis.checks.find((check) => check.id === 'solar.dcFuse');
  const fuseTone =
    fuseCheck?.status === 'fail' ? 'is-bad' : fuseCheck?.status === 'warn' ? 'is-warn' : '';
  const maxGroupStrings = Math.max(1, ...analysis.groups.map((group) => group.strings));
  const fuseRequired = maxGroupStrings >= SOLAR_FUSE_MIN_STRINGS;
  const dcProtectionsOk =
    analysis.checks.find((check) => check.id === 'solar.dcProtections')?.status === 'pass';
  const acProtectionsOk =
    analysis.checks.find((check) => check.id === 'solar.acProtections')?.status === 'pass';
  const optimalTilt = optimalTiltForZone(solar.zone);

  const statusIcon =
    analysis.status === 'pass' ? (
      <CircleCheck size={15} />
    ) : analysis.status === 'warn' ? (
      <WarningTriangle size={15} />
    ) : (
      <XCircle size={15} />
    );

  return (
    <div className="solar-view">
      <header className="solar-heading">
        <div>
          <p className="board-kicker">{t('solar.kicker')}</p>
          <h1 className="board-title">{t('solar.title')}</h1>
          <p className="board-subtitle">{t('solar.subtitle')}</p>
        </div>
      </header>

      {!solar.enabled ? (
        <div className="solar-disabled">
          <span className="solar-disabled-icon" aria-hidden="true">
            <Sun size={30} />
          </span>
          <h2>{t('solar.disabled.title')}</h2>
          <p>{t('solar.disabled.body')}</p>
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => onUpdateSolar({ enabled: true })}
          >
            <Sun size={16} />
            {t('solar.disabled.cta')}
          </button>
          <p className="solar-disabled-note">{t('solar.disabled.note')}</p>
        </div>
      ) : (
        <div className="solar-layout">
          <div className="solar-main">
            <section className="solar-metrics" aria-label={t('solar.balance.title')}>
              <article className="solar-metric">
                <span className="solar-metric-icon solar-icon-amber" aria-hidden="true">
                  <Bolt size={18} />
                </span>
                <div>
                  <span className="solar-metric-label">{t('solar.metric.peakPower')}</span>
                  <strong className="solar-metric-value">{fmt(analysis.installedKwp, 2)} kWp</strong>
                  <span className="solar-metric-caption">
                    {t('solar.caption.modules', { count: analysis.totalModules })}
                  </span>
                </div>
              </article>
              <article className="solar-metric">
                <span className="solar-metric-icon solar-icon-orange" aria-hidden="true">
                  <Sun size={18} />
                </span>
                <div>
                  <span className="solar-metric-label">{t('solar.metric.production')}</span>
                  <strong className="solar-metric-value">
                    {fmt(analysis.annualProductionKwh, 0)} kWh
                  </strong>
                  <span className="solar-metric-caption">
                    {t('solar.metric.productionCaption')}
                  </span>
                </div>
              </article>
              <article className="solar-metric">
                <span className="solar-metric-icon solar-icon-teal" aria-hidden="true">
                  <Gauge size={18} />
                </span>
                <div>
                  <span className="solar-metric-label">{t('solar.metric.selfSufficiency')}</span>
                  <strong className="solar-metric-value">
                    {fmt(analysis.selfSufficiencyPercent, 0)} %
                  </strong>
                  <span className="solar-metric-caption">
                    {t('solar.caption.selfConsumption', {
                      percent: fmt(analysis.selfConsumptionPercent, 0),
                    })}
                  </span>
                </div>
              </article>
              <article className="solar-metric">
                <span className="solar-metric-icon solar-icon-green" aria-hidden="true">
                  <CircleCheck size={18} />
                </span>
                <div>
                  <span className="solar-metric-label">{t('solar.metric.savings')}</span>
                  <strong className="solar-metric-value">{eur(analysis.annualSavingsEur)}</strong>
                  <span className="solar-metric-caption">{paybackCaption}</span>
                </div>
              </article>
            </section>

            <section className="solar-card">
              <div className="solar-card-head">
                <h2>{t('solar.section.system')}</h2>
                <span className={`solar-status-pill solar-pill-${analysis.status}`}>
                  {statusIcon}
                  {t(`solar.status.${analysis.status}`)}
                </span>
              </div>

              <div className="solar-flow">
                <div className="solar-flow-node solar-flow-dc">
                  <span className="solar-flow-icon" aria-hidden="true">
                    <Sun size={20} />
                  </span>
                  <strong>{t('solar.block.generator')}</strong>
                  <small>
                    {t('solar.block.generatorValue', {
                      kwp: fmt(analysis.installedKwp, 2),
                      modules: analysis.totalModules,
                    })}
                  </small>
                </div>
                <span className="solar-flow-arrow" aria-hidden="true">
                  →
                </span>
                <div
                  className={`solar-flow-node solar-flow-dc${
                    dcProtectionsOk ? '' : ' is-missing'
                  }`}
                >
                  <span className="solar-flow-icon" aria-hidden="true">
                    <ShieldCheck size={20} />
                  </span>
                  <strong>{t('solar.block.dc')}</strong>
                  <small>
                    {dcProtectionsOk
                      ? t('solar.block.dcValue', {
                          isolator: fmt(solar.dcIsolatorCurrentA, 0),
                          spd: fmt(solar.dcSpdImaxKa, 0),
                        })
                      : t('solar.block.dcMissing')}
                  </small>
                </div>
                <span className="solar-flow-arrow" aria-hidden="true">
                  →
                </span>
                <div className="solar-flow-node solar-flow-ac">
                  <span className="solar-flow-icon" aria-hidden="true">
                    <Bolt size={20} />
                  </span>
                  <strong>{t('solar.block.inverter')}</strong>
                  <small>
                    {t('solar.block.inverterValue', { kw: fmt(solar.inverterAcKw, 1) })}
                  </small>
                </div>
                {solar.batteryEnabled ? (
                  <>
                    <span className="solar-flow-arrow" aria-hidden="true">
                      →
                    </span>
                    <div className="solar-flow-node solar-flow-grid">
                      <span className="solar-flow-icon" aria-hidden="true">
                        <Gauge size={20} />
                      </span>
                      <strong>{t('solar.block.battery')}</strong>
                      <small>
                        {t('solar.block.batteryValue', {
                          capacity: fmt(solar.batteryCapacityKwh, 1),
                          kw: fmt(solar.inverterAcKw, 1),
                        })}
                      </small>
                    </div>
                  </>
                ) : null}
                <span className="solar-flow-arrow" aria-hidden="true">
                  →
                </span>
                <div
                  className={`solar-flow-node solar-flow-ac${
                    acProtectionsOk ? '' : ' is-missing'
                  }`}
                >
                  <span className="solar-flow-icon" aria-hidden="true">
                    <ShieldCheck size={20} />
                  </span>
                  <strong>{t('solar.block.ac')}</strong>
                  <small>
                    {acProtectionsOk
                      ? t('solar.block.acValue', {
                          breaker: fmt(solar.acBreakerRatingA, 0),
                        })
                      : t('solar.block.acMissing')}
                  </small>
                </div>
                <span className="solar-flow-arrow" aria-hidden="true">
                  →
                </span>
                <div className="solar-flow-node solar-flow-grid">
                  <span className="solar-flow-icon" aria-hidden="true">
                    <FuseBox size={20} />
                  </span>
                  <strong>{t('solar.block.panel')}</strong>
                  <small>{t('solar.block.panelValue')}</small>
                </div>
                <span className="solar-flow-arrow" aria-hidden="true">
                  ⇄
                </span>
                <div className="solar-flow-node solar-flow-grid">
                  <span className="solar-flow-icon" aria-hidden="true">
                    <Bolt size={20} />
                  </span>
                  <strong>{t('solar.block.grid')}</strong>
                  <small>{t('solar.block.gridValue')}</small>
                </div>
              </div>
            </section>

            <section className="solar-card">
              <div className="solar-card-head">
                <h2>{t('solar.diagram.title')}</h2>
                <div className="solar-export no-print">
                  <button
                    type="button"
                    className="report-export-btn"
                    disabled={exporting !== null}
                    aria-label={t('solar.exportSvg')}
                    title={t('solar.exportSvg')}
                    onClick={() => void handleExport('svg')}
                  >
                    <Download size={13} />
                    SVG
                  </button>
                  <button
                    type="button"
                    className="report-export-btn"
                    disabled={exporting !== null}
                    aria-label={t('solar.exportPng')}
                    title={t('solar.exportPng')}
                    onClick={() => void handleExport('png')}
                  >
                    <Download size={13} />
                    PNG
                  </button>
                </div>
              </div>
              <div className="solar-diagram-wrap">
                <SolarDiagram project={project} svgRef={svgRef} />
              </div>
            </section>

            <section className="solar-card">
              <div className="solar-card-head">
                <h2>{t('solar.section.cabling')}</h2>
              </div>
              <div className="solar-cable-grid">
                <article
                  className={`solar-cable-item${analysis.dcCableOk ? '' : ' is-bad'}`}
                >
                  <span className="solar-cable-tag">{t('solar.cabling.dc')}</span>
                  <strong>
                    {fmt(solar.dcCableSection, 1)} mm² · {fmt(solar.dcCableLengthM, 0)} m
                  </strong>
                  <span>
                    {t('solar.cabling.ampacity', {
                      design: fmt(analysis.dcDesignCurrent, 1),
                      ampacity: fmt(analysis.dcAmpacity, 0),
                    })}
                  </span>
                  <span>
                    {t('solar.cabling.drop', {
                      drop: fmt(analysis.dcVoltageDropPercent, 2),
                      max: fmt(analysis.dcVoltageDropLimitPercent, 1),
                    })}
                  </span>
                </article>

                <article
                  className={`solar-cable-item${analysis.acCableOk ? '' : ' is-bad'}`}
                >
                  <span className="solar-cable-tag">{t('solar.cabling.ac')}</span>
                  <strong>
                    {fmt(solar.acCableSection, 1)} mm² · {fmt(solar.acCableLengthM, 0)} m
                  </strong>
                  <span>
                    {t('solar.cabling.acCurrent', {
                      current: fmt(analysis.acCurrent, 1),
                    })}
                  </span>
                  <span>
                    {t('solar.cabling.ampacity', {
                      design: fmt(analysis.acDesignCurrent, 1),
                      ampacity: fmt(analysis.acAmpacity, 0),
                    })}
                  </span>
                  <span>
                    {t('solar.cabling.drop', {
                      drop: fmt(analysis.acVoltageDropPercent, 2),
                      max: fmt(analysis.acVoltageDropLimitPercent, 1),
                    })}
                  </span>
                </article>

                <article className={`solar-cable-item${fuseTone ? ` ${fuseTone}` : ''}`}>
                  <span className="solar-cable-tag">{t('solar.cabling.fuse')}</span>
                  <strong>
                    {solar.dcFuseRatingA > 0
                      ? t('solar.cabling.fuseValue', {
                          fuse: fmt(solar.dcFuseRatingA, 0),
                          min: fmt(analysis.dcFuseMinA, 1),
                          max: fmt(analysis.dcFuseMaxA, 1),
                        })
                      : t('solar.cabling.fuseNone', {
                          min: fmt(analysis.dcFuseMinA, 1),
                          max: fmt(analysis.dcFuseMaxA, 1),
                        })}
                  </strong>
                  <span>
                    {t('solar.cabling.fuseNote', { strings: maxGroupStrings })}
                  </span>
                  <span>
                    {fuseRequired
                      ? t('solar.cabling.fuseRequired')
                      : t('solar.cabling.fuseOptional')}
                  </span>
                </article>
              </div>
            </section>

            {solar.batteryEnabled ? (
              <section className="solar-card">
                <div className="solar-card-head">
                  <h2>{t('solar.section.battery')}</h2>
                </div>
                <div className="solar-balance-grid">
                  <div>
                    <span>{t('solar.battery.without')}</span>
                    <strong>
                      {t('solar.battery.savings', {
                        without: fmt(analysis.savingsWithoutBatteryEur, 0),
                        with: fmt(analysis.savingsWithoutBatteryEur, 0),
                      })}
                    </strong>
                  </div>
                  <div>
                    <span>{t('solar.battery.with')}</span>
                    <strong>
                      {t('solar.battery.savings', {
                        without: fmt(analysis.savingsWithoutBatteryEur, 0),
                        with: fmt(analysis.annualSavingsEur, 0),
                      })}
                    </strong>
                  </div>
                  <div>
                    <span>{t('solar.metric.production')}</span>
                    <strong>
                      {t('solar.battery.payback', {
                        without:
                          analysis.paybackWithoutBatteryYears !== null
                            ? fmt(analysis.paybackWithoutBatteryYears, 1)
                            : t('solar.battery.none'),
                        with:
                          analysis.paybackYears !== null
                            ? fmt(analysis.paybackYears, 1)
                            : t('solar.battery.none'),
                      })}
                    </strong>
                  </div>
                  <div>
                    <span>{t('solar.battery.throughput')}</span>
                    <strong>
                      {t('solar.battery.throughput', {
                        kwh: fmt(analysis.batteryDischargedKwh, 0),
                      })}
                    </strong>
                  </div>
                  <div>
                    <span>{t('solar.battery.cyclesYear')}</span>
                    <strong>
                      {t('solar.battery.cyclesYear', {
                        cycles: fmt(analysis.batteryCyclesPerYear, 1),
                      })}
                    </strong>
                  </div>
                  <div>
                    <span>{t('solar.battery.lifetime')}</span>
                    <strong>
                      {analysis.batteryLifetimeYears !== null
                        ? t('solar.battery.lifetime', {
                            years: fmt(analysis.batteryLifetimeYears, 1),
                          })
                        : t('solar.battery.none')}
                    </strong>
                  </div>
                </div>
                <p className="solar-note">
                  {analysis.batteryPaybackYears !== null
                    ? `${t('solar.battery.paybackBattery', {
                        years: fmt(analysis.batteryPaybackYears, 1),
                      })} · `
                    : ''}
                  {t('solar.battery.note')}
                </p>
              </section>
            ) : null}

            <section className="solar-card">
              <div className="solar-card-head">
                <h2>{t('solar.section.profile')}</h2>
              </div>
              <SolarProfileChart hourly={analysis.hourly} />

              <div className="solar-balance">
                <h3 className="form-section-title">{t('solar.balance.title')}</h3>
                <div className="solar-balance-grid">
                  <div>
                    <span>{t('solar.balance.production')}</span>
                    <strong>{kwhYear(analysis.annualProductionKwh)}</strong>
                  </div>
                  <div>
                    <span>{t('solar.balance.selfConsumed')}</span>
                    <strong>{kwhYear(analysis.selfConsumedKwh)}</strong>
                  </div>
                  <div>
                    <span>
                      {solar.mode === 'surplus'
                        ? t('solar.balance.surplus')
                        : t('solar.balance.curtailed')}
                    </span>
                    <strong>
                      {kwhYear(
                        solar.mode === 'surplus' ? analysis.surplusKwh : analysis.curtailedKwh,
                      )}
                    </strong>
                  </div>
                  <div>
                    <span>{t('solar.balance.gridImport')}</span>
                    <strong>{kwhYear(analysis.gridImportKwh)}</strong>
                  </div>
                  <div>
                    <span>{t('solar.balance.consumption')}</span>
                    <strong>{kwhYear(analysis.annualConsumptionKwh)}</strong>
                  </div>
                  <div>
                    <span>{t('solar.metric.selfSufficiency')}</span>
                    <strong>{fmt(analysis.selfSufficiencyPercent, 0)} %</strong>
                  </div>
                </div>
                <p className="solar-note">{t('solar.balance.note')}</p>
              </div>
            </section>

            <section className="solar-card">
              <div className="solar-card-head">
                <h2>{t('solar.checksTitle')}</h2>
                <span className="solar-checks-count">
                  {t('solar.checksSummary', {
                    passed: analysis.counts.pass,
                    total: analysis.counts.total,
                  })}
                </span>
              </div>
              <ul className="check-list">
                {analysis.checks.map((check) => (
                  <li key={check.id} className={`check-row check-${check.status}`}>
                    <span className="check-icon" aria-hidden="true">
                      <CheckStatusIcon status={check.status} />
                    </span>
                    <div className="check-content">
                      <div className="check-head">
                        <span className="check-title">
                          {t(`checks.${check.id}.title`)}
                        </span>
                        <span className="check-ref">{check.standard}</span>
                      </div>
                      <p className="check-message">
                        {t(
                          `checks.${check.id}.${check.status}${check.variant ?? ''}`,
                          check.params,
                        )}
                      </p>
                    </div>
                  </li>
                ))}
              </ul>
              <div className="inline-note">
                <Info size={16} />
                <p>{t('solar.checksDisclaimer')}</p>
              </div>
            </section>
          </div>

          <aside className="solar-config" aria-label={t('solar.config.title')}>
            <div className="solar-config-head">
              <h2>{t('solar.config.title')}</h2>
              <span className="solar-config-tag">
                {fmt(analysis.installedKwp, 2)} kWp · {fmt(analysis.dcAcRatio, 2)} DC/AC
              </span>
            </div>

            <section className="solar-config-section">
              <h3>{t('solar.config.generator')}</h3>
              <div className="field-grid">
                <Field label={t('solar.config.field.modulesPerString')}>
                  <NumberInput
                    value={solar.modulesPerString}
                    min={1}
                    max={40}
                    step={1}
                    onChange={(value) => onUpdateSolar({ modulesPerString: Math.round(value) })}
                  />
                </Field>
                <Field label={t('solar.config.field.strings')}>
                  <NumberInput
                    value={solar.strings}
                    min={1}
                    max={20}
                    step={1}
                    onChange={(value) => onUpdateSolar({ strings: Math.round(value) })}
                  />
                </Field>
                <Field label={t('solar.config.field.moduleWatts')}>
                  <NumberInput
                    value={solar.moduleWatts}
                    min={50}
                    max={1000}
                    step={5}
                    suffix="Wp"
                    onChange={(value) => onUpdateSolar({ moduleWatts: value })}
                  />
                </Field>
                <Field label={t('solar.config.field.minCellTempC')}>
                  <NumberInput
                    value={solar.minCellTempC}
                    min={-30}
                    max={50}
                    step={1}
                    suffix="°C"
                    onChange={(value) => onUpdateSolar({ minCellTempC: value })}
                  />
                </Field>
                <Field label={t('solar.config.field.moduleVoc')}>
                  <NumberInput
                    value={solar.moduleVoc}
                    min={5}
                    max={100}
                    step={0.1}
                    suffix="V"
                    onChange={(value) => onUpdateSolar({ moduleVoc: value })}
                  />
                </Field>
                <Field label={t('solar.config.field.moduleVmp')}>
                  <NumberInput
                    value={solar.moduleVmp}
                    min={5}
                    max={100}
                    step={0.1}
                    suffix="V"
                    onChange={(value) => onUpdateSolar({ moduleVmp: value })}
                  />
                </Field>
                <Field label={t('solar.config.field.moduleIsc')}>
                  <NumberInput
                    value={solar.moduleIsc}
                    min={0.5}
                    max={30}
                    step={0.1}
                    suffix="A"
                    onChange={(value) => onUpdateSolar({ moduleIsc: value })}
                  />
                </Field>
                <Field label={t('solar.config.field.moduleImp')}>
                  <NumberInput
                    value={solar.moduleImp}
                    min={0.5}
                    max={30}
                    step={0.1}
                    suffix="A"
                    onChange={(value) => onUpdateSolar({ moduleImp: value })}
                  />
                </Field>
                <Field label={t('solar.config.field.tempCoeffVocPercent')}>
                  <NumberInput
                    value={solar.tempCoeffVocPercent}
                    min={-1}
                    max={0}
                    step={0.01}
                    suffix="%/°C"
                    onChange={(value) => onUpdateSolar({ tempCoeffVocPercent: value })}
                  />
                </Field>
              </div>
            </section>

            <section className="solar-config-section">
              <h3>{t('solar.config.inverter')}</h3>
              <div className="field-grid">
                <Field label={t('solar.config.field.inverterAcKw')}>
                  <NumberInput
                    value={solar.inverterAcKw}
                    min={0.2}
                    max={100}
                    step={0.1}
                    suffix="kW"
                    onChange={(value) => onUpdateSolar({ inverterAcKw: value })}
                  />
                </Field>
                <Field label={t('solar.config.field.maxDcVoltage')}>
                  <NumberInput
                    value={solar.maxDcVoltage}
                    min={50}
                    max={1500}
                    step={10}
                    suffix="V"
                    onChange={(value) => onUpdateSolar({ maxDcVoltage: value })}
                  />
                </Field>
                <Field label={t('solar.config.field.mppMin')}>
                  <NumberInput
                    value={solar.mppMin}
                    min={20}
                    max={1500}
                    step={5}
                    suffix="V"
                    onChange={(value) => onUpdateSolar({ mppMin: value })}
                  />
                </Field>
                <Field label={t('solar.config.field.mppMax')}>
                  <NumberInput
                    value={solar.mppMax}
                    min={20}
                    max={1500}
                    step={5}
                    suffix="V"
                    onChange={(value) => onUpdateSolar({ mppMax: value })}
                  />
                </Field>
                <Field label={t('solar.config.field.maxInputCurrent')}>
                  <NumberInput
                    value={solar.maxInputCurrent}
                    min={1}
                    max={100}
                    step={0.5}
                    suffix="A"
                    onChange={(value) => onUpdateSolar({ maxInputCurrent: value })}
                  />
                </Field>
              </div>
            </section>

            <section className="solar-config-section">
              <h3>{t('solar.config.site')}</h3>
              <div className="field-grid">
                <Field label={t('solar.config.field.zone')}>
                  <select
                    className="input"
                    value={solar.zone}
                    onChange={(event) =>
                      onUpdateSolar({ zone: event.target.value as SolarZoneId })
                    }
                  >
                    {SOLAR_ZONES.map((zone) => (
                      <option key={zone} value={zone}>
                        {t('solar.zoneOption', {
                          zone: t(`solar.zones.${zone}`),
                          yield: formatNumber(SOLAR_ZONE_YIELD[zone]),
                        })}
                      </option>
                    ))}
                  </select>
                </Field>
                <Field label={t('solar.config.field.orientation')}>
                  <select
                    className="input"
                    value={solar.orientation}
                    onChange={(event) =>
                      onUpdateSolar({
                        orientation: event.target.value as SolarOrientationId,
                      })
                    }
                  >
                    {SOLAR_ORIENTATIONS.map((orientation) => (
                      <option key={orientation} value={orientation}>
                        {t(`solar.orientations.${orientation}`)}
                      </option>
                    ))}
                  </select>
                </Field>
                <Field label={t('solar.config.field.tiltDegrees')}>
                  <NumberInput
                    value={solar.tiltDegrees}
                    min={0}
                    max={90}
                    step={1}
                    suffix="°"
                    onChange={(value) => onUpdateSolar({ tiltDegrees: value })}
                  />
                </Field>
                <Field label={t('solar.config.field.shadingPercent')}>
                  <NumberInput
                    value={solar.shadingPercent}
                    min={0}
                    max={100}
                    step={1}
                    suffix="%"
                    onChange={(value) => onUpdateSolar({ shadingPercent: value })}
                  />
                </Field>
                <Field label={t('solar.config.field.systemLossPercent')}>
                  <NumberInput
                    value={solar.systemLossPercent}
                    min={0}
                    max={50}
                    step={1}
                    suffix="%"
                    onChange={(value) => onUpdateSolar({ systemLossPercent: value })}
                  />
                </Field>
                <Field label={t('solar.config.field.dailyConsumptionKwh')}>
                  <NumberInput
                    value={solar.dailyConsumptionKwh}
                    min={0}
                    max={200}
                    step={0.5}
                    suffix="kWh"
                    onChange={(value) => onUpdateSolar({ dailyConsumptionKwh: value })}
                  />
                </Field>
                <Field label={t('solar.config.field.electricityPrice')}>
                  <NumberInput
                    value={solar.electricityPrice}
                    min={0}
                    max={2}
                    step={0.01}
                    suffix="€/kWh"
                    onChange={(value) => onUpdateSolar({ electricityPrice: value })}
                  />
                </Field>
                <Field label={t('solar.config.field.surplusPrice')}>
                  <NumberInput
                    value={solar.surplusPrice}
                    min={0}
                    max={2}
                    step={0.01}
                    suffix="€/kWh"
                    onChange={(value) => onUpdateSolar({ surplusPrice: value })}
                  />
                </Field>
                <Field label={t('solar.config.field.investmentEur')}>
                  <NumberInput
                    value={solar.investmentEur}
                    min={0}
                    max={1_000_000}
                    step={100}
                    suffix="€"
                    onChange={(value) => onUpdateSolar({ investmentEur: value })}
                  />
                </Field>
              </div>
              <button
                type="button"
                className="solar-optimal-tilt"
                onClick={() => onUpdateSolar({ tiltDegrees: optimalTilt })}
              >
                <Sun size={14} />
                {t('solar.config.optimalTilt', { tilt: formatNumber(optimalTilt) })}
              </button>
            </section>

            <section className="solar-config-section">
              <h3>{t('solar.config.groups')}</h3>
              {solar.extraGroups.map((group, index) => (
                <div className="solar-group" key={index}>
                  <div className="solar-group-head">
                    <strong>{t('solar.group.title', { number: index + 2 })}</strong>
                    <button
                      type="button"
                      className="solar-group-remove"
                      aria-label={t('solar.group.remove', { number: index + 2 })}
                      title={t('solar.group.remove', { number: index + 2 })}
                      onClick={() =>
                        onUpdateSolar({
                          extraGroups: solar.extraGroups.filter(
                            (_, groupIndex) => groupIndex !== index,
                          ),
                        })
                      }
                    >
                      <XCircle size={15} />
                    </button>
                  </div>
                  <div className="field-grid">
                    <Field label={t('solar.group.modulesPerString')}>
                      <NumberInput
                        value={group.modulesPerString}
                        min={1}
                        max={40}
                        step={1}
                        onChange={(value) =>
                          updateExtraGroup(index, {
                            modulesPerString: Math.round(value),
                          })
                        }
                      />
                    </Field>
                    <Field label={t('solar.group.strings')}>
                      <NumberInput
                        value={group.strings}
                        min={1}
                        max={20}
                        step={1}
                        onChange={(value) =>
                          updateExtraGroup(index, { strings: Math.round(value) })
                        }
                      />
                    </Field>
                    <Field label={t('solar.group.orientation')}>
                      <select
                        className="input"
                        value={group.orientation}
                        onChange={(event) =>
                          updateExtraGroup(index, {
                            orientation: event.target.value as SolarOrientationId,
                          })
                        }
                      >
                        {SOLAR_ORIENTATIONS.map((orientation) => (
                          <option key={orientation} value={orientation}>
                            {t(`solar.orientations.${orientation}`)}
                          </option>
                        ))}
                      </select>
                    </Field>
                    <Field label={t('solar.group.tiltDegrees')}>
                      <NumberInput
                        value={group.tiltDegrees}
                        min={0}
                        max={90}
                        step={1}
                        suffix="°"
                        onChange={(value) =>
                          updateExtraGroup(index, { tiltDegrees: value })
                        }
                      />
                    </Field>
                    <Field label={t('solar.group.shadingPercent')}>
                      <NumberInput
                        value={group.shadingPercent}
                        min={0}
                        max={100}
                        step={1}
                        suffix="%"
                        onChange={(value) =>
                          updateExtraGroup(index, { shadingPercent: value })
                        }
                      />
                    </Field>
                  </div>
                </div>
              ))}
              {solar.extraGroups.length < SOLAR_MAX_EXTRA_GROUPS ? (
                <button
                  type="button"
                  className="solar-add-group"
                  onClick={() =>
                    onUpdateSolar({
                      extraGroups: [
                        ...solar.extraGroups,
                        {
                          modulesPerString: solar.modulesPerString,
                          strings: 1,
                          orientation: solar.orientation,
                          tiltDegrees: solar.tiltDegrees,
                          shadingPercent: 0,
                        },
                      ],
                    })
                  }
                >
                  <Plus size={14} />
                  {t('solar.group.add')}
                </button>
              ) : null}
            </section>

            <section className="solar-config-section">
              <h3>{t('solar.config.cabling')}</h3>
              <div className="field-grid">
                <Field label={t('solar.config.field.dcCableSection')}>
                  <select
                    className="input"
                    value={solar.dcCableSection}
                    onChange={(event) =>
                      onUpdateSolar({
                        dcCableSection: Number(event.target.value) as Section,
                      })
                    }
                  >
                    {SOLAR_CABLE_SECTIONS.map((section) => (
                      <option key={section} value={section}>
                        {formatNumber(section)} mm²
                      </option>
                    ))}
                  </select>
                </Field>
                <Field label={t('solar.config.field.dcCableLengthM')}>
                  <NumberInput
                    value={solar.dcCableLengthM}
                    min={0.5}
                    max={500}
                    step={1}
                    suffix="m"
                    onChange={(value) => onUpdateSolar({ dcCableLengthM: value })}
                  />
                </Field>
                <Field
                  label={t('solar.config.field.dcFuseRatingA')}
                  hint={t('solar.config.field.dcFuseHint')}
                >
                  <NumberInput
                    value={solar.dcFuseRatingA}
                    min={0}
                    max={125}
                    step={1}
                    suffix="A"
                    onChange={(value) => onUpdateSolar({ dcFuseRatingA: value })}
                  />
                </Field>
                <Field label={t('solar.config.field.acCableSection')}>
                  <select
                    className="input"
                    value={solar.acCableSection}
                    onChange={(event) =>
                      onUpdateSolar({
                        acCableSection: Number(event.target.value) as Section,
                      })
                    }
                  >
                    {SOLAR_CABLE_SECTIONS.map((section) => (
                      <option key={section} value={section}>
                        {formatNumber(section)} mm²
                      </option>
                    ))}
                  </select>
                </Field>
                <Field label={t('solar.config.field.acCableLengthM')}>
                  <NumberInput
                    value={solar.acCableLengthM}
                    min={0.5}
                    max={500}
                    step={1}
                    suffix="m"
                    onChange={(value) => onUpdateSolar({ acCableLengthM: value })}
                  />
                </Field>
              </div>
            </section>

            <section className="solar-config-section">
              <h3>{t('solar.config.grid')}</h3>
              <div className="field-grid">
                <Field label={t('solar.config.field.dcIsolatorCurrentA')}>
                  <NumberInput
                    value={solar.dcIsolatorCurrentA}
                    min={0}
                    max={200}
                    step={1}
                    suffix="A"
                    onChange={(value) => onUpdateSolar({ dcIsolatorCurrentA: value })}
                  />
                </Field>
                <Field label={t('solar.config.field.dcSpdImaxKa')}>
                  <NumberInput
                    value={solar.dcSpdImaxKa}
                    min={0}
                    max={200}
                    step={1}
                    suffix="kA"
                    onChange={(value) => onUpdateSolar({ dcSpdImaxKa: value })}
                  />
                </Field>
                <Field label={t('solar.config.field.acBreakerRatingA')}>
                  <NumberInput
                    value={solar.acBreakerRatingA}
                    min={0}
                    max={200}
                    step={1}
                    suffix="A"
                    onChange={(value) => onUpdateSolar({ acBreakerRatingA: value })}
                  />
                </Field>
              </div>
              <Field label={t('solar.config.field.mode')}>
                <select
                  className="input"
                  value={solar.mode}
                  onChange={(event) =>
                    onUpdateSolar({ mode: event.target.value as SelfConsumptionMode })
                  }
                >
                  <option value="surplus">{t('solar.mode.surplus')}</option>
                  <option value="no-surplus">{t('solar.mode.noSurplus')}</option>
                </select>
              </Field>
            </section>

            <section className="solar-config-section">
              <h3>{t('solar.config.battery')}</h3>
              <div className="solar-checkboxes">
                <label className="solar-checkbox-row">
                  <input
                    type="checkbox"
                    className="checkbox"
                    checked={solar.batteryEnabled}
                    onChange={(event) =>
                      onUpdateSolar({ batteryEnabled: event.target.checked })
                    }
                  />
                  <span>{t('solar.config.field.batteryEnabled')}</span>
                </label>
              </div>
              {solar.batteryEnabled ? (
                <div className="field-grid">
                  <Field label={t('solar.config.field.batteryCapacityKwh')}>
                    <NumberInput
                      value={solar.batteryCapacityKwh}
                      min={0}
                      max={200}
                      step={0.5}
                      suffix="kWh"
                      onChange={(value) => onUpdateSolar({ batteryCapacityKwh: value })}
                    />
                  </Field>
                  <Field label={t('solar.config.field.batteryEfficiencyPercent')}>
                    <NumberInput
                      value={solar.batteryEfficiencyPercent}
                      min={10}
                      max={100}
                      step={1}
                      suffix="%"
                      onChange={(value) =>
                        onUpdateSolar({ batteryEfficiencyPercent: value })
                      }
                    />
                  </Field>
                  <Field label={t('solar.config.field.batteryCycles')}>
                    <NumberInput
                      value={solar.batteryCycles}
                      min={100}
                      max={20_000}
                      step={100}
                      onChange={(value) =>
                        onUpdateSolar({ batteryCycles: Math.round(value) })
                      }
                    />
                  </Field>
                  <Field label={t('solar.config.field.batteryInvestmentEur')}>
                    <NumberInput
                      value={solar.batteryInvestmentEur}
                      min={0}
                      max={1_000_000}
                      step={100}
                      suffix="€"
                      onChange={(value) => onUpdateSolar({ batteryInvestmentEur: value })}
                    />
                  </Field>
                </div>
              ) : null}
            </section>

            <button
              type="button"
              className="solar-disable-btn"
              onClick={() => onUpdateSolar({ enabled: false })}
            >
              <XCircle size={15} />
              {t('solar.disable')}
            </button>
          </aside>
        </div>
      )}
    </div>
  );
}
