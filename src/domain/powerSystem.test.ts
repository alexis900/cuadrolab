import { describe, expect, it } from 'vitest';
import { deflateSync, strToU8 } from 'fflate';
import { getRcds } from './calc';
import { analyzeProject } from './compliance';
import { parseProjectLink } from './deepLink';
import { applySettings } from './operations';
import {
  EARTH_CONTACT_VOLTAGE_LIMIT,
  POWER_SETTINGS_DEFAULTS,
  RECOMMENDED_EARTH_RESISTANCE_OHM,
  analyzeShortCircuit,
  estimateEarthResistance,
  peSectionForPhase,
} from './powerSystem';
import { parseProjectFile, serializeProject } from './serialization';
import { createProjectFromTemplate, type TemplateId } from './templates';
import { hasTranslation, translate, type Locale } from '../i18n';
import type { IgaDevice, McbDevice, Project } from './types';

const clone = <T,>(value: T): T => structuredClone(value);

function projectFrom(id: TemplateId = 'elevated'): Project {
  return createProjectFromTemplate(id, new Date('2026-01-15T10:00:00.000Z'));
}

function check(project: Project, id: string) {
  return analyzeProject(project).checks.find((item) => item.id === id);
}

function igaOf(project: Project): IgaDevice {
  const iga = project.devices.find((device): device is IgaDevice => device.type === 'iga');
  if (!iga) throw new Error('IGA missing in fixture');
  return iga;
}

function mcbs(project: Project): McbDevice[] {
  return project.devices.filter((device): device is McbDevice => device.type === 'mcb');
}

describe('protective conductors and earth electrodes', () => {
  it('selects the PE section from ITC-BT-18 table 1', () => {
    expect(peSectionForPhase(1.5)).toBe(1.5);
    expect(peSectionForPhase(2.5)).toBe(2.5);
    expect(peSectionForPhase(6)).toBe(6);
    expect(peSectionForPhase(16)).toBe(16);
    expect(peSectionForPhase(25)).toBe(16);
  });

  it('estimates vertical rod resistance and reduces it with more or longer rods', () => {
    const single = estimateEarthResistance(50, 2, 1);
    expect(single).toBeCloseTo(24.727, 2);
    const double = estimateEarthResistance(50, 2, 2);
    expect(double).toBeCloseTo(14.545, 2);
    expect(double).toBeLessThan(single);
    const longer = estimateEarthResistance(50, 4, 1);
    expect(longer).toBeLessThan(single);
    const dry = estimateEarthResistance(500, 2, 1);
    expect(dry).toBeGreaterThan(single);
    expect(estimateEarthResistance(0, 2, 1)).toBe(0);
    expect(estimateEarthResistance(-10, 2, 1)).toBe(0);
  });
});

describe('short-circuit analysis', () => {
  it('estimates source impedance and end-of-line fault currents for the template', () => {
    const project = projectFrom('elevated');
    const result = analyzeShortCircuit(project);
    expect(result.ikOriginKa).toBe(4.5);
    expect(result.ikOriginA).toBe(4500);
    expect(result.sourceImpedanceOhm).toBeCloseTo(230 / 4500, 6);
    expect(result.circuits).toHaveLength(9);
    expect(result.magneticFailures).toHaveLength(0);
    const c1 = result.circuits.find((item) => item.code === 'C1')!;
    expect(c1.ikEndKa).toBeCloseTo(436.183 / 1000, 5);
    expect(c1.magneticThresholdA).toBe(100);
    expect(c1.magneticOk).toBe(true);
    expect(result.minIkEndKa).toBeCloseTo(400.055 / 1000, 4);
  });

  it('uses a three-phase fault current for three-phase circuits', () => {
    const project = projectFrom('elevated');
    const c1 = mcbs(project).find((mcb) => mcb.code === 'C1')!;
    c1.phaseSystem = 'tri';
    const result = analyzeShortCircuit(project);
    const info = result.circuits.find((item) => item.code === 'C1')!;
    // 400 / (sqrt(3) * (Zs + L / (56 * S)))
    const expected = 400 / (Math.sqrt(3) * (230 / 4500 + 20 / (56 * 1.5)));
    expect(info.ikEndKa).toBeCloseTo(expected / 1000, 6);
    expect(info.ikEndKa).toBeGreaterThan(0.436);
  });

  it('validates IGA and MCB breaking capacity against the prospective Ik', () => {
    const project = clone(projectFrom('elevated'));
    expect(check(project, 'iga.breakingCapacity')?.status).toBe('pass');
    expect(check(project, 'shortCircuit.mcbBreaking')?.status).toBe('pass');

    project.supplyShortCircuitKa = 10;
    const iga = check(project, 'iga.breakingCapacity');
    expect(iga?.status).toBe('fail');
    expect(iga?.params).toMatchObject({ value: 6, ik: 10, minimum: 4.5 });
    const allMcbs = check(project, 'shortCircuit.mcbBreaking');
    expect(allMcbs?.status).toBe('fail');
    expect(allMcbs?.params).toMatchObject({ minBreaking: 6, ik: 10 });
    expect(allMcbs?.deviceIds).toHaveLength(9);

    for (const mcb of mcbs(project)) mcb.breakingCapacity = 10;
    igaOf(project).breakingCapacity = 10;
    expect(check(project, 'iga.breakingCapacity')?.status).toBe('pass');
    expect(check(project, 'shortCircuit.mcbBreaking')?.status).toBe('pass');

    const single = clone(projectFrom('elevated'));
    mcbs(single).find((mcb) => mcb.code === 'C1')!.breakingCapacity = 3;
    const singleCheck = check(single, 'shortCircuit.mcbBreaking');
    expect(singleCheck?.status).toBe('fail');
    expect(singleCheck?.params).toMatchObject({ circuits: ['C1'], minBreaking: 3 });
    expect(singleCheck?.params.ik).toBe(4.5);
    expect(singleCheck?.deviceIds).toHaveLength(1);
  });

  it('warns when a long circuit cannot ensure magnetic tripping', () => {
    const project = clone(projectFrom('elevated'));
    mcbs(project).find((mcb) => mcb.code === 'C1')!.length = 300;
    const result = check(project, 'shortCircuit.magneticTrip');
    expect(result?.status).toBe('warn');
    expect(result?.params.circuits).toEqual(['C1']);
    expect(result?.params.minIk).toBeCloseTo(0.03, 2);
    expect(result?.params.minThreshold).toBe(100);
    expect(result?.deviceIds).toHaveLength(1);
    expect(check(project, 'shortCircuit.mcbBreaking')?.status).toBe('pass');
  });

  it('warns when an MCB rating reaches or exceeds the IGA rating', () => {
    const project = clone(projectFrom('elevated'));
    igaOf(project).rating = 25;
    const c3 = mcbs(project).find((mcb) => mcb.code === 'C3')!;
    c3.rating = 32;
    const result = check(project, 'shortCircuit.selectivity');
    expect(result?.status).toBe('warn');
    expect(result?.params).toMatchObject({ iga: 25, maxMcb: 32, recommended: 1.6 });
    expect(result?.params.ratio).toBeCloseTo(0.78, 2);

    const ok = check(projectFrom('elevated'), 'shortCircuit.selectivity');
    expect(ok?.status).toBe('pass');
    expect(ok?.params).toMatchObject({ iga: 40, maxMcb: 25, ratio: 1.6 });
  });
});

describe('earthing checks', () => {
  it('passes the default TT installation and reports the estimated resistance', () => {
    const project = projectFrom('elevated');
    const analysis = analyzeProject(project);
    expect(analysis.counts.fail).toBe(0);
    expect(analysis.counts.warn).toBe(0);
    expect(analysis.checks).toHaveLength(35);

    const conductor = analysis.checks.find((item) => item.id === 'earthing.conductor');
    expect(conductor?.status).toBe('pass');
    expect(conductor?.params).toMatchObject({
      section: 10,
      required: 6,
      maxPhaseSection: 6,
    });

    const electrode = analysis.checks.find((item) => item.id === 'earthing.electrode');
    expect(electrode?.status).toBe('pass');
    expect(electrode?.params.resistance).toBeCloseTo(24.7, 1);
    expect(electrode?.params.recommended).toBe(RECOMMENDED_EARTH_RESISTANCE_OHM);

    const coordination = analysis.checks.find(
      (item) => item.id === 'earthing.coordination',
    );
    expect(coordination?.status).toBe('pass');
    expect(coordination?.params.sensitivity).toBe(30);
    expect(coordination?.params.voltage).toBeCloseTo(0.7, 1);
    expect(coordination?.params.limitOhm).toBe(1667);
  });

  it('fails when the main protective conductor is too small', () => {
    const project = clone(projectFrom('elevated'));
    project.earthConductorSection = 2.5;
    const result = check(project, 'earthing.conductor');
    expect(result?.status).toBe('fail');
    expect(result?.params).toMatchObject({
      section: 2.5,
      required: 6,
      maxPhaseSection: 6,
    });
  });

  it('uses the empty variant for a panel without circuits', () => {
    const result = check(projectFrom('blank'), 'earthing.conductor');
    expect(result?.status).toBe('pass');
    expect(result?.variant).toBe('Empty');
    expect(result?.params.section).toBe(10);
  });

  it('warns above 37 Ω and fails TT coordination when Ra × IΔn exceeds 50 V', () => {
    const dry = clone(projectFrom('elevated'));
    dry.earthResistivityOhmM = 500;
    const electrode = check(dry, 'earthing.electrode');
    expect(electrode?.status).toBe('warn');
    expect(electrode?.params.resistance).toBeCloseTo(247.3, 1);
    expect(check(dry, 'earthing.coordination')?.status).toBe('pass');

    dry.earthResistivityOhmM = 5000;
    const coordination = check(dry, 'earthing.coordination');
    expect(coordination?.status).toBe('fail');
    expect(coordination?.params).toMatchObject({ sensitivity: 30 });
    expect(Number(coordination?.params.voltage)).toBeGreaterThan(EARTH_CONTACT_VOLTAGE_LIMIT);
    expect(coordination?.params.limitOhm).toBe(1667);

    const rcd300 = clone(projectFrom('elevated'));
    rcd300.earthResistivityOhmM = 500;
    for (const rcd of getRcds(rcd300)) rcd.sensitivity = 300;
    const result = check(rcd300, 'earthing.coordination');
    expect(result?.status).toBe('fail');
    expect(result?.params).toMatchObject({ sensitivity: 300, limitOhm: 167 });
    expect(Number(result?.params.voltage)).toBeGreaterThan(50);
  });

  it('fails TT coordination without RCDs and skips the rod condition for TN-S', () => {
    const noRcd = clone(projectFrom('elevated'));
    noRcd.devices = noRcd.devices.filter((device) => device.type !== 'rcd');
    const result = check(noRcd, 'earthing.coordination');
    expect(result?.status).toBe('fail');
    expect(result?.variant).toBe('NoRcd');
    expect(result?.params.limitVoltage).toBe(50);

    const tn = clone(projectFrom('elevated'));
    tn.earthingScheme = 'TN-S';
    tn.earthResistivityOhmM = 5000;
    expect(check(tn, 'earthing.electrode')?.status).toBe('pass');
    expect(check(tn, 'earthing.electrode')?.variant).toBe('TN');
    expect(check(tn, 'earthing.coordination')?.status).toBe('pass');
    expect(check(tn, 'earthing.coordination')?.variant).toBe('TN');
    expect(analyzeProject(tn).status).toBe('pass');
  });

  it('has ES/EN translations for every generated short-circuit and earthing variant', () => {
    const scenarios: Project[] = [];

    scenarios.push(projectFrom('elevated'));
    scenarios.push(projectFrom('blank'));

    const overIk = clone(projectFrom('elevated'));
    overIk.supplyShortCircuitKa = 10;
    scenarios.push(overIk);

    const longRun = clone(projectFrom('elevated'));
    mcbs(longRun).find((mcb) => mcb.code === 'C1')!.length = 300;
    scenarios.push(longRun);

    const noSelectivity = clone(projectFrom('elevated'));
    igaOf(noSelectivity).rating = 25;
    mcbs(noSelectivity).find((mcb) => mcb.code === 'C3')!.rating = 32;
    scenarios.push(noSelectivity);

    const badEarth = clone(projectFrom('elevated'));
    badEarth.earthConductorSection = 2.5;
    badEarth.earthResistivityOhmM = 5000;
    scenarios.push(badEarth);

    const noRcd = clone(projectFrom('elevated'));
    noRcd.devices = noRcd.devices.filter((device) => device.type !== 'rcd');
    scenarios.push(noRcd);

    const tn = clone(projectFrom('elevated'));
    tn.earthingScheme = 'TN-S';
    tn.earthResistivityOhmM = 5000;
    scenarios.push(tn);

    const locales: Locale[] = ['es', 'en', 'pt'];
    const seen = new Set<string>();
    for (const scenario of scenarios) {
      for (const item of analyzeProject(scenario).checks) {
        for (const locale of locales) {
          const titleKey = `checks.${item.id}.title`;
          const messageKey = `checks.${item.id}.${item.status}${item.variant ?? ''}`;
          expect(hasTranslation(locale, titleKey), `${locale} ${titleKey}`).toBe(true);
          let hasMessage = hasTranslation(locale, messageKey);
          if (!hasMessage && typeof item.params.count === 'number') {
            const category = new Intl.PluralRules(locale === 'es' ? 'es-ES' : 'en-GB').select(
              item.params.count,
            );
            hasMessage = hasTranslation(locale, `${messageKey}.${category}`);
          }
          expect(hasMessage, `${locale} ${messageKey}`).toBe(true);
          seen.add(`${item.id}.${item.status}${item.variant ?? ''}`);
          const title = translate(locale, titleKey, item.params);
          const message = translate(locale, messageKey, item.params);
          expect(title, `${locale} ${titleKey}`).not.toMatch(/\{\w+\}/);
          expect(message, `${locale} ${messageKey}`).not.toMatch(/\{\w+\}/);
        }
      }
    }
    for (const key of [
      'iga.breakingCapacity.fail',
      'shortCircuit.mcbBreaking.fail',
      'shortCircuit.magneticTrip.warn',
      'shortCircuit.selectivity.warn',
      'earthing.conductor.fail',
      'earthing.conductor.passEmpty',
      'earthing.electrode.warn',
      'earthing.electrode.passTN',
      'earthing.coordination.fail',
      'earthing.coordination.failNoRcd',
      'earthing.coordination.passTN',
    ]) {
      expect(seen.has(key), key).toBe(true);
    }
  });

  it('updates the new project settings through applySettings', () => {
    const project = projectFrom('elevated');
    const result = applySettings(project, {
      supplyShortCircuitKa: 10,
      earthingScheme: 'TN-S',
      earthConductorSection: 16,
      earthResistivityOhmM: 100,
      earthRodLengthM: 3,
      earthRodCount: 2,
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.project).toMatchObject({
      supplyShortCircuitKa: 10,
      earthingScheme: 'TN-S',
      earthConductorSection: 16,
      earthResistivityOhmM: 100,
      earthRodLengthM: 3,
      earthRodCount: 2,
    });
  });
});

describe('power settings persistence and deep links', () => {
  it('defaults power settings and MCB breaking capacity for legacy projects', () => {
    const source = projectFrom('elevated');
    const raw = JSON.parse(serializeProject(source, 'Legacy')) as Record<string, unknown>;
    for (const key of [
      'supplyShortCircuitKa',
      'earthingScheme',
      'earthConductorSection',
      'earthResistivityOhmM',
      'earthRodLengthM',
      'earthRodCount',
    ]) {
      delete raw[key];
    }
    for (const device of raw.devices as Array<Record<string, unknown>>) {
      if (device.type === 'mcb') delete device.breakingCapacity;
    }
    const parsed = parseProjectFile(JSON.stringify(raw));
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.project).toMatchObject(POWER_SETTINGS_DEFAULTS);
    expect(mcbs(parsed.project).every((mcb) => mcb.breakingCapacity === 6)).toBe(true);
    const analysis = analyzeProject(parsed.project);
    expect(analysis.status).toBe('pass');
    expect(analysis.checks).toHaveLength(35);
  });

  it('sanitizes out-of-range power settings and MCB breaking capacities', () => {
    const source = projectFrom('elevated');
    const raw = JSON.parse(serializeProject(source, 'Bad')) as Record<string, unknown>;
    Object.assign(raw, {
      supplyShortCircuitKa: 999,
      earthingScheme: 'IT',
      earthConductorSection: 3,
      earthResistivityOhmM: -5,
      earthRodLengthM: 0.1,
      earthRodCount: 99,
    });
    for (const device of raw.devices as Array<Record<string, unknown>>) {
      if (device.type === 'mcb') device.breakingCapacity = 'lots';
    }
    const parsed = parseProjectFile(JSON.stringify(raw));
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.project).toMatchObject(POWER_SETTINGS_DEFAULTS);
    expect(mcbs(parsed.project).every((mcb) => mcb.breakingCapacity === 6)).toBe(true);
  });

  it('round-trips power settings and solar cabling through JSON', () => {
    const source = projectFrom('elevated-solar');
    source.supplyShortCircuitKa = 6;
    source.earthingScheme = 'TN-S';
    source.earthConductorSection = 16;
    source.earthResistivityOhmM = 120;
    source.earthRodLengthM = 3;
    source.earthRodCount = 2;
    source.solar = {
      ...source.solar,
      dcCableSection: 10,
      dcCableLengthM: 35,
      dcFuseRatingA: 20,
      acCableSection: 6,
      acCableLengthM: 22,
    };
    const parsed = parseProjectFile(serializeProject(source, 'Power'));
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.project).toMatchObject({
      supplyShortCircuitKa: 6,
      earthingScheme: 'TN-S',
      earthConductorSection: 16,
      earthResistivityOhmM: 120,
      earthRodLengthM: 3,
      earthRodCount: 2,
    });
    expect(parsed.project.solar).toMatchObject({
      dcCableSection: 10,
      dcCableLengthM: 35,
      dcFuseRatingA: 20,
      acCableSection: 6,
      acCableLengthM: 22,
    });
  });

  it('decodes legacy compact links without power settings or solar cabling', () => {
    const legacySolar = [
      1, 6, 1, 450, 49.5, 41.8, 11.4, 10.7, -0.27, -5, 3, 1000, 120, 850, 13.5,
      0, 0, 30, 14, 0, 10, 0.15, 0.06, 5000, 1, 1,
    ];
    const compact = [1, '', 'templates.elevated.name', 0, 1, 0, 0, 36, 2, 3, 1.6, 0, [], legacySolar];
    const compressed = deflateSync(strToU8(JSON.stringify(compact)), { level: 9 });
    let binary = '';
    for (const byte of compressed) binary += String.fromCharCode(byte);
    const encoded = btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    const parsed = parseProjectLink(`#project=${encoded}`);
    expect(parsed).not.toBeNull();
    if (!parsed) return;
    expect(parsed.project).toMatchObject(POWER_SETTINGS_DEFAULTS);
    expect(parsed.project.solar.enabled).toBe(true);
    expect(parsed.project.solar.dcCableSection).toBe(6);
    expect(parsed.project.solar.dcCableLengthM).toBe(20);
    expect(parsed.project.solar.dcFuseRatingA).toBe(15);
    expect(parsed.project.solar.acCableSection).toBe(4);
    expect(parsed.project.solar.acCableLengthM).toBe(15);

    const oldest = [1, '', 'templates.basic.name', 0, 0, 0, 0, 24, 2, 3, 1.6, 0, []];
    const oldestCompressed = deflateSync(strToU8(JSON.stringify(oldest)), { level: 9 });
    let oldestBinary = '';
    for (const byte of oldestCompressed) oldestBinary += String.fromCharCode(byte);
    const oldestEncoded = btoa(oldestBinary)
      .replace(/\+/g, '-')
      .replace(/\//g, '_')
      .replace(/=+$/, '');
    const oldestParsed = parseProjectLink(`#report=${oldestEncoded}`);
    expect(oldestParsed).not.toBeNull();
    if (!oldestParsed) return;
    expect(oldestParsed.target).toBe('report');
    expect(oldestParsed.project).toMatchObject(POWER_SETTINGS_DEFAULTS);
    expect(oldestParsed.project.solar.enabled).toBe(false);
  });
});
