import { useMemo, type ComponentType } from 'react';
import { getMcbs, getRcds } from '../domain/calc';
import {
  LOAD_PRESETS,
  TYPICAL_LOADS,
  simulateLoads,
  type LoadPreset,
} from '../domain/loadSimulator';
import type { Project } from '../domain/types';
import { useI18n } from '../i18n';
import { mcbName } from '../i18n/display';
import {
  Bolt,
  CircleCheck,
  Gauge,
  Info,
  Sun,
  WarningTriangle,
  XCircle,
  type IconProps,
} from './IconMCP';

interface LoadSimulatorViewProps {
  project: Project;
  onSetSimulatedPower: (mcbId: string, power: number) => void;
  onSetLoadConnected: (mcbId: string, connected: boolean) => void;
  onPlugTypicalLoad: (mcbId: string, watts: number) => void;
  onApplyPreset: (preset: LoadPreset) => void;
  onGoToDesign: () => void;
}

const PRESET_ICONS: Record<LoadPreset, ComponentType<IconProps>> = {
  nominal: CircleCheck,
  peak: Bolt,
  lighting: Sun,
  off: XCircle,
};

const RING_RADIUS = 39;
const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS;

export function LoadSimulatorView({
  project,
  onSetSimulatedPower,
  onSetLoadConnected,
  onPlugTypicalLoad,
  onApplyPreset,
  onGoToDesign,
}: LoadSimulatorViewProps) {
  const { locale, t, formatNumber } = useI18n();
  const result = useMemo(() => simulateLoads(project), [project]);
  const mcbById = useMemo(
    () => new Map(getMcbs(project).map((mcb) => [mcb.id, mcb])),
    [project],
  );
  const rcdById = useMemo(
    () => new Map(getRcds(project).map((rcd) => [rcd.id, rcd])),
    [project],
  );

  const ringShare = Math.min(100, Math.max(0, result.igaUtilizationPercent)) / 100;
  const ringDash = ringShare * RING_CIRCUMFERENCE;
  const ringText = result.hasIga
    ? `${formatNumber(Math.min(999, result.igaUtilizationPercent), { maximumFractionDigits: 0 })}%`
    : '—';
  const marginNegative = result.marginCurrent !== null && result.marginCurrent < -0.001;

  return (
    <div className="loads-view">
      <header className="loads-heading">
        <div>
          <p className="board-kicker">{t('loads.kicker')}</p>
          <h1 className="board-title">{t('loads.title')}</h1>
          <p className="board-subtitle">{t('loads.subtitle')}</p>
        </div>

        {result.totalCount > 0 ? (
          <div className="load-presets" role="group" aria-label={t('loads.presetsAria')}>
            {LOAD_PRESETS.map((preset) => {
              const Icon = PRESET_ICONS[preset];
              return (
                <button
                  key={preset}
                  type="button"
                  className={`load-preset load-preset-${preset}`}
                  onClick={() => onApplyPreset(preset)}
                  title={t(`loads.preset.${preset}Hint`)}
                >
                  <Icon size={15} />
                  <span>{t(`loads.preset.${preset}`)}</span>
                </button>
              );
            })}
          </div>
        ) : null}
      </header>

      {result.totalCount === 0 ? (
        <div className="loads-empty">
          <span className="loads-empty-icon" aria-hidden="true">
            <Gauge size={28} />
          </span>
          <h2>{t('loads.emptyTitle')}</h2>
          <p>{t('loads.emptyBody')}</p>
          <button type="button" className="btn btn-primary" onClick={onGoToDesign}>
            {t('rebt.sim.goDesign')}
          </button>
        </div>
      ) : (
        <div className="loads-layout">
          <section className="loads-main" aria-label={t('loads.circuitsTitle')}>
            <div className="loads-list-head">
              <h2>{t('loads.circuitsTitle')}</h2>
              <span>
                {t('loads.circuitsMeta', {
                  active: result.activeCount,
                  total: result.totalCount,
                })}
              </span>
            </div>

            <div className="load-circuit-list">
              {result.circuits.map((reading) => {
                const mcb = mcbById.get(reading.deviceId);
                if (!mcb) return null;
                const name = mcbName(mcb, locale, t);
                const fullName = `${reading.code} · ${name}`;
                const rcd = mcb.rcdId ? rcdById.get(mcb.rcdId) : undefined;
                const tone = reading.status;
                const meterWidth =
                  tone === 'off' ? 0 : Math.min(100, reading.utilizationPercent);
                const sliderValue = Math.min(reading.setpointPower, reading.maxPower);

                return (
                  <article key={reading.deviceId} className={`load-circuit load-tone-${tone}`}>
                    <div className="load-circuit-head">
                      <span className="load-circuit-code">{reading.code}</span>
                      <span className="load-circuit-name">{name}</span>
                      <span className="load-circuit-tag">
                        {rcd ? rcd.label : t('field.rcdNone')}
                      </span>
                      <span className={`load-status load-status-${tone}`}>
                        {t(`loads.statusCircuit.${tone}`)}
                      </span>
                    </div>

                    <div className="load-circuit-body">
                      <label className="switch-control load-connect">
                        <input
                          className="switch-input"
                          type="checkbox"
                          role="switch"
                          checked={reading.connected}
                          aria-label={t('loads.connectAria', { name: fullName })}
                          onChange={(event) =>
                            onSetLoadConnected(mcb.id, event.target.checked)
                          }
                        />
                        <span className="switch-label">
                          {reading.connected ? t('loads.connected') : t('loads.disconnected')}
                        </span>
                      </label>

                      <div className="load-slider">
                        <div className="load-slider-top">
                          <span className="load-slider-title">{t('loads.powerLabel')}</span>
                          <span className="load-slider-meta">
                            {Math.abs(reading.setpointPower - mcb.power) > 0.5 ? (
                              <span className="load-slider-design">
                                {t('loads.designRef', { power: formatNumber(mcb.power) })}
                              </span>
                            ) : null}
                            <span className="load-slider-value">
                              {formatNumber(reading.setpointPower)} W
                            </span>
                          </span>
                        </div>
                        <input
                          className="range-input load-range"
                          type="range"
                          min={0}
                          max={reading.maxPower}
                          step={reading.step}
                          value={sliderValue}
                          disabled={!reading.connected}
                          aria-label={t('loads.powerAria', { name: fullName })}
                          aria-valuetext={`${formatNumber(reading.setpointPower)} W`}
                          onChange={(event) =>
                            onSetSimulatedPower(mcb.id, Number(event.target.value))
                          }
                        />
                        <div className="load-range-ends" aria-hidden="true">
                          <span>0 W</span>
                          <span>{formatNumber(reading.maxPower)} W</span>
                        </div>
                      </div>

                      <div className="load-readings">
                        <div className="load-reading">
                          <span>{t('loads.currentLabel')}</span>
                          <strong>{formatNumber(reading.current)} A</strong>
                        </div>
                        <div className="load-reading">
                          <span>{t('loads.usageLabel')}</span>
                          <strong>
                            {formatNumber(reading.utilizationPercent, {
                              maximumFractionDigits: 0,
                            })}{' '}
                            %
                          </strong>
                        </div>
                        <div className="load-reading">
                          <span>{t('loads.ratingLabel')}</span>
                          <strong>{formatNumber(reading.rating)} A</strong>
                        </div>
                      </div>
                    </div>

                    <div className="load-circuit-foot">
                      <div className="load-meter-row">
                        <span className="meter load-meter" aria-hidden="true">
                          <span style={{ width: `${meterWidth}%` }} />
                        </span>
                        <span className="load-meter-caption">
                          {formatNumber(reading.current)} A / {formatNumber(reading.rating)} A
                        </span>
                      </div>

                      <label className="load-plug">
                        <span className="load-plug-label">
                          <Bolt size={13} aria-hidden="true" />
                          {t('loads.plugLabel')}
                        </span>
                        <select
                          className="input load-plug-select"
                          value=""
                          aria-label={t('loads.plugAria', { name: fullName })}
                          onChange={(event) => {
                            const load = TYPICAL_LOADS.find((item) => item.id === event.target.value);
                            if (load) onPlugTypicalLoad(mcb.id, load.watts);
                          }}
                        >
                          <option value="">{t('loads.plugPlaceholder')}</option>
                          {TYPICAL_LOADS.map((load) => (
                            <option key={load.id} value={load.id}>
                              {t(load.nameKey, { power: formatNumber(load.watts) })}
                            </option>
                          ))}
                        </select>
                      </label>
                    </div>
                  </article>
                );
              })}
            </div>
          </section>

          <aside className="loads-side">
            <section
              className={`load-balance load-balance-${result.igaTone}${
                result.status === 'over' ? ' is-over' : ''
              }`}
              aria-label={t('loads.balanceTitle')}
            >
              <div className="load-balance-head">
                <div>
                  <p className="panel-kicker">{t('loads.balanceTitle')}</p>
                  <h2>{t('loads.igaLoad')}</h2>
                </div>
                <span className={`load-verdict-pill load-verdict-${result.status}`}>
                  {result.status === 'ok' ? (
                    <CircleCheck size={15} />
                  ) : (
                    <WarningTriangle size={15} />
                  )}
                  {t(`loads.status.${result.status}`)}
                </span>
              </div>

              <div className="load-iga-row">
                <div
                  className={`load-ring load-ring-${result.hasIga ? result.igaTone : 'off'}`}
                  aria-hidden="true"
                >
                  <svg viewBox="0 0 92 92" width="92" height="92">
                    <circle
                      className="load-ring-track"
                      cx="46"
                      cy="46"
                      r={RING_RADIUS}
                      fill="none"
                      strokeWidth="7"
                    />
                    <circle
                      className="load-ring-value"
                      cx="46"
                      cy="46"
                      r={RING_RADIUS}
                      fill="none"
                      strokeWidth="7"
                      strokeLinecap="round"
                      strokeDasharray={`${ringDash} ${RING_CIRCUMFERENCE}`}
                    />
                  </svg>
                  <span className="load-ring-text">{ringText}</span>
                </div>
                <div className="load-iga-copy">
                  <span className="load-iga-label">{t('loads.igaLoad')}</span>
                  <strong className="load-iga-value">
                    {result.hasIga && result.igaRating !== null
                      ? t('loads.igaValue', {
                          current: formatNumber(result.totalCurrent),
                          rating: formatNumber(result.igaRating),
                        })
                      : t('loads.noIga')}
                  </strong>
                  {result.hasIga ? (
                    <p className="load-iga-hint">
                      {t('loads.activeCircuits')}:{' '}
                      {t('loads.activeValue', {
                        active: result.activeCount,
                        total: result.totalCount,
                      })}
                    </p>
                  ) : null}
                </div>
              </div>

              <div className="load-metrics">
                <div>
                  <span>{t('loads.totalPower')}</span>
                  <strong>
                    {formatNumber(result.totalPower, { maximumFractionDigits: 0 })} W
                  </strong>
                </div>
                <div>
                  <span>{t('loads.totalCurrent')}</span>
                  <strong>{formatNumber(result.totalCurrent)} A</strong>
                </div>
                <div>
                  <span>{t('loads.margin')}</span>
                  <strong className={marginNegative ? 'is-negative' : ''}>
                    {result.marginCurrent !== null
                      ? `${formatNumber(result.marginCurrent)} A`
                      : '—'}
                  </strong>
                </div>
                <div>
                  <span>{t('loads.activeCircuits')}</span>
                  <strong>
                    {t('loads.activeValue', {
                      active: result.activeCount,
                      total: result.totalCount,
                    })}
                  </strong>
                </div>
              </div>
            </section>

            {result.status === 'over' ? (
              <div className="load-alert" role="alert">
                <span className="load-alert-icon" aria-hidden="true">
                  <WarningTriangle size={18} />
                </span>
                <div>
                  <p className="load-alert-title">{t('loads.verdict.overTitle')}</p>
                  {result.igaOverloaded && result.igaRating !== null ? (
                    <p className="load-alert-body">
                      {t('loads.verdict.overIga', {
                        current: formatNumber(result.totalCurrent),
                        rating: formatNumber(result.igaRating),
                      })}
                    </p>
                  ) : null}
                  {result.overloadedCircuits.length > 0 ? (
                    <p className="load-alert-body">
                      {t('loads.verdict.overCircuits', {
                        circuits: result.overloadedCircuits,
                      })}
                    </p>
                  ) : null}
                </div>
              </div>
            ) : result.hasIga ? (
              <div className="load-ok">
                <CircleCheck size={17} />
                <div>
                  <p>{t('loads.verdict.ok')}</p>
                  {result.igaTone === 'warn' ? (
                    <p className="load-ok-sub">
                      {t('loads.verdict.near', {
                        percent: formatNumber(result.igaUtilizationPercent, {
                          maximumFractionDigits: 0,
                        }),
                      })}
                    </p>
                  ) : null}
                </div>
              </div>
            ) : (
              <div className="load-ok load-ok-warn">
                <Info size={17} />
                <p>{t('loads.verdict.noIga')}</p>
              </div>
            )}

            <section className="load-rcds" aria-label={t('loads.rcdTitle')}>
              <h3 className="form-section-title">{t('loads.rcdTitle')}</h3>
              {result.rcdLoads.length === 0 ? (
                <p className="empty-inline">{t('loads.rcdNone')}</p>
              ) : (
                result.rcdLoads.map((rcd) => (
                  <div key={rcd.rcdId} className={`load-rcd load-rcd-${rcd.tone}`}>
                    <div className="load-rcd-top">
                      <span className="load-rcd-name">{rcd.label}</span>
                      <span className="load-rcd-value">
                        {t('loads.rcdValue', {
                          current: formatNumber(rcd.current),
                          rating: formatNumber(rcd.rating),
                        })}
                      </span>
                    </div>
                    <span className="meter load-meter" aria-hidden="true">
                      <span style={{ width: `${Math.min(100, rcd.utilizationPercent)}%` }} />
                    </span>
                    <div className="load-rcd-foot">
                      <span>
                        {formatNumber(rcd.utilizationPercent, { maximumFractionDigits: 0 })} %
                      </span>
                      {rcd.overloaded ? (
                        <span className="load-rcd-over">{t('loads.rcdOver')}</span>
                      ) : null}
                    </div>
                  </div>
                ))
              )}
            </section>

          </aside>
        </div>
      )}

      {result.totalCount > 0 ? (
        <div className="inline-note loads-note">
          <Info size={16} />
          <p>{t('loads.note')}</p>
        </div>
      ) : null}
    </div>
  );
}
