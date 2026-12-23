import { useMemo } from 'react';
import { getMcbs } from '../domain/calc';
import { switchOf, simulateProject } from '../domain/simulation';
import type { Device, Project, SimEvent } from '../domain/types';
import { useI18n } from '../i18n';
import { deviceTitle, mcbName } from '../i18n/display';
import {
  Bolt,
  CircleCheck,
  Gauge,
  Info,
  Refresh,
  WarningTriangle,
} from './IconMCP';

interface SimulationPanelProps {
  project: Project;
  simEvents: SimEvent[];
  onToggleDevice: (deviceId: string) => void;
  onSetLoadFactor: (value: number) => void;
  onReset: () => void;
}

export function SimulationPanel({
  project,
  simEvents,
  onToggleDevice,
  onSetLoadFactor,
  onReset,
}: SimulationPanelProps) {
  const { locale, t, formatNumber, formatDate } = useI18n();
  const snapshot = useMemo(() => simulateProject(project), [project]);
  const mcbs = useMemo(() => getMcbs(project), [project]);
  const percent = Math.round(snapshot.loadFactor * 100);

  const trippedDevices = project.devices.filter((device) => switchOf(project, device.id) === 'tripped');
  const igaLabel = snapshot.hasIga
    ? snapshot.igaState === 'tripped'
      ? t('sim.igaTripped')
      : snapshot.igaState === 'off'
        ? t('sim.igaOff')
        : t('sim.energized')
    : t('sim.igaNone');

  const igaTone = !snapshot.hasIga || !snapshot.igaLive
    ? 'off'
    : snapshot.igaLoadPercent > 100
      ? 'bad'
      : snapshot.igaLoadPercent > 80
        ? 'warn'
        : 'ok';

  const deviceName = (device: Device) => deviceTitle(device, locale, t);

  return (
    <aside className="inspector-panel sim-panel" aria-label={t('sim.title')}>
      <div className="sim-panel-head">
        <div>
          <p className="panel-kicker">{t('sim.title')}</p>
          <p className="panel-subtitle">{t('sim.subtitle')}</p>
        </div>
        <span
          className={`sim-status-pill ${snapshot.igaLive ? 'live' : 'dead'}`}
          aria-live="polite"
        >
          <span className="sim-status-dot" aria-hidden="true" />
          {snapshot.igaLive ? t('sim.tagLive') : t('sim.tagDead')}
        </span>
      </div>

      <div className="inspector-scroll sim-scroll">
        <div className="sim-body">
          <div className="sim-metrics">
            <article className="sim-metric">
              <span className="sim-metric-icon sim-metric-orange" aria-hidden="true">
                <Bolt size={17} />
              </span>
              <div>
                <span className="sim-metric-label">{t('sim.totalPower')}</span>
                <strong className="sim-metric-value">
                  {formatNumber(snapshot.totalPower, { maximumFractionDigits: 0 })} W
                </strong>
              </div>
            </article>
            <article className="sim-metric">
              <span className="sim-metric-icon sim-metric-teal" aria-hidden="true">
                <Gauge size={17} />
              </span>
              <div>
                <span className="sim-metric-label">{t('sim.totalCurrent')}</span>
                <strong className="sim-metric-value">
                  {formatNumber(snapshot.totalCurrent)} A
                </strong>
              </div>
            </article>
          </div>

          <div className={`sim-iga sim-iga-${igaTone}`}>
            <div className="sim-iga-top">
              <span className="sim-iga-label">{t('sim.igaLoad')}</span>
              <strong className="sim-iga-value">
                {snapshot.igaRating
                  ? t('sim.igaValue', {
                      current: formatNumber(snapshot.totalCurrent),
                      rating: formatNumber(snapshot.igaRating),
                    })
                  : '—'}
              </strong>
            </div>
            <div className="meter meter-lg" aria-hidden="true">
              <span style={{ width: `${Math.min(100, snapshot.igaLoadPercent)}%` }} />
            </div>
            <p className="sim-iga-state">{igaLabel}</p>
          </div>

          <section className="sim-control">
            <div className="sim-control-head">
              <label className="sim-control-label" htmlFor="sim-load-factor">
                {t('sim.loadLabel')}
              </label>
              <span className="sim-control-value">{t('sim.loadValue', { percent: formatNumber(percent) })}</span>
            </div>
            <input
              id="sim-load-factor"
              className="range-input"
              type="range"
              min={50}
              max={150}
              step={5}
              value={percent}
              aria-valuetext={t('sim.loadValue', { percent: formatNumber(percent) })}
              onChange={(event) => onSetLoadFactor(Number(event.target.value) / 100)}
            />
            <div className="sim-range-ends" aria-hidden="true">
              <span>50 %</span>
              <span>100 %</span>
              <span>150 %</span>
            </div>
            <p className="sim-control-hint">{t('sim.loadHint')}</p>
          </section>

          {trippedDevices.length > 0 ? (
            <div className="sim-alert" role="alert">
              <span className="sim-alert-icon" aria-hidden="true">
                <WarningTriangle size={18} />
              </span>
              <div>
                <p className="sim-alert-title">{t('sim.alertTitle')}</p>
                <p className="sim-alert-body">{t('sim.alertBody')}</p>
                <div className="sim-trip-chips">
                  {trippedDevices.map((device) => (
                    <span key={device.id} className="sim-trip-chip">
                      {deviceName(device)}
                    </span>
                  ))}
                </div>
              </div>
            </div>
          ) : (
            <div className="sim-ok">
              <CircleCheck size={17} />
              <p>{t('sim.noTrips')}</p>
            </div>
          )}

          <div className="sim-reset-row">
            <button type="button" className="btn btn-secondary sim-reset-btn" onClick={onReset}>
              <Refresh size={16} />
              {t('sim.reset')}
            </button>
            <p className="sim-control-hint">{t('sim.resetHint')}</p>
          </div>

          <section className="sim-section">
            <h3 className="form-section-title">{t('sim.circuitsTitle')}</h3>
            {mcbs.length === 0 ? (
              <p className="empty-inline">{t('report.loads.empty')}</p>
            ) : (
              <div className="sim-circuit-list">
                {mcbs.map((mcb) => {
                  const reading = snapshot.circuits.find((item) => item.deviceId === mcb.id);
                  if (!reading) return null;
                  const stateLabel = reading.energized
                    ? t('sim.stateOn')
                    : reading.tripped
                      ? t('sim.stateTripped')
                      : reading.state === 'off'
                        ? t('sim.stateOff')
                        : t('sim.deenergized');
                  const tone = reading.tripped
                    ? 'tripped'
                    : reading.energized
                      ? reading.loadPercent > 100
                        ? 'warn'
                        : 'ok'
                      : 'off';
                  const fill = reading.energized
                    ? Math.min(100, reading.loadPercent)
                    : reading.tripped
                      ? 100
                      : 0;
                  return (
                    <button
                      key={mcb.id}
                      type="button"
                      className={`sim-circuit sim-circuit-${tone}`}
                      onClick={() => onToggleDevice(mcb.id)}
                      title={t('sim.instructions')}
                    >
                      <span className="sim-circuit-top">
                        <span className="sim-circuit-code">{mcb.code}</span>
                        <span className="sim-circuit-name">{mcbName(mcb, locale, t)}</span>
                        <span className="sim-circuit-state">{stateLabel}</span>
                      </span>
                      <span className="sim-circuit-bottom">
                        <span className="meter sim-circuit-meter" aria-hidden="true">
                          <span style={{ width: `${fill}%` }} />
                        </span>
                        <span className="sim-circuit-value">
                          {reading.energized
                            ? t('sim.circuitValue', {
                                current: formatNumber(reading.current),
                                rating: formatNumber(reading.nominalCurrent),
                              })
                            : reading.tripped
                              ? t('sim.circuitValue', {
                                  current: formatNumber(reading.potentialCurrent),
                                  rating: formatNumber(reading.nominalCurrent),
                                })
                              : '0 A'}
                        </span>
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </section>

          <section className="sim-section">
            <h3 className="form-section-title">{t('sim.eventsTitle')}</h3>
            {simEvents.length === 0 ? (
              <p className="empty-inline">{t('sim.noEvents')}</p>
            ) : (
              <ul className="sim-events">
                {simEvents.map((event) => (
                  <li key={event.id} className="sim-event">
                    <span className="sim-event-dot" aria-hidden="true" />
                    <div>
                      <p className="sim-event-text">
                        {t(`sim.events.${event.code}`, {
                          device: event.deviceLabel,
                          current: formatNumber(event.current),
                          rating: formatNumber(event.rating),
                        })}
                      </p>
                      <time className="sim-event-time">
                        {formatDate(new Date(event.time), {
                          hour: '2-digit',
                          minute: '2-digit',
                          second: '2-digit',
                        })}
                      </time>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <div className="inline-note">
            <Info size={16} />
            <p>{t('sim.instructions')}</p>
          </div>
        </div>
      </div>
    </aside>
  );
}
