import { useEffect, useState, type ComponentType, type ReactNode } from 'react';
import {
  calculateCircuit,
  deviceModules,
  getMcbs,
  recommendedSection,
} from '../domain/calc';
import {
  INSULATIONS,
  INSTALLATION_METHODS,
  PHASES,
  rowsForEnclosure,
} from '../domain/rebt';
import type {
  Analysis,
  BreakerRating,
  BreakingCapacity,
  ContactorDevice,
  Curve,
  Device,
  IgaDevice,
  IgaRating,
  McbDevice,
  Project,
  RcdDevice,
  RcdSensitivity,
  RcdType,
  Section,
  SpdDevice,
  SupplySystem,
} from '../domain/types';
import { useI18n } from '../i18n';
import { deviceTitle, mcbName, typeFullLabel } from '../i18n/display';
import { Field, NumberInput } from './fields';
import {
  ArrowLeft,
  CircleCheck,
  Copy,
  DinRailBreaker,
  FuseBox,
  Info,
  RelayModule,
  ShieldCheck,
  SurgeArrester,
  Trash,
  XCircle,
  type IconProps,
} from './IconMCP';

interface DeviceInspectorProps {
  project: Project;
  analysis: Analysis;
  device: Device;
  onUpdate: (device: Device) => void;
  onMoveToRow: (deviceId: string, rail: number, slot: number) => void;
  onDuplicate: (deviceId: string) => void;
  onDelete: (deviceId: string) => void;
  onSetCircuitRcd: (mcbId: string, rcdId: string | null) => void;
  onApplyRecommendedSection: (mcbId: string) => void;
  onClose: () => void;
}

const ICONS: Record<Device['type'], ComponentType<IconProps>> = {
  iga: FuseBox,
  rcd: ShieldCheck,
  mcb: DinRailBreaker,
  spd: SurgeArrester,
  contactor: RelayModule,
};

const IGA_RATINGS: IgaRating[] = [25, 32, 40, 50, 63];
const BREAKING_CAPACITIES: BreakingCapacity[] = [3, 4.5, 6, 10];
const RCD_RATINGS: RcdDevice['rating'][] = [25, 40, 63];
const BREAKER_RATINGS: BreakerRating[] = [6, 10, 13, 16, 20, 25, 32, 40];
const SECTIONS: Section[] = [1.5, 2.5, 4, 6, 10, 16, 25];

function useDraft(value: string, key: string) {
  const [draft, setDraft] = useState(value);
  useEffect(() => {
    setDraft(value);
  }, [key, value]);
  return [draft, setDraft] as const;
}

function commitTrimmed(
  draft: string,
  current: string,
  maxLength: number,
  onCommit: (value: string) => void,
  onReset: (value: string) => void,
) {
  const trimmed = draft.trim().slice(0, maxLength);
  if (trimmed.length === 0) {
    onReset(current);
    return;
  }
  if (trimmed !== current) onCommit(trimmed);
}

interface FrameProps {
  device: Device;
  rebtSummary: string;
  onClose: () => void;
  onDuplicate: () => void;
  onDelete: () => void;
  children: ReactNode;
}

function DeviceFrame({
  device,
  rebtSummary,
  onClose,
  onDuplicate,
  onDelete,
  children,
}: FrameProps) {
  const { locale, t } = useI18n();
  const Icon = ICONS[device.type];
  const title = deviceTitle(device, locale, t);
  return (
    <>
      <div className={`device-head accent-${device.type}`}>
        <div className="device-head-top">
          <button
            type="button"
            className="icon-btn"
            onClick={onClose}
            aria-label={t('inspector.clearSelection')}
            title={t('inspector.clearSelection')}
          >
            <ArrowLeft size={18} />
          </button>
          <span className="device-head-kicker">{t('inspector.deviceKicker')}</span>
          <div className="device-head-actions">
            <button
              type="button"
              className="icon-btn"
              onClick={onDuplicate}
              aria-label={t('inspector.duplicateAria')}
              title={t('inspector.duplicateAria')}
            >
              <Copy size={17} />
            </button>
            <button
              type="button"
              className="icon-btn icon-btn-danger"
              onClick={onDelete}
              aria-label={t('inspector.deleteAria')}
              title={t('inspector.deleteAria')}
            >
              <Trash size={17} />
            </button>
          </div>
        </div>
        <div className="device-head-main">
          <span className="device-head-icon" aria-hidden="true">
            <Icon size={24} />
          </span>
          <div>
            <p className="device-head-type">{typeFullLabel(device.type, t)}</p>
            <h2 className="device-head-title">{title}</h2>
            <p className="device-head-sub">{rebtSummary}</p>
          </div>
        </div>
      </div>
      <div className="inspector-body">{children}</div>
    </>
  );
}

function PositionField({
  device,
  rows,
  onMoveToRow,
}: {
  device: Device;
  rows: number;
  onMoveToRow: (deviceId: string, rail: number, slot: number) => void;
}) {
  const { t } = useI18n();
  return (
    <section className="form-section">
      <h3 className="form-section-title">{t('inspector.section.position')}</h3>
      <Field label={t('field.row')}>
        <select
          className="input"
          value={device.rail}
          onChange={(event) => onMoveToRow(device.id, Number(event.target.value), device.slot)}
        >
          {Array.from({ length: rows }, (_, index) => (
            <option key={index} value={index}>
              {t('field.rowOption', { number: index + 1 })}
            </option>
          ))}
        </select>
      </Field>
    </section>
  );
}

/* --------------------------------------------------------------------- IGA */

function IgaForm({
  project,
  analysis,
  device,
  onUpdate,
  onMoveToRow,
}: {
  project: Project;
  analysis: Analysis;
  device: IgaDevice;
  onUpdate: (device: Device) => void;
  onMoveToRow: (deviceId: string, rail: number, slot: number) => void;
}) {
  const { t, formatNumber } = useI18n();
  const [labelDraft, setLabelDraft] = useDraft(device.label, device.id);
  const rows = rowsForEnclosure(project.enclosureModules);
  const summary = analysis.summary;
  const demand = summary.demandCurrent;
  const loadPercent = device.rating > 0 ? Math.min(100, (demand / device.rating) * 100) : 0;
  const overloaded = device.rating + 0.001 < summary.requiredIga;

  return (
    <>
      <div className="inline-note">
        <Info size={16} />
        <p>{t('inspector.igaNote')}</p>
      </div>
      <section className="form-section">
        <h3 className="form-section-title">{t('inspector.section.protection')}</h3>
        <Field label={t('field.label')}>
          <input
            className="input"
            type="text"
            maxLength={20}
            value={labelDraft}
            onChange={(event) => setLabelDraft(event.target.value)}
            onBlur={() =>
              commitTrimmed(
                labelDraft,
                device.label,
                20,
                (value) => onUpdate({ ...device, label: value }),
                setLabelDraft,
              )
            }
            onKeyDown={(event) => {
              if (event.key === 'Enter') event.currentTarget.blur();
            }}
          />
        </Field>
        <div className="field-grid">
          <Field label={t('field.rating')}>
            <select
              className="input"
              value={device.rating}
              onChange={(event) =>
                onUpdate({ ...device, rating: Number(event.target.value) as IgaRating })
              }
            >
              {IGA_RATINGS.map((value) => (
                <option key={value} value={value}>
                  {formatNumber(value)} A
                </option>
              ))}
            </select>
          </Field>
          <Field label={t('field.poles')} hint={t('inspector.polesChangeHint')}>
            <select
              className="input"
              value={device.poles}
              onChange={(event) =>
                onUpdate({ ...device, poles: Number(event.target.value) as 2 | 4 })
              }
            >
              <option value={2}>2P</option>
              <option value={4}>4P</option>
            </select>
          </Field>
          <Field label={t('field.breakingCapacity')}>
            <select
              className="input"
              value={device.breakingCapacity}
              onChange={(event) =>
                onUpdate({
                  ...device,
                  breakingCapacity: Number(event.target.value) as IgaDevice['breakingCapacity'],
                })
              }
            >
              {[3, 4.5, 6, 10].map((value) => (
                <option key={value} value={value}>
                  {formatNumber(value)} kA
                </option>
              ))}
            </select>
          </Field>
          <Field label={t('field.curve')}>
            <div className="input input-static">C</div>
          </Field>
        </div>
      </section>

      <section className="form-section">
        <h3 className="form-section-title">{t('inspector.section.summary')}</h3>
        <div className={`callout${overloaded ? ' callout-danger' : ''}`}>
          <p className="callout-text">
            {t('inspector.igaLoad', {
              demand: formatNumber(demand),
              rating: formatNumber(device.rating),
            })}
          </p>
          <div className="meter" aria-hidden="true">
            <span style={{ width: `${loadPercent}%` }} />
          </div>
        </div>
      </section>

      <PositionField device={device} rows={rows} onMoveToRow={onMoveToRow} />
    </>
  );
}

/* --------------------------------------------------------------------- RCD */

function RcdForm({
  project,
  device,
  onUpdate,
  onMoveToRow,
  onSetCircuitRcd,
}: {
  project: Project;
  device: RcdDevice;
  onUpdate: (device: Device) => void;
  onMoveToRow: (deviceId: string, rail: number, slot: number) => void;
  onSetCircuitRcd: (mcbId: string, rcdId: string | null) => void;
}) {
  const { locale, t, formatNumber } = useI18n();
  const [labelDraft, setLabelDraft] = useDraft(device.label, device.id);
  const rows = rowsForEnclosure(project.enclosureModules);
  const mcbs = getMcbs(project);
  const isDwelling = project.installation === 'dwelling';
  const assigned = mcbs.filter((mcb) => mcb.rcdId === device.id).length;
  const maxShown = isDwelling ? 5 : Math.max(mcbs.length, 1);
  const overLimit = isDwelling && assigned > 5;

  return (
    <>
      <div className="inline-note">
        <Info size={16} />
        <p>{t('inspector.rcdNote')}</p>
      </div>
      <section className="form-section">
        <h3 className="form-section-title">{t('inspector.section.protection')}</h3>
        <Field label={t('field.label')}>
          <input
            className="input"
            type="text"
            maxLength={20}
            value={labelDraft}
            onChange={(event) => setLabelDraft(event.target.value)}
            onBlur={() =>
              commitTrimmed(
                labelDraft,
                device.label,
                20,
                (value) => onUpdate({ ...device, label: value }),
                setLabelDraft,
              )
            }
            onKeyDown={(event) => {
              if (event.key === 'Enter') event.currentTarget.blur();
            }}
          />
        </Field>
        <div className="field-grid">
          <Field label={t('field.rating')}>
            <select
              className="input"
              value={device.rating}
              onChange={(event) =>
                onUpdate({ ...device, rating: Number(event.target.value) as RcdDevice['rating'] })
              }
            >
              {RCD_RATINGS.map((value) => (
                <option key={value} value={value}>
                  {formatNumber(value)} A
                </option>
              ))}
            </select>
          </Field>
          <Field label={t('field.sensitivity')}>
            <select
              className="input"
              value={device.sensitivity}
              onChange={(event) =>
                onUpdate({
                  ...device,
                  sensitivity: Number(event.target.value) as RcdSensitivity,
                })
              }
            >
              <option value={30}>30 mA</option>
              <option value={300}>300 mA</option>
            </select>
          </Field>
          <Field label={t('field.rcdType')}>
            <select
              className="input"
              value={device.rcdType}
              onChange={(event) =>
                onUpdate({ ...device, rcdType: event.target.value as RcdType })
              }
            >
              <option value="A">{t('inspector.rcdTypeOptions.a')}</option>
              <option value="AC">{t('inspector.rcdTypeOptions.ac')}</option>
              <option value="F">{t('inspector.rcdTypeOptions.f')}</option>
              <option value="B">{t('inspector.rcdTypeOptions.b')}</option>
            </select>
          </Field>
          <Field label={t('field.poles')} hint={t('inspector.polesChangeHint')}>
            <select
              className="input"
              value={device.poles}
              onChange={(event) =>
                onUpdate({ ...device, poles: Number(event.target.value) as 2 | 4 })
              }
            >
              <option value={2}>2P</option>
              <option value={4}>4P</option>
            </select>
          </Field>
        </div>
        <div className="solar-checkboxes">
          <label className="solar-checkbox-row">
            <input
              type="checkbox"
              className="checkbox"
              checked={device.selective}
              onChange={(event) => onUpdate({ ...device, selective: event.target.checked })}
            />
            <span>
              {t('field.selective')}
              <small className="field-hint">{t('field.selectiveHint')}</small>
            </span>
          </label>
          <label className="solar-checkbox-row">
            <input
              type="checkbox"
              className="checkbox"
              checked={device.dcLeakage6mA}
              onChange={(event) =>
                onUpdate({ ...device, dcLeakage6mA: event.target.checked })
              }
            />
            <span>
              {t('field.dcLeakage6mA')}
              <small className="field-hint">{t('field.dcLeakageHint')}</small>
            </span>
          </label>
        </div>
      </section>

      <section className="form-section">
        <div className="section-heading-row">
          <h3 className="form-section-title">{t('inspector.section.assignment')}</h3>
          <span className={`count-badge${overLimit ? ' is-over' : ''}`}>
            {t('inspector.assignedCount', { count: assigned, max: maxShown })}
          </span>
        </div>
        <p className="section-hint">
          {isDwelling ? t('inspector.assignedHintDwelling') : t('inspector.assignedHintLocal')}
        </p>
        {mcbs.length === 0 ? (
          <p className="empty-inline">{t('inspector.noMcbs')}</p>
        ) : (
          <div className="assign-list">
            {mcbs.map((mcb) => (
              <label className="assign-row" key={mcb.id}>
                <input
                  type="checkbox"
                  className="checkbox"
                  checked={mcb.rcdId === device.id}
                  aria-label={t('inspector.assignAria', {
                    circuit: `${mcb.code} · ${mcbName(mcb, locale, t)}`,
                    rcd: device.label,
                  })}
                  onChange={(event) =>
                    onSetCircuitRcd(mcb.id, event.target.checked ? device.id : null)
                  }
                />
                <span className="assign-code">{mcb.code}</span>
                <span className="assign-name">{mcbName(mcb, locale, t)}</span>
                <span className="assign-rating">{formatNumber(mcb.rating)} A</span>
              </label>
            ))}
          </div>
        )}
      </section>

      <PositionField device={device} rows={rows} onMoveToRow={onMoveToRow} />
    </>
  );
}

/* --------------------------------------------------------------------- MCB */

function McbForm({
  project,
  device,
  onUpdate,
  onMoveToRow,
  onApplyRecommendedSection,
}: {
  project: Project;
  device: McbDevice;
  onUpdate: (device: Device) => void;
  onMoveToRow: (deviceId: string, rail: number, slot: number) => void;
  onApplyRecommendedSection: (mcbId: string) => void;
}) {
  const { locale, t, formatNumber } = useI18n();
  const currentName = mcbName(device, locale, t);
  const [nameDraft, setNameDraft] = useDraft(currentName, device.id);
  const [codeDraft, setCodeDraft] = useDraft(device.code, device.id);
  const rows = rowsForEnclosure(project.enclosureModules);
  const rcds = project.devices.filter((item): item is RcdDevice => item.type === 'rcd');
  const calc = calculateCircuit(device);
  const recommended = recommendedSection(device);
  const ibOk = calc.current <= device.rating + 0.001;
  const izOk = device.rating <= calc.ampacity + 0.001;
  const dropOk = calc.dropPercent <= calc.dropLimitPercent + 0.001;

  const commitName = () => {
    const trimmed = nameDraft.trim().slice(0, 60);
    if (trimmed.length === 0) {
      setNameDraft(currentName);
      return;
    }
    if (trimmed !== currentName) {
      onUpdate({ ...device, name: trimmed, nameKey: undefined });
    }
  };

  const commitCode = () => {
    commitTrimmed(
      codeDraft,
      device.code,
      6,
      (value) => onUpdate({ ...device, code: value.toUpperCase() }),
      (reset) => setCodeDraft(reset.toUpperCase()),
    );
  };

  return (
    <>
      <section className="form-section">
        <h3 className="form-section-title">{t('inspector.section.circuit')}</h3>
        <div className="field-grid">
          <Field label={t('field.code')}>
            <input
              className="input input-mono"
              type="text"
              maxLength={6}
              value={codeDraft}
              onChange={(event) => setCodeDraft(event.target.value.toUpperCase())}
              onBlur={commitCode}
              onKeyDown={(event) => {
                if (event.key === 'Enter') event.currentTarget.blur();
              }}
            />
          </Field>
          <Field label={t('field.phaseSystem')} hint={t('inspector.polesChangeHint')}>
            <select
              className="input"
              value={device.phaseSystem}
              onChange={(event) =>
                onUpdate({
                  ...device,
                  phaseSystem: event.target.value as SupplySystem,
                })
              }
            >
              <option value="mono">{t('systems.mono.short')}</option>
              <option value="tri">{t('systems.tri.short')}</option>
            </select>
          </Field>
        </div>
        <Field label={t('field.name')}>
          <input
            className="input"
            type="text"
            maxLength={60}
            value={nameDraft}
            placeholder={t('field.namePlaceholder')}
            onChange={(event) => setNameDraft(event.target.value)}
            onBlur={commitName}
            onKeyDown={(event) => {
              if (event.key === 'Enter') event.currentTarget.blur();
            }}
          />
        </Field>
        <div className="field-grid">
          <Field label={t('field.use')}>
            <select
              className="input"
              value={device.use}
              onChange={(event) =>
                onUpdate({ ...device, use: event.target.value as McbDevice['use'] })
              }
            >
              <option value="lighting">{t('field.useLighting')}</option>
              <option value="other">{t('field.useOther')}</option>
            </select>
          </Field>
          <Field label={t('field.rcd')}>
            <select
              className="input"
              value={device.rcdId ?? ''}
              onChange={(event) =>
                onUpdate({ ...device, rcdId: event.target.value === '' ? null : event.target.value })
              }
            >
              <option value="">{t('field.rcdNone')}</option>
              {rcds.map((rcd) => (
                <option key={rcd.id} value={rcd.id}>
                  {rcd.label} · {formatNumber(rcd.rating)} A · {rcd.sensitivity} mA
                </option>
              ))}
            </select>
          </Field>
        </div>
      </section>

      <section className="form-section">
        <h3 className="form-section-title">{t('inspector.section.protection')}</h3>
        <div className="field-grid">
          <Field label={t('field.rating')}>
            <select
              className="input"
              value={device.rating}
              onChange={(event) =>
                onUpdate({ ...device, rating: Number(event.target.value) as BreakerRating })
              }
            >
              {BREAKER_RATINGS.map((value) => (
                <option key={value} value={value}>
                  {formatNumber(value)} A
                </option>
              ))}
            </select>
          </Field>
          <Field label={t('field.curve')}>
            <select
              className="input"
              value={device.curve}
              onChange={(event) =>
                onUpdate({ ...device, curve: event.target.value as Curve })
              }
            >
              <option value="B">B</option>
              <option value="C">C</option>
              <option value="D">D</option>
            </select>
          </Field>
          <Field label={t('field.breakingCapacity')}>
            <select
              className="input"
              value={device.breakingCapacity}
              onChange={(event) =>
                onUpdate({
                  ...device,
                  breakingCapacity: Number(event.target.value) as BreakingCapacity,
                })
              }
            >
              {BREAKING_CAPACITIES.map((value) => (
                <option key={value} value={value}>
                  {formatNumber(value)} kA
                </option>
              ))}
            </select>
          </Field>
          <Field label={t('field.motorStart')} hint={t('field.motorStartHint')}>
            <NumberInput
              value={device.motorStartFactor}
              min={1}
              max={8}
              step={0.5}
              onChange={(value) => onUpdate({ ...device, motorStartFactor: value })}
            />
          </Field>
        </div>
      </section>

      <section className="form-section">
        <h3 className="form-section-title">{t('inspector.section.cable')}</h3>
        <div className="field-grid">
          <Field label={t('field.section')}>
            <select
              className="input"
              value={device.section}
              onChange={(event) =>
                onUpdate({ ...device, section: Number(event.target.value) as Section })
              }
            >
              {SECTIONS.map((value) => (
                <option key={value} value={value}>
                  {formatNumber(value)} mm²
                </option>
              ))}
            </select>
          </Field>
          <Field label={t('field.length')}>
            <NumberInput
              value={device.length}
              min={0.5}
              max={500}
              step={1}
              suffix="m"
              onChange={(value) => onUpdate({ ...device, length: value })}
            />
          </Field>
          <Field label={t('field.power')}>
            <NumberInput
              value={device.power}
              min={0}
              max={50000}
              step={50}
              suffix="W"
              onChange={(value) => onUpdate({ ...device, power: value })}
            />
          </Field>
          <Field label={t('field.cosPhi')}>
            <NumberInput
              value={device.cosPhi}
              min={0.5}
              max={1}
              step={0.05}
              onChange={(value) => onUpdate({ ...device, cosPhi: value })}
            />
          </Field>
          <Field label={t('field.installationMethod')}>
            <select
              className="input"
              value={device.installationMethod}
              onChange={(event) =>
                onUpdate({
                  ...device,
                  installationMethod: event.target
                    .value as McbDevice['installationMethod'],
                })
              }
            >
              {INSTALLATION_METHODS.map((method) => (
                <option key={method} value={method}>
                  {method}
                </option>
              ))}
            </select>
          </Field>
          <Field label={t('field.insulation')}>
            <select
              className="input"
              value={device.insulation}
              onChange={(event) =>
                onUpdate({
                  ...device,
                  insulation: event.target.value as McbDevice['insulation'],
                })
              }
            >
              {INSULATIONS.map((insulation) => (
                <option key={insulation} value={insulation}>
                  {insulation}
                </option>
              ))}
            </select>
          </Field>
          <Field label={t('field.grouping')}>
            <NumberInput
              value={device.grouping}
              min={1}
              max={6}
              step={1}
              onChange={(value) =>
                onUpdate({ ...device, grouping: Math.round(value) })
              }
            />
          </Field>
          <Field label={t('field.ambientTemp')}>
            <NumberInput
              value={device.ambientTempC}
              min={10}
              max={60}
              step={1}
              suffix="°C"
              onChange={(value) => onUpdate({ ...device, ambientTempC: value })}
            />
          </Field>
          {project.system === 'tri' && device.phaseSystem === 'mono' ? (
            <Field label={t('field.phase')}>
              <select
                className="input"
                value={device.phase}
                onChange={(event) =>
                  onUpdate({ ...device, phase: event.target.value as McbDevice['phase'] })
                }
              >
                {PHASES.map((phase) => (
                  <option key={phase} value={phase}>
                    {phase}
                  </option>
                ))}
              </select>
            </Field>
          ) : null}
        </div>
        <div className="recommended-section-row">
          {!recommended ? (
            <span className="field-hint">{t('inspector.recommendedSectionNone')}</span>
          ) : recommended.changed ? (
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => onApplyRecommendedSection(device.id)}
            >
              {t('inspector.useRecommendedSection', {
                section: formatNumber(recommended.section),
              })}
            </button>
          ) : (
            <span className="field-hint">
              {t('inspector.recommendedSectionCurrent', {
                section: formatNumber(recommended.section),
              })}
            </span>
          )}
        </div>
      </section>

      <section className="form-section">
        <h3 className="form-section-title">{t('inspector.section.summary')}</h3>
        <div className="calc-grid">
          <div className={`calc-tile${ibOk ? ' ok' : ' bad'}`}>
            <div className="calc-tile-head">
              <span className="calc-label">{t('calc.ib')}</span>
              {ibOk ? <CircleCheck size={15} /> : <XCircle size={15} />}
            </div>
            <strong className="calc-value">{formatNumber(calc.current)} A</strong>
            <span className="calc-hint">{t('calc.ibHint')}</span>
            <span className="calc-state">{ibOk ? t('calc.ok') : t('calc.fail')}</span>
          </div>
          <div className={`calc-tile${izOk ? ' ok' : ' bad'}`}>
            <div className="calc-tile-head">
              <span className="calc-label">{t('calc.iz')}</span>
              {izOk ? <CircleCheck size={15} /> : <XCircle size={15} />}
            </div>
            <strong className="calc-value">{formatNumber(calc.ampacity)} A</strong>
            <span className="calc-hint">{t('calc.izHint')}</span>
            <span className="calc-state">{izOk ? t('calc.ok') : t('calc.fail')}</span>
          </div>
          <div className={`calc-tile calc-tile-wide${dropOk ? ' ok' : ' bad'}`}>
            <div className="calc-tile-head">
              <span className="calc-label">{t('calc.drop')}</span>
              {dropOk ? <CircleCheck size={15} /> : <XCircle size={15} />}
            </div>
            <strong className="calc-value">
              {t('calc.dropValue', {
                drop: formatNumber(calc.dropPercent),
                volts: formatNumber(calc.dropVolts),
              })}
            </strong>
            <span className="calc-hint">
              {t('calc.dropHint', { limit: formatNumber(calc.dropLimitPercent) })}
            </span>
            <span className="calc-state">{dropOk ? t('calc.ok') : t('calc.fail')}</span>
          </div>
        </div>
        <p className="calc-note">{t('calc.assumptions')}</p>
      </section>

      <PositionField device={device} rows={rows} onMoveToRow={onMoveToRow} />
    </>
  );
}

/* --------------------------------------------------------------------- SPD */

function SpdForm({
  project,
  device,
  onUpdate,
  onMoveToRow,
}: {
  project: Project;
  device: SpdDevice;
  onUpdate: (device: Device) => void;
  onMoveToRow: (deviceId: string, rail: number, slot: number) => void;
}) {
  const { t, formatNumber } = useI18n();
  const [labelDraft, setLabelDraft] = useDraft(device.label, device.id);
  const rows = rowsForEnclosure(project.enclosureModules);
  return (
    <>
      <div className="inline-note">
        <Info size={16} />
        <p>{t('inspector.spdNote')}</p>
      </div>
      <section className="form-section">
        <h3 className="form-section-title">{t('inspector.section.spd')}</h3>
        <div className="field-grid">
          <Field label={t('field.label')}>
            <input
              className="input"
              type="text"
              maxLength={20}
              value={labelDraft}
              onChange={(event) => setLabelDraft(event.target.value)}
              onBlur={() =>
                commitTrimmed(
                  labelDraft,
                  device.label,
                  20,
                  (value) => onUpdate({ ...device, label: value }),
                  setLabelDraft,
                )
              }
              onKeyDown={(event) => {
                if (event.key === 'Enter') event.currentTarget.blur();
              }}
            />
          </Field>
          <Field label={t('field.poles')} hint={t('inspector.polesChangeHint')}>
            <select
              className="input"
              value={device.poles}
              onChange={(event) =>
                onUpdate({ ...device, poles: Number(event.target.value) as 2 | 4 })
              }
            >
              <option value={2}>2P</option>
              <option value={4}>4P</option>
            </select>
          </Field>
        </div>
        <Field label={t('field.spdType')}>
          <select
            className="input"
            value={device.spdType}
            onChange={(event) =>
              onUpdate({
                ...device,
                spdType: Number(event.target.value) as SpdDevice['spdType'],
              })
            }
          >
            <option value={1}>{t('spd.type1')}</option>
            <option value={2}>{t('spd.type2')}</option>
            <option value={3}>{t('spd.type3')}</option>
          </select>
        </Field>
        <div className="field-grid">
          <Field label={t('field.uc')}>
            <select
              className="input"
              value={device.uc}
              onChange={(event) =>
                onUpdate({ ...device, uc: Number(event.target.value) as SpdDevice['uc'] })
              }
            >
              <option value={275}>275 V</option>
              <option value={320}>320 V</option>
            </select>
          </Field>
          <Field label={t('field.up')}>
            <select
              className="input"
              value={device.up}
              onChange={(event) =>
                onUpdate({ ...device, up: Number(event.target.value) as SpdDevice['up'] })
              }
            >
              <option value={1.5}>{formatNumber(1.5)} kV</option>
              <option value={2.5}>{formatNumber(2.5)} kV</option>
            </select>
          </Field>
          <Field label={t('field.imax')}>
            <select
              className="input"
              value={device.imax}
              onChange={(event) =>
                onUpdate({ ...device, imax: Number(event.target.value) as SpdDevice['imax'] })
              }
            >
              {[20, 40, 65].map((value) => (
                <option key={value} value={value}>
                  {formatNumber(value)} kA
                </option>
              ))}
            </select>
          </Field>
        </div>
      </section>
      <PositionField device={device} rows={rows} onMoveToRow={onMoveToRow} />
    </>
  );
}

/* --------------------------------------------------------------- Contactor */

function ContactorForm({
  project,
  device,
  onUpdate,
  onMoveToRow,
}: {
  project: Project;
  device: ContactorDevice;
  onUpdate: (device: Device) => void;
  onMoveToRow: (deviceId: string, rail: number, slot: number) => void;
}) {
  const { t, formatNumber } = useI18n();
  const [labelDraft, setLabelDraft] = useDraft(device.label, device.id);
  const rows = rowsForEnclosure(project.enclosureModules);
  return (
    <>
      <div className="inline-note">
        <Info size={16} />
        <p>{t('inspector.contactorNote')}</p>
      </div>
      <section className="form-section">
        <h3 className="form-section-title">{t('inspector.section.contactor')}</h3>
        <Field label={t('field.label')}>
          <input
            className="input"
            type="text"
            maxLength={20}
            value={labelDraft}
            onChange={(event) => setLabelDraft(event.target.value)}
            onBlur={() =>
              commitTrimmed(
                labelDraft,
                device.label,
                20,
                (value) => onUpdate({ ...device, label: value }),
                setLabelDraft,
              )
            }
            onKeyDown={(event) => {
              if (event.key === 'Enter') event.currentTarget.blur();
            }}
          />
        </Field>
        <div className="field-grid">
          <Field label={t('field.rating')}>
            <select
              className="input"
              value={device.rating}
              onChange={(event) =>
                onUpdate({
                  ...device,
                  rating: Number(event.target.value) as ContactorDevice['rating'],
                })
              }
            >
              {[25, 40, 63].map((value) => (
                <option key={value} value={value}>
                  {formatNumber(value)} A
                </option>
              ))}
            </select>
          </Field>
          <Field label={t('field.poles')} hint={t('inspector.polesChangeHint')}>
            <select
              className="input"
              value={device.poles}
              onChange={(event) =>
                onUpdate({ ...device, poles: Number(event.target.value) as 2 | 4 })
              }
            >
              <option value={2}>2P</option>
              <option value={4}>4P</option>
            </select>
          </Field>
        </div>
        <Field label={t('field.coil')}>
          <div className="input input-static">230 V</div>
        </Field>
      </section>
      <PositionField device={device} rows={rows} onMoveToRow={onMoveToRow} />
    </>
  );
}

/* ---------------------------------------------------------------- Wrapper */

export function DeviceInspector({
  project,
  analysis,
  device,
  onUpdate,
  onMoveToRow,
  onDuplicate,
  onDelete,
  onSetCircuitRcd,
  onApplyRecommendedSection,
  onClose,
}: DeviceInspectorProps) {
  const { t, formatNumber } = useI18n();
  const modules = deviceModules(device);

  let summaryText = '';
  switch (device.type) {
    case 'iga':
      summaryText = `${formatNumber(device.rating)} A · ${device.poles}P · ${formatNumber(device.breakingCapacity)} kA · ${modules} M`;
      break;
    case 'rcd':
      summaryText = `${formatNumber(device.rating)} A · ${device.sensitivity} mA · ${device.rcdType}${device.selective ? ' S' : ''}${device.dcLeakage6mA ? ' 6mA' : ''} · ${device.poles}P · ${modules} M`;
      break;
    case 'mcb':
      summaryText = `${t('deviceTypes.mcb')} · ${formatNumber(device.rating)} A · ${device.curve} · ${formatNumber(device.section)} mm² · ${device.phaseSystem === 'tri' ? '4P' : '2P'}`;
      break;
    case 'spd':
      summaryText = `${t(`spd.type${device.spdType}`)} · ${device.poles}P · ${modules} M`;
      break;
    case 'contactor':
      summaryText = `${formatNumber(device.rating)} A · ${device.poles}P · ${modules} M`;
      break;
  }

  return (
    <DeviceFrame
      device={device}
      rebtSummary={summaryText}
      onClose={onClose}
      onDuplicate={() => onDuplicate(device.id)}
      onDelete={() => onDelete(device.id)}
    >
      {device.type === 'iga' ? (
        <IgaForm
          project={project}
          analysis={analysis}
          device={device}
          onUpdate={onUpdate}
          onMoveToRow={onMoveToRow}
        />
      ) : null}
      {device.type === 'rcd' ? (
        <RcdForm
          project={project}
          device={device}
          onUpdate={onUpdate}
          onMoveToRow={onMoveToRow}
          onSetCircuitRcd={onSetCircuitRcd}
        />
      ) : null}
      {device.type === 'mcb' ? (
        <McbForm
          project={project}
          device={device}
          onUpdate={onUpdate}
          onMoveToRow={onMoveToRow}
          onApplyRecommendedSection={onApplyRecommendedSection}
        />
      ) : null}
      {device.type === 'spd' ? (
        <SpdForm
          project={project}
          device={device}
          onUpdate={onUpdate}
          onMoveToRow={onMoveToRow}
        />
      ) : null}
      {device.type === 'contactor' ? (
        <ContactorForm
          project={project}
          device={device}
          onUpdate={onUpdate}
          onMoveToRow={onMoveToRow}
        />
      ) : null}
    </DeviceFrame>
  );
}
