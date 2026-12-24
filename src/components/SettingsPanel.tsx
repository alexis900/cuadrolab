import { useEffect, useRef, useState } from 'react';
import {
  EARTH_CONTACT_VOLTAGE_LIMIT,
  EARTHING_SCHEMES,
  RECOMMENDED_EARTH_RESISTANCE_OHM,
  estimateEarthResistance,
} from '../domain/powerSystem';
import { LOCATION_PROFILES, rowsForEnclosure } from '../domain/rebt';
import type {
  EarthingScheme,
  EnclosureModules,
  IkRating,
  InstallationType,
  IpRating,
  LocationProfile,
  LocationRoom,
  Project,
  ProjectSettingsPatch,
  Section,
  SettingsSection,
  SupplyLine,
  SupplySystem,
} from '../domain/types';
import { useI18n } from '../i18n';
import { projectDisplayName } from '../i18n/display';
import { Field, NumberInput } from './fields';
import { Info } from './IconMCP';
import { ENCLOSURE_OPTIONS, IK_OPTIONS, IP_OPTIONS } from '../domain/rebt';

interface SettingsPanelProps {
  project: Project;
  onUpdateSettings: (patch: ProjectSettingsPatch) => void;
  focusSection?: SettingsSection | null;
  focusNonce?: number;
}

function TextSettingField({
  label,
  value,
  maxLength,
  onCommit,
}: {
  label: string;
  value: string;
  maxLength: number;
  onCommit: (value: string) => void;
}) {
  const [draft, setDraft] = useState(value);
  useEffect(() => {
    setDraft(value);
  }, [value]);
  return (
    <Field label={label}>
      <input
        className="input"
        type="text"
        maxLength={maxLength}
        value={draft}
        onChange={(event) => setDraft(event.target.value)}
        onBlur={() => {
          const trimmed = draft.trim();
          if (trimmed !== value) onCommit(trimmed);
        }}
        onKeyDown={(event) => {
          if (event.key === 'Enter') {
            event.preventDefault();
            event.currentTarget.blur();
          }
        }}
      />
    </Field>
  );
}

const INSTALLATIONS: InstallationType[] = ['dwelling', 'commercial', 'industrial'];
const SECTIONS: Section[] = [1.5, 2.5, 4, 6, 10, 16, 25];
const ROOMS: LocationRoom[] = [
  'entrance',
  'hall',
  'kitchen',
  'living',
  'bedroom',
  'bathroom',
  'garage',
  'other',
];

export function SettingsPanel({
  project,
  onUpdateSettings,
  focusSection = null,
  focusNonce = 0,
}: SettingsPanelProps) {
  const { locale, t, formatNumber } = useI18n();
  const displayedName = projectDisplayName(project, locale, t);
  const bodyRef = useRef<HTMLDivElement>(null);
  const earthResistance = estimateEarthResistance(
    project.earthResistivityOhmM,
    project.earthRodLengthM,
    project.earthRodCount,
  );
  const [nameDraft, setNameDraft] = useState(displayedName);

  useEffect(() => {
    setNameDraft(displayedName);
  }, [project.id, displayedName]);

  useEffect(() => {
    if (!focusSection) return;
    const section = bodyRef.current?.querySelector<HTMLElement>(
      `[data-settings-section="${focusSection}"]`,
    );
    if (!section) return;
    section.scrollIntoView?.({ block: 'start', behavior: 'smooth' });
    section.querySelector<HTMLElement>('input, select, textarea, button')?.focus();
  }, [focusSection, focusNonce]);

  const isDwelling = project.installation === 'dwelling';

  const commitName = () => {
    const trimmed = nameDraft.trim();
    if (trimmed.length === 0) {
      setNameDraft(displayedName);
      return;
    }
    if (trimmed !== displayedName) onUpdateSettings({ name: trimmed });
  };

  return (
    <div className="inspector-body" ref={bodyRef}>
      <div className="inspector-intro">
        <h2>{t('inspector.noSelectionTitle')}</h2>
        <p>{t('inspector.noSelectionText')}</p>
      </div>

      <section className="form-section" data-settings-section="project">
        <h3 className="form-section-title">{t('settings.project')}</h3>
        <Field label={t('settings.name')}>
          <input
            className="input"
            type="text"
            maxLength={60}
            value={nameDraft}
            placeholder={t('settings.namePlaceholder')}
            onChange={(event) => setNameDraft(event.target.value)}
            onBlur={commitName}
            onKeyDown={(event) => {
              if (event.key === 'Enter') {
                event.preventDefault();
                event.currentTarget.blur();
              }
            }}
          />
        </Field>

        <div className="field-grid">
          <Field label={t('settings.installation')}>
            <select
              className="input"
              value={project.installation}
              onChange={(event) =>
                onUpdateSettings({ installation: event.target.value as InstallationType })
              }
            >
              {INSTALLATIONS.map((value) => (
                <option key={value} value={value}>
                  {t(`installations.${value}`)}
                </option>
              ))}
            </select>
          </Field>

          {isDwelling ? (
            <Field label={t('settings.grade')} hint={t('settings.gradeHint')}>
              <select
                className="input"
                value={project.grade}
                onChange={(event) =>
                  onUpdateSettings({ grade: event.target.value as Project['grade'] })
                }
              >
                <option value="basic">{t('grades.basic.label')}</option>
                <option value="elevated">{t('grades.elevated.label')}</option>
              </select>
            </Field>
          ) : null}

          <Field label={t('settings.system')}>
            <select
              className="input"
              value={project.system}
              onChange={(event) =>
                onUpdateSettings({ system: event.target.value as SupplySystem })
              }
            >
              <option value="mono">{t('systems.mono.short')}</option>
              <option value="tri">{t('systems.tri.short')}</option>
            </select>
          </Field>

          <Field label={t('settings.supplyLine')} hint={t('settings.supplyHint')}>
            <select
              className="input"
              value={project.supplyLine}
              onChange={(event) =>
                onUpdateSettings({ supplyLine: event.target.value as SupplyLine })
              }
            >
              <option value="overhead">{t('supply.overhead')}</option>
              <option value="underground">{t('supply.underground')}</option>
            </select>
          </Field>
        </div>
      </section>

      <section className="form-section" data-settings-section="enclosure">
        <h3 className="form-section-title">{t('settings.enclosureSection')}</h3>
        <Field label={t('settings.enclosure')}>
          <select
            className="input"
            value={project.enclosureModules}
            onChange={(event) =>
              onUpdateSettings({
                enclosureModules: Number(event.target.value) as EnclosureModules,
              })
            }
          >
            {ENCLOSURE_OPTIONS.map((modules) => (
              <option key={modules} value={modules}>
                {t('settings.enclosureOption', {
                  count: modules,
                  rows: rowsForEnclosure(modules),
                })}
              </option>
            ))}
          </select>
        </Field>

        <div className="field-grid">
          <Field label={t('settings.ip')}>
            <select
              className="input"
              value={project.ipRating}
              onChange={(event) =>
                onUpdateSettings({ ipRating: event.target.value as IpRating })
              }
            >
              {IP_OPTIONS.map((value) => (
                <option key={value} value={value}>
                  {value}
                </option>
              ))}
            </select>
          </Field>

          <Field label={t('settings.ik')}>
            <select
              className="input"
              value={project.ikRating}
              onChange={(event) =>
                onUpdateSettings({ ikRating: event.target.value as IkRating })
              }
            >
              {IK_OPTIONS.map((value) => (
                <option key={value} value={value}>
                  {value}
                </option>
              ))}
            </select>
          </Field>
        </div>
      </section>

      <section className="form-section" data-settings-section="location">
        <h3 className="form-section-title">{t('settings.locationSection')}</h3>
        <Field label={t('settings.locationProfile')} hint={t('settings.locationProfileHint')}>
          <select
            className="input"
            value={project.locationProfile}
            onChange={(event) =>
              onUpdateSettings({
                locationProfile: event.target.value as LocationProfile,
              })
            }
          >
            {LOCATION_PROFILES.map((profile) => (
              <option key={profile} value={profile}>
                {t(`profiles.${profile}`)}
              </option>
            ))}
          </select>
        </Field>
        <div className="field-grid">
          <Field
            label={t('settings.height')}
            hint={isDwelling ? t('settings.heightHintDwelling') : t('settings.heightHintLocal')}
          >
            <NumberInput
              value={project.height}
              min={0.5}
              max={3}
              step={0.1}
              suffix="m"
              onChange={(value) => onUpdateSettings({ height: value })}
            />
          </Field>

          {isDwelling ? (
            <Field label={t('settings.room')}>
              <select
                className="input"
                value={project.room}
                onChange={(event) =>
                  onUpdateSettings({ room: event.target.value as LocationRoom })
                }
              >
                {ROOMS.map((value) => (
                  <option key={value} value={value}>
                    {t(`rooms.${value}`)}
                  </option>
                ))}
              </select>
            </Field>
          ) : null}
        </div>
      </section>

      <section className="form-section" data-settings-section="protection">
        <h3 className="form-section-title">{t('settings.protectionSection')}</h3>
        <div className="field-grid">
          <Field
            label={t('settings.supplyShortCircuitKa')}
            hint={t('settings.supplyShortCircuitHint')}
          >
            <NumberInput
              value={project.supplyShortCircuitKa}
              min={0.5}
              max={50}
              step={0.5}
              suffix="kA"
              onChange={(value) => onUpdateSettings({ supplyShortCircuitKa: value })}
            />
          </Field>

          <Field
            label={t('settings.earthingScheme')}
            hint={t('settings.earthingSchemeHint')}
            className="field-wide"
          >
            <select
              className="input"
              value={project.earthingScheme}
              onChange={(event) =>
                onUpdateSettings({
                  earthingScheme: event.target.value as EarthingScheme,
                })
              }
            >
              {EARTHING_SCHEMES.map((scheme) => (
                <option key={scheme} value={scheme}>
                  {t(`earthing.${scheme.toLowerCase()}`)}
                </option>
              ))}
            </select>
          </Field>

          <Field label={t('settings.earthConductorSection')}>
            <select
              className="input"
              value={project.earthConductorSection}
              onChange={(event) =>
                onUpdateSettings({
                  earthConductorSection: Number(event.target.value) as Section,
                })
              }
            >
              {SECTIONS.map((section) => (
                <option key={section} value={section}>
                  {formatNumber(section)} mm²
                </option>
              ))}
            </select>
          </Field>
        </div>

        {project.earthingScheme === 'TT' ? (
          <div className="field-grid">
            <Field label={t('settings.earthResistivity')}>
              <NumberInput
                value={project.earthResistivityOhmM}
                min={5}
                max={5000}
                step={5}
                suffix="Ω·m"
                onChange={(value) => onUpdateSettings({ earthResistivityOhmM: value })}
              />
            </Field>
            <Field label={t('settings.earthRodLength')}>
              <NumberInput
                value={project.earthRodLengthM}
                min={0.5}
                max={10}
                step={0.5}
                suffix="m"
                onChange={(value) => onUpdateSettings({ earthRodLengthM: value })}
              />
            </Field>
            <Field label={t('settings.earthRodCount')}>
              <NumberInput
                value={project.earthRodCount}
                min={1}
                max={20}
                step={1}
                onChange={(value) =>
                  onUpdateSettings({
                    earthRodCount: Math.max(1, Math.round(value)),
                  })
                }
              />
            </Field>
            <Field label={t('settings.earthResistance')}>
              <output className="input input-static">
                {formatNumber(earthResistance, { maximumFractionDigits: 1 })} Ω
              </output>
            </Field>
          </div>
        ) : null}

        <p className="section-hint">
          {t('settings.earthHint', {
            recommended: RECOMMENDED_EARTH_RESISTANCE_OHM,
            voltage: EARTH_CONTACT_VOLTAGE_LIMIT,
          })}
        </p>
      </section>

      <section className="form-section" data-settings-section="document">
        <h3 className="form-section-title">{t('settings.documentSection')}</h3>
        <div className="field-grid">
          <TextSettingField
            label={t('settings.clientName')}
            value={project.clientName}
            maxLength={80}
            onCommit={(value) => onUpdateSettings({ clientName: value })}
          />
          <TextSettingField
            label={t('settings.installerName')}
            value={project.installerName}
            maxLength={80}
            onCommit={(value) => onUpdateSettings({ installerName: value })}
          />
          <TextSettingField
            label={t('settings.clientAddress')}
            value={project.clientAddress}
            maxLength={120}
            onCommit={(value) => onUpdateSettings({ clientAddress: value })}
          />
          <TextSettingField
            label={t('settings.installerLicense')}
            value={project.installerLicense}
            maxLength={60}
            onCommit={(value) => onUpdateSettings({ installerLicense: value })}
          />
        </div>
        <p className="section-hint">{t('settings.documentHint')}</p>
      </section>

      <section className="form-section" data-settings-section="budget">
        <h3 className="form-section-title">{t('settings.budgetSection')}</h3>
        <div className="field-grid">
          <Field label={t('settings.laborHours')}>
            <NumberInput
              value={project.laborHours}
              min={0}
              max={1000}
              step={1}
              suffix="h"
              onChange={(value) => onUpdateSettings({ laborHours: value })}
            />
          </Field>
          <Field label={t('settings.laborRate')}>
            <NumberInput
              value={project.laborRateEurPerHour}
              min={0}
              max={500}
              step={1}
              suffix="€/h"
              onChange={(value) => onUpdateSettings({ laborRateEurPerHour: value })}
            />
          </Field>
          <Field label={t('settings.marginPercent')}>
            <NumberInput
              value={project.marginPercent}
              min={0}
              max={100}
              step={1}
              suffix="%"
              onChange={(value) => onUpdateSettings({ marginPercent: value })}
            />
          </Field>
          <Field label={t('settings.vatPercent')}>
            <NumberInput
              value={project.vatPercent}
              min={0}
              max={100}
              step={1}
              suffix="%"
              onChange={(value) => onUpdateSettings({ vatPercent: value })}
            />
          </Field>
        </div>
        <p className="section-hint">{t('settings.budgetHint')}</p>
      </section>

      <div className="inline-note">
        <Info size={16} />
        <p>{t('rebt.disclaimer')}</p>
      </div>
    </div>
  );
}
