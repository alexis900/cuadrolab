import { describe, expect, it } from 'vitest';
import {
  ampacityFor,
  circuitCurrent,
  deviceModules,
  demandCurrent,
  totalPower,
  voltageDrop,
} from './calc';
import { analyzeProject, deviceIssues } from './compliance';
import { createProjectFromTemplate, TEMPLATES, type TemplateId } from './templates';
import type { IgaDevice, McbDevice, Project, RcdDevice } from './types';

const clone = <T,>(value: T): T => structuredClone(value);

function projectFrom(id: TemplateId): Project {
  return createProjectFromTemplate(id, new Date('2026-01-15T10:00:00.000Z'));
}

function mcbs(project: Project): McbDevice[] {
  return project.devices.filter((device): device is McbDevice => device.type === 'mcb');
}

function rcds(project: Project): RcdDevice[] {
  return project.devices.filter((device): device is RcdDevice => device.type === 'rcd');
}

function igaOf(project: Project): IgaDevice {
  const iga = project.devices.find((device): device is IgaDevice => device.type === 'iga');
  if (!iga) throw new Error('IGA missing in fixture');
  return iga;
}

function check(project: Project, id: string) {
  return analyzeProject(project).checks.find((item) => item.id === id);
}

describe('circuit calculations', () => {
  it('computes modular widths from poles and phase system', () => {
    const project = projectFrom('elevated');
    const iga = igaOf(project);
    expect(deviceModules(iga)).toBe(2);
    expect(deviceModules({ ...iga, poles: 4 })).toBe(4);
    expect(deviceModules(mcbs(project)[0]!)).toBe(2);
    expect(deviceModules({ ...mcbs(project)[0]!, phaseSystem: 'tri' })).toBe(4);
  });

  it('calculates single-phase and three-phase design current', () => {
    expect(circuitCurrent({ power: 2300, cosPhi: 1, phaseSystem: 'mono' })).toBeCloseTo(10, 6);
    expect(circuitCurrent({ power: 2300, cosPhi: 0.8, phaseSystem: 'mono' })).toBeCloseTo(12.5, 6);
    expect(circuitCurrent({ power: 6928.2, cosPhi: 1, phaseSystem: 'tri' })).toBeCloseTo(10, 2);
  });

  it('uses the ITC-BT-19 B1 PVC ampacity table', () => {
    expect(ampacityFor(1.5, 'mono')).toBe(15);
    expect(ampacityFor(2.5, 'mono')).toBe(21);
    expect(ampacityFor(6, 'mono')).toBe(36);
    expect(ampacityFor(6, 'tri')).toBe(31);
  });

  it('calculates voltage drop and applies 3 % / 5 % limits', () => {
    const base = {
      power: 2600,
      cosPhi: 1,
      phaseSystem: 'mono' as const,
      section: 6 as const,
      length: 14,
    };
    const drop = voltageDrop({ ...base, use: 'other' });
    expect(drop.limitPercent).toBe(5);
    expect(drop.volts).toBeCloseTo(0.942, 3);
    expect(drop.percent).toBeCloseTo(0.41, 2);
    expect(voltageDrop({ ...base, use: 'lighting' }).limitPercent).toBe(3);

    const threePhase = voltageDrop({
      power: 6928.2,
      cosPhi: 1,
      phaseSystem: 'tri',
      section: 2.5,
      length: 20,
      use: 'other',
    });
    // sqrt(3) * L * I / (gamma * S) / 400
    expect(threePhase.percent).toBeCloseTo(0.6186, 3);
  });

  it('sums load forecast and demand current', () => {
    const elevated = projectFrom('elevated');
    expect(totalPower(elevated)).toBe(9200);
    expect(demandCurrent(elevated)).toBeCloseTo(40, 6);
    expect(totalPower(projectFrom('basic'))).toBe(5750);
  });
});

describe('REBT compliance engine', () => {
  it.each(['elevated', 'basic', 'commercial'] as const)(
    'the %s template is fully compliant',
    (templateId) => {
      const analysis = analyzeProject(projectFrom(templateId));
      expect(analysis.counts.fail).toBe(0);
      expect(analysis.counts.warn).toBe(0);
      expect(analysis.status).toBe('pass');
      expect(analysis.score).toBe(100);
    },
  );

  it('flags an empty panel with clear non-compliances', () => {
    const analysis = analyzeProject(projectFrom('blank'));
    expect(analysis.status).toBe('fail');
    const failed = analysis.checks.filter((item) => item.status === 'fail').map((item) => item.id);
    expect(failed).toEqual(
      expect.arrayContaining([
        'iga.present',
        'rcd.present',
        'spd.required',
        'circuits.present',
        'dwelling.circuits',
        'dwelling.power',
      ]),
    );
  });

  it('detects missing RCDs and uncovered circuits', () => {
    const project = clone(projectFrom('elevated'));
    project.devices = project.devices.filter((device) => device.type !== 'rcd');
    const analysis = analyzeProject(project);
    expect(check(project, 'rcd.present')?.status).toBe('fail');
    expect(check(project, 'rcd.coverage')?.status).toBe('fail');
    expect(check(project, 'rcd.coverage')?.params.circuits).toEqual([
      'C1',
      'C2',
      'C3',
      'C4',
      'C5',
      'C8',
      'C9',
      'C10',
      'C11',
    ]);
    expect(analysis.status).toBe('fail');
  });

  it('limits each RCD to five circuits in dwellings', () => {
    const project = clone(projectFrom('elevated'));
    const rcd2 = rcds(project).find((rcd) => rcd.label === 'ID 2')!;
    // ID 2 starts with four circuits (C8–C11). Moving one gives 5 (still valid)…
    mcbs(project).find((mcb) => mcb.code === 'C5')!.rcdId = rcd2.id;
    expect(check(project, 'rcd.maxCircuits')?.status).toBe('pass');
    // …moving a second one exceeds the maximum of five per RCD.
    mcbs(project).find((mcb) => mcb.code === 'C4')!.rcdId = rcd2.id;
    const result = check(project, 'rcd.maxCircuits');
    expect(result?.status).toBe('fail');
    expect(result?.params.rcds).toEqual([`${rcd2.label}: 6`]);
  });

  it('fails load current when Ib exceeds the MCB rating', () => {
    const project = clone(projectFrom('elevated'));
    mcbs(project).find((mcb) => mcb.code === 'C1')!.power = 3000;
    const result = check(project, 'circuits.loadCurrent');
    expect(result?.status).toBe('fail');
    expect(result?.params.circuits).toEqual(['C1']);
  });

  it('fails cable protection when In exceeds Iz', () => {
    const project = clone(projectFrom('elevated'));
    const c2 = mcbs(project).find((mcb) => mcb.code === 'C2')!;
    c2.section = 1.5; // Iz = 15 A < In = 16 A
    const result = check(project, 'circuits.ampacity');
    expect(result?.status).toBe('fail');
    expect(result?.params.circuits).toEqual(['C2']);
    expect(check(project, 'circuits.minSection')?.status).toBe('fail');
  });

  it('fails voltage drop above 3 % for lighting and 5 % for other uses', () => {
    const project = clone(projectFrom('elevated'));
    const c1 = mcbs(project).find((mcb) => mcb.code === 'C1')!;
    c1.length = 200;
    const lighting = check(project, 'circuits.voltageDrop');
    expect(lighting?.status).toBe('fail');
    expect(lighting?.params.circuits).toEqual(['C1']);

    const project2 = clone(projectFrom('elevated'));
    const c2 = mcbs(project2).find((mcb) => mcb.code === 'C2')!;
    c2.length = 200; // 16 A circuit with 2.5 mm², 1100 W → over 5 %
    expect(check(project2, 'circuits.voltageDrop')?.status).toBe('fail');
  });

  it('checks standard dwelling ratings and sections from ITC-BT-25', () => {
    const project = clone(projectFrom('elevated'));
    const c1 = mcbs(project).find((mcb) => mcb.code === 'C1')!;
    c1.rating = 16;
    c1.section = 1.5;
    expect(check(project, 'circuits.standardRating')?.status).toBe('fail');
    expect(check(project, 'circuits.standardRating')?.params.circuits).toEqual(['C1']);
    expect(check(project, 'circuits.ampacity')?.status).toBe('fail');

    const c4 = mcbs(project).find((mcb) => mcb.code === 'C4')!;
    c4.section = 2.5;
    expect(check(project, 'circuits.minSection')?.status).toBe('fail');
    expect(check(project, 'circuits.minSection')?.params.circuits).toEqual(['C4']);
  });

  it('checks IGA rating against dwelling minimum and demand current', () => {
    const project = clone(projectFrom('elevated'));
    igaOf(project).rating = 32;
    const result = check(project, 'iga.rating');
    expect(result?.status).toBe('fail');
    expect(result?.params.required).toBeCloseTo(40, 5);

    const basic = clone(projectFrom('basic'));
    igaOf(basic).rating = 25;
    expect(check(basic, 'iga.rating')?.status).toBe('pass');

    const basicLow = clone(projectFrom('basic'));
    basicLow.grade = 'elevated';
    expect(check(basicLow, 'iga.rating')?.status).toBe('fail');
    expect(check(basicLow, 'dwelling.power')?.status).toBe('fail');
  });

  it('checks IGA breaking capacity', () => {
    const project = clone(projectFrom('elevated'));
    igaOf(project).breakingCapacity = 3;
    expect(check(project, 'iga.breakingCapacity')?.status).toBe('fail');
  });

  it('checks RCD sensitivity, rated current and type', () => {
    const project = clone(projectFrom('elevated'));
    for (const rcd of rcds(project)) {
      rcd.sensitivity = 300;
      rcd.rating = 25;
      rcd.rcdType = 'AC';
    }
    expect(check(project, 'rcd.sensitivity')?.status).toBe('fail');
    expect(check(project, 'rcd.rating')?.status).toBe('fail');
    expect(check(project, 'rcd.type')?.status).toBe('warn');

    const commercial = clone(projectFrom('commercial'));
    for (const rcd of rcds(commercial)) rcd.sensitivity = 300;
    const localSensitivity = check(commercial, 'rcd.sensitivity');
    expect(localSensitivity?.status).toBe('warn');
    expect(localSensitivity?.variant).toBe('Local');
    expect(analyzeProject(commercial).status).toBe('warn');
  });

  it('requires an SPD only for overhead supplies', () => {
    const overhead = clone(projectFrom('elevated'));
    overhead.devices = overhead.devices.filter((device) => device.type !== 'spd');
    expect(check(overhead, 'spd.required')?.status).toBe('fail');

    const underground = clone(overhead);
    underground.supplyLine = 'underground';
    const result = check(underground, 'spd.required');
    expect(result?.status).toBe('pass');
    expect(result?.variant).toBe('NotRequired');
  });

  it('validates enclosure IP, IK, reserve, height and location', () => {
    const project = clone(projectFrom('elevated'));
    project.ipRating = 'IP20';
    project.ikRating = 'IK05';
    project.height = 1.2;
    project.room = 'bedroom';
    expect(check(project, 'enclosure.ip')?.status).toBe('fail');
    expect(check(project, 'enclosure.ik')?.status).toBe('fail');
    expect(check(project, 'enclosure.height')?.status).toBe('fail');
    expect(check(project, 'enclosure.location')?.status).toBe('fail');

    project.room = 'kitchen';
    expect(check(project, 'enclosure.location')?.status).toBe('warn');

    project.room = 'hall';
    expect(check(project, 'enclosure.location')?.status).toBe('pass');

    project.installation = 'commercial';
    project.height = 0.9;
    expect(check(project, 'enclosure.height')?.variant).toBe('Local');
    expect(check(project, 'enclosure.height')?.status).toBe('fail');
    project.height = 1.1;
    expect(check(project, 'enclosure.height')?.status).toBe('pass');
  });

  it('warns when fewer than two spare modules remain', () => {
    const blank = projectFrom('blank');
    // Fill 36 modules with 18 two-module MCBs; no spare modules are left.
    const project = clone(blank);
    for (let index = 0; index < 18; index += 1) {
      const id = `mcb_test_${index}`;
      project.devices.push({
        id,
        type: 'mcb',
        rail: Math.floor((index * 2) / 12),
        slot: (index * 2) % 12,
        code: `C${index + 1}`,
        nameKey: 'circuits.extra',
        rating: 10,
        curve: 'C',
        breakingCapacity: 6,
        phaseSystem: 'mono',
        section: 1.5,
        length: 10,
        power: 100,
        cosPhi: 1,
        use: 'lighting',
        rcdId: null,
        installationMethod: 'B1',
        insulation: 'PVC',
        grouping: 1,
        ambientTempC: 40,
        phase: 'L1',
        motorStartFactor: 1,
      });
    }
    expect(check(project, 'enclosure.reserve')?.status).toBe('warn');
    expect(check(project, 'enclosure.reserve')?.params.free).toBe(0);
    expect(check(project, 'enclosure.capacity')?.params.used).toBe(36);
  });

  it('reports multiple IGAs as a warning and maps issues to devices', () => {
    const project = clone(projectFrom('elevated'));
    const iga = igaOf(project);
    project.devices.push({ ...iga, id: 'iga_extra', rail: 2, slot: 8 });
    const analysis = analyzeProject(project);
    expect(check(project, 'iga.present')?.status).toBe('warn');
    expect(analysis.status).toBe('warn');
    const issues = deviceIssues(analysis);
    expect(issues.get(iga.id)?.warn).toBe(1);
  });

  it('fails circuits that are three-phase on a single-phase supply', () => {
    const project = clone(projectFrom('elevated'));
    mcbs(project)[0]!.phaseSystem = 'tri';
    const result = check(project, 'circuits.phase');
    expect(result?.status).toBe('fail');
    expect(result?.params.circuits).toEqual(['C1']);
  });

  it('covers every template with the expected number of checks', () => {
    expect(TEMPLATES.map((template) => template.id)).toEqual([
      'elevated',
      'elevated-solar',
      'basic',
      'commercial',
      'blank',
    ]);
    expect(analyzeProject(projectFrom('elevated')).checks).toHaveLength(35);
    expect(analyzeProject(projectFrom('elevated-solar')).checks).toHaveLength(35);
    expect(projectFrom('elevated-solar').solar.enabled).toBe(true);
    expect(analyzeProject(projectFrom('basic')).checks).toHaveLength(35);
    expect(analyzeProject(projectFrom('commercial')).checks).toHaveLength(29);
    expect(analyzeProject(projectFrom('blank')).checks.length).toBeGreaterThan(8);
  });
});
