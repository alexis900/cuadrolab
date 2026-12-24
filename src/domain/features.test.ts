import { describe, expect, it } from 'vitest';
import {
  ampacityFor,
  calculateCircuit,
  demandCurrent,
  nextPhase,
  phaseCurrents,
  recommendedSection,
} from './calc';
import { analyzeProject } from './compliance';
import { compareProjects, projectMetrics } from './compare';
import { buildBudget } from './budget';
import { encodeProjectLink, parseProjectLink } from './deepLink';
import { applyRecommendedSection, buildNewDevice } from './operations';
import {
  parseProjectFile,
  parseStoredWorkspace,
  parseWorkspaceBackup,
  serializeProject,
  serializeWorkspaceBackup,
  WORKSPACE_VERSION,
  type StoredWorkspace,
} from './serialization';
import { createProjectFromTemplate, type TemplateId } from './templates';
import { analyzeSolar } from './solar';
import { hasTranslation, translate, type Locale } from '../i18n';
import type { McbDevice, Project, RcdDevice, SpdDevice } from './types';

const clone = <T,>(value: T): T => structuredClone(value);

function projectFrom(id: TemplateId = 'elevated'): Project {
  return createProjectFromTemplate(id, new Date('2026-01-15T10:00:00.000Z'));
}

function check(project: Project, id: string) {
  return analyzeProject(project).checks.find((item) => item.id === id);
}

function mcbs(project: Project): McbDevice[] {
  return project.devices.filter((device): device is McbDevice => device.type === 'mcb');
}

function addCircuit(
  project: Project,
  overrides: Partial<McbDevice> & { code: string },
): McbDevice {
  const template = mcbs(project)[0]!;
  const rcd = project.devices.find((device): device is RcdDevice => device.type === 'rcd');
  const device: McbDevice = {
    ...template,
    id: `mcb_${overrides.code}`,
    nameKey: `circuits.${overrides.code.toLowerCase()}`,
    rating: 16,
    section: 6,
    length: 5,
    power: 2300,
    rcdId: rcd?.id ?? null,
    rail: 2,
    slot: 8,
    ...overrides,
  };
  project.devices.push(device);
  return device;
}

describe('installation method, section optimizer and three-phase balance', () => {
  it('applies installation method, insulation, ambient temperature and grouping corrections', () => {
    expect(ampacityFor(2.5, 'mono')).toBe(21);
    expect(ampacityFor(2.5, 'mono', { installationMethod: 'C', insulation: 'PVC' })).toBe(24);
    expect(ampacityFor(2.5, 'mono', { installationMethod: 'C', insulation: 'XLPE' })).toBe(31);
    expect(
      ampacityFor(2.5, 'mono', {
        installationMethod: 'C',
        insulation: 'XLPE',
        ambientTempC: 30,
      }),
    ).toBeCloseTo(31 * 1.05, 6);
    expect(
      ampacityFor(2.5, 'mono', {
        installationMethod: 'C',
        insulation: 'XLPE',
        grouping: 3,
      }),
    ).toBeCloseTo(31 * 0.7, 6);
    expect(
      ampacityFor(2.5, 'tri', { installationMethod: 'E', insulation: 'XLPE' }),
    ).toBeGreaterThan(ampacityFor(2.5, 'tri'));
  });

  it('reflects the circuit cable settings in the live calculation', () => {
    const project = clone(projectFrom('elevated'));
    const c2 = mcbs(project).find((mcb) => mcb.code === 'C2')!;
    c2.section = 2.5;
    expect(calculateCircuit(c2).ampacity).toBe(21);
    c2.installationMethod = 'C';
    c2.insulation = 'XLPE';
    c2.ambientTempC = 30;
    const upgraded = calculateCircuit(c2);
    expect(upgraded.ampacity).toBeCloseTo(31 * 1.05, 6);
    expect(upgraded.installationMethod).toBe('C');
    expect(upgraded.insulation).toBe('XLPE');
    expect(upgraded.ambientTempC).toBe(30);
  });

  it('recommends the smallest section satisfying Iz, voltage drop and standard minimum', () => {
    const project = clone(projectFrom('elevated'));
    const c2 = mcbs(project).find((mcb) => mcb.code === 'C2')!;
    c2.section = 1.5; // Iz 15 A < In 16 A
    const recommended = recommendedSection(c2);
    expect(recommended).toMatchObject({ section: 2.5, changed: true });
    expect(recommended?.ampacity).toBeGreaterThanOrEqual(16);

    // Standard dwelling circuits respect the ITC-BT-25 minimum section (C3 = 6 mm²).
    const c3 = mcbs(project).find((mcb) => mcb.code === 'C3')!;
    expect(recommendedSection(c3)).toMatchObject({ section: 6, changed: false });
    c3.section = 2.5;
    expect(recommendedSection(c3)).toMatchObject({ section: 6, changed: true });

    // Long runs require a larger section for voltage drop.
    const c1 = mcbs(project).find((mcb) => mcb.code === 'C1')!;
    c1.length = 400;
    const longRun = recommendedSection(c1);
    expect(longRun?.section).toBe(4);
    expect(longRun?.dropPercent).toBeLessThanOrEqual(3);

    // Degraded installation conditions force a larger cable.
    const heavy = clone(projectFrom('elevated'));
    const c2b = mcbs(heavy).find((mcb) => mcb.code === 'C2')!;
    c2b.section = 2.5;
    c2b.grouping = 4;
    c2b.ambientTempC = 55;
    expect(recommendedSection(c2b)?.section).toBeGreaterThan(2.5);

    // Impossible cases return null.
    const impossible = { ...c2, length: 500, power: 50000, rating: 40 as const };
    expect(recommendedSection(impossible)).toBeNull();
  });

  it('applies the recommended section and propagates the protective conductor', () => {
    const project = clone(projectFrom('blank'));
    const rcd: RcdDevice = {
      id: 'rcd1',
      type: 'rcd',
      rail: 0,
      slot: 2,
      label: 'ID 1',
      rating: 40,
      sensitivity: 30,
      rcdType: 'A',
      poles: 2,
      selective: false,
      dcLeakage6mA: false,
    };
    const mcb = buildNewDevice(project, 'mcb') as McbDevice;
    Object.assign(mcb, {
      id: 'mcb_custom',
      code: 'X1',
      nameKey: undefined,
      name: 'Motor',
      rating: 25,
      section: 1.5,
      length: 5,
      power: 5000,
      rcdId: rcd.id,
      rail: 1,
      slot: 0,
    });
    project.devices = [rcd, mcb];
    project.earthConductorSection = 1.5;
    const result = applyRecommendedSection(project, mcb.id);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const updated = result.project.devices.find(
      (device): device is McbDevice => device.id === mcb.id && device.type === 'mcb',
    )!;
    expect(updated.section).toBe(4);
    expect(result.project.earthConductorSection).toBe(4);
    expect(applyRecommendedSection(project, 'missing')).toEqual({
      ok: false,
      error: 'notFound',
    });
  });

  it('assigns single-phase circuits to phases and detects three-phase imbalance', () => {
    const project = clone(projectFrom('elevated'));
    project.system = 'tri';
    // All circuits start on L1: demand is the highest phase, not the arithmetic sum.
    expect(phaseCurrents(project).L1).toBeCloseTo(40, 5);
    expect(phaseCurrents(project).L2).toBe(0);
    expect(demandCurrent(project)).toBeCloseTo(40, 5);
    expect(nextPhase(project)).toBe('L2');
    const balance = check(project, 'circuits.phaseBalance');
    expect(balance?.status).toBe('warn');
    expect(balance?.params.imbalance).toBe(100);

    const all = mcbs(project);
    for (const mcb of all) mcb.power = 1000;
    const phases = ['L1', 'L2', 'L3'] as const;
    all.forEach((mcb, index) => {
      mcb.phase = phases[index % 3]!;
    });
    const loads = phaseCurrents(project);
    expect(loads.L1).toBeCloseTo(loads.L2, 6);
    expect(loads.L2).toBeCloseTo(loads.L3, 6);
    expect(check(project, 'circuits.phaseBalance')?.status).toBe('pass');
    expect(demandCurrent(project)).toBeCloseTo(loads.L1, 6);
    expect(demandCurrent(project)).toBeLessThan(40);

    // A three-phase circuit adds its line current to every phase.
    const triProject = clone(projectFrom('elevated'));
    triProject.system = 'tri';
    for (const mcb of mcbs(triProject)) mcb.phase = 'L1';
    const c3 = mcbs(triProject).find((mcb) => mcb.code === 'C3')!;
    c3.phaseSystem = 'tri';
    const triLoads = phaseCurrents(triProject);
    expect(triLoads.L2).toBeCloseTo(c3.power / (Math.sqrt(3) * 400), 5);
    expect(triLoads.L3).toBeCloseTo(triLoads.L2, 5);

    // New circuit on a three-phase board goes to the least loaded phase.
    const added = buildNewDevice(project, 'mcb') as McbDevice;
    expect(['L1', 'L2', 'L3']).toContain(added.phase);
  });
});

describe('RCD selectivity, SPD coordination and motor starting', () => {
  it('warns on non-selective 300 mA RCDs and passes mixed 300/30 mA coordination', () => {
    const base = projectFrom('elevated');
    expect(check(base, 'rcd.selectivity')).toMatchObject({
      status: 'pass',
      variant: 'Simple',
    });

    const project = clone(base);
    const rcds = project.devices.filter(
      (device): device is RcdDevice => device.type === 'rcd',
    );
    rcds[0]!.sensitivity = 300;
    expect(check(project, 'rcd.selectivity')).toMatchObject({
      status: 'warn',
      params: { rcds: [rcds[0]!.label] },
    });

    rcds[0]!.selective = true;
    const mixed = check(project, 'rcd.selectivity');
    expect(mixed).toMatchObject({ status: 'pass', variant: 'Mixed' });
    expect(mixed?.params.selective).toBe(1);
  });

  it('checks SPD type/Up coordination', () => {
    const project = clone(projectFrom('elevated'));
    expect(check(project, 'spd.coordination')).toMatchObject({
      status: 'pass',
      params: { type: 2, up: 1.5 },
    });
    const spd = project.devices.find(
      (device): device is SpdDevice => device.type === 'spd',
    )!;
    spd.up = 2.5;
    expect(check(project, 'spd.coordination')?.status).toBe('warn');

    spd.spdType = 3;
    expect(check(project, 'spd.coordination')?.status).toBe('fail');
    project.supplyLine = 'underground';
    expect(check(project, 'spd.coordination')?.status).toBe('warn');
    spd.up = 1.5;
    expect(check(project, 'spd.coordination')?.status).toBe('pass');
  });

  it('checks motor starting against the magnetic threshold and curve D', () => {
    const project = clone(projectFrom('elevated'));
    const c1 = mcbs(project).find((mcb) => mcb.code === 'C1')!;
    c1.power = 2300; // Ib = 10 A
    c1.rating = 10;
    c1.curve = 'B';
    c1.motorStartFactor = 8; // 80 A start vs 5 × 10 = 50 A
    const warn = check(project, 'circuits.motorStart');
    expect(warn?.status).toBe('warn');
    expect(warn?.params).toMatchObject({ circuits: ['C1'], start: 80, threshold: 50 });

    c1.curve = 'D'; // 20 × 10 = 200 A
    expect(check(project, 'circuits.motorStart')?.status).toBe('pass');

    c1.curve = 'C';
    c1.motorStartFactor = 1;
    expect(check(project, 'circuits.motorStart')).toBeUndefined();
  });
});

describe('location profiles (ITC-BT-30 / ITC-BT-52)', () => {
  it('applies bathroom IP44 and 30 mA requirements', () => {
    const project = clone(projectFrom('elevated'));
    project.locationProfile = 'bathroom';
    expect(check(project, 'enclosure.ip')?.status).toBe('fail');
    expect(check(project, 'enclosure.ip')?.params.minimum).toBe('IP44');
    project.ipRating = 'IP44';
    expect(check(project, 'enclosure.ip')?.status).toBe('pass');
    expect(check(project, 'location.circuits')?.status).toBe('pass');

    const rcd = project.devices.find(
      (device): device is RcdDevice => device.type === 'rcd',
    )!;
    rcd.sensitivity = 300;
    const locationRcd = check(project, 'location.rcd');
    expect(locationRcd?.status).toBe('fail');
    expect(locationRcd?.params.circuits).toContain('C1');
  });

  it('requires dedicated C5 in kitchen/bathroom profiles and C13 for EV charging', () => {
    const commercial = clone(projectFrom('commercial'));
    commercial.locationProfile = 'kitchen';
    expect(check(commercial, 'location.circuits')?.status).toBe('fail');
    expect(check(commercial, 'location.circuits')?.params.circuits).toEqual(['C5']);

    const ev = clone(projectFrom('elevated'));
    ev.locationProfile = 'evCharging';
    expect(check(ev, 'location.circuits')?.status).toBe('fail');
    expect(check(ev, 'location.circuits')?.params.circuits).toEqual(['C13']);
    expect(check(ev, 'location.rcd')).toMatchObject({ status: 'fail', variant: 'Ev' });
    expect(check(ev, 'enclosure.ip')?.params.minimum).toBe('IP55');

    ev.ipRating = 'IP55';
    const rcd = ev.devices.find(
      (device): device is RcdDevice => device.type === 'rcd',
    )!;
    addCircuit(ev, { code: 'C13', power: 3400, rcdId: rcd.id });
    // Type A without 6 mA DC detection is not enough.
    expect(check(ev, 'location.rcd')).toMatchObject({ status: 'fail', variant: 'Ev' });

    rcd.dcLeakage6mA = true;
    const passEv = check(ev, 'location.rcd');
    expect(passEv).toMatchObject({ status: 'pass', variant: 'Ev' });
    expect(passEv?.params.label).toBe(rcd.label);
    expect(check(ev, 'location.circuits')?.status).toBe('pass');

    // Type B is accepted without the 6 mA flag; Type AC is not accepted.
    rcd.dcLeakage6mA = false;
    rcd.rcdType = 'B';
    expect(check(ev, 'location.rcd')?.status).toBe('pass');
    rcd.rcdType = 'AC';
    rcd.dcLeakage6mA = true;
    expect(check(ev, 'location.rcd')?.status).toBe('fail');
  });

  it('requires IP55 in wet premises and keeps the standard profile unrestricted', () => {
    const wet = clone(projectFrom('elevated'));
    wet.locationProfile = 'wetLocal';
    expect(check(wet, 'enclosure.ip')?.status).toBe('fail');
    wet.ipRating = 'IP55';
    expect(check(wet, 'enclosure.ip')?.status).toBe('pass');
    expect(check(wet, 'location.rcd')?.status).toBe('pass');

    const standard = projectFrom('elevated');
    expect(check(standard, 'location.circuits')).toMatchObject({
      status: 'pass',
      variant: 'None',
    });
    expect(check(standard, 'location.rcd')).toMatchObject({
      status: 'pass',
      variant: 'None',
    });
    expect(check(standard, 'enclosure.ip')?.params.minimum).toBe('IP30');
  });
});

describe('budget and project comparison', () => {
  it('builds an orientative budget with devices, cables, solar and labour', () => {
    const elevated = buildBudget(projectFrom('elevated'));
    expect(elevated.deviceCount).toBe(13);
    expect(elevated.cableMeters).toBe(465);
    expect(elevated.lines).toHaveLength(23);
    expect(elevated.laborSubtotalEur).toBe(8 * 30);
    expect(elevated.materialsSubtotalEur).toBeGreaterThan(0);
    expect(elevated.subtotalEur).toBeCloseTo(
      elevated.materialsSubtotalEur + elevated.laborSubtotalEur,
      2,
    );
    expect(elevated.marginEur).toBeCloseTo(elevated.subtotalEur * 0.15, 1);
    expect(elevated.baseEur).toBeCloseTo(elevated.subtotalEur + elevated.marginEur, 2);
    expect(elevated.vatEur).toBeCloseTo(elevated.baseEur * 0.21, 1);
    expect(elevated.totalEur).toBeCloseTo(elevated.baseEur + elevated.vatEur, 2);

    const solar = buildBudget(projectFrom('elevated-solar'));
    expect(solar.lines.some((line) => line.id === 'solar-modules')).toBe(true);
    expect(solar.lines.some((line) => line.id === 'solar-inverter')).toBe(true);
    expect(solar.lines.some((line) => line.id === 'solar-dc-isolator')).toBe(true);
    expect(solar.lines.some((line) => line.id === 'solar-dc-spd')).toBe(true);
    expect(solar.lines.some((line) => line.id === 'solar-ac-breaker')).toBe(true);
    expect(solar.totalEur).toBeGreaterThan(elevated.totalEur);
    expect(solar.deviceCount).toBe(19);

    const withBattery = clone(projectFrom('elevated-solar'));
    withBattery.solar = {
      ...withBattery.solar,
      batteryEnabled: true,
      batteryCapacityKwh: 10,
    };
    const batteryBudget = buildBudget(withBattery);
    const batteryLine = batteryBudget.lines.find((line) => line.id === 'solar-battery');
    expect(batteryLine?.unitPriceEur).toBe(4500);
    expect(batteryBudget.totalEur).toBeGreaterThan(solar.totalEur);

    const discounted = clone(projectFrom('elevated'));
    discounted.laborHours = 0;
    discounted.marginPercent = 0;
    discounted.vatPercent = 0;
    const zeroExtras = buildBudget(discounted);
    expect(zeroExtras.laborSubtotalEur).toBe(0);
    expect(zeroExtras.marginEur).toBe(0);
    expect(zeroExtras.vatEur).toBe(0);
    expect(zeroExtras.totalEur).toBe(zeroExtras.subtotalEur);
  });

  it('compares project metrics, checks, budget lines and solar balance', () => {
    const elevated = projectFrom('elevated');
    const basic = projectFrom('basic');
    const metrics = projectMetrics(basic);
    expect(metrics.circuits).toBe(5);
    expect(metrics.totalPower).toBe(5750);
    expect(metrics.solarEnabled).toBe(false);

    const modified = clone(elevated);
    const c1 = mcbs(modified).find((mcb) => mcb.code === 'C1')!;
    c1.power = 20000;
    const comparison = compareProjects(elevated, modified);
    expect(comparison.a.totalPower).toBe(9200);
    expect(comparison.b.totalPower).toBe(28800);
    expect(comparison.checks.changed.map((change) => change.id)).toEqual(
      expect.arrayContaining(['circuits.loadCurrent', 'circuits.voltageDrop', 'iga.rating']),
    );
    expect(comparison.budget.deltaEur).toBe(0);

    const solar = projectFrom('elevated-solar');
    const solarComparison = compareProjects(elevated, solar);
    expect(solarComparison.solar.changed.map((change) => change.key)).toEqual(
      expect.arrayContaining([
        'enabled',
        'installedKwp',
        'annualProductionKwh',
        'annualSavingsEur',
      ]),
    );
    expect(solarComparison.budget.deltaEur).toBeGreaterThan(0);
    expect(solarComparison.budget.changedLines.some((line) => line.conceptKey.startsWith('budget.concept.solar'))).toBe(true);

    const withBattery = clone(solar);
    withBattery.solar = { ...withBattery.solar, batteryEnabled: true };
    const batteryComparison = compareProjects(solar, withBattery);
    expect(batteryComparison.solar.changed.map((change) => change.key)).toContain(
      'batteryEnabled',
    );
    expect(batteryComparison.budget.deltaEur).toBeGreaterThan(0);

    // Metrics detect a different electrical design (budget lines change when the section changes).
    const larger = clone(elevated);
    mcbs(larger).find((mcb) => mcb.code === 'C2')!.section = 6;
    const cableComparison = compareProjects(elevated, larger);
    expect(cableComparison.budget.changedLines).toHaveLength(2);
    expect(cableComparison.budget.changedLines.every((line) => line.conceptKey === 'budget.concept.cable')).toBe(true);
  });
});

describe('snapshots, backup and migrations', () => {
  it('sanitizes snapshots in stored workspaces and strips them from portable files/links', () => {
    const project = projectFrom('elevated');
    const { snapshots: _drop, ...content } = project;
    void _drop;
    project.snapshots = [
      { id: 'snp1', name: 'Antes de cocina', createdAt: '2026-01-10T10:00:00.000Z', project: content },
    ];
    const workspace: StoredWorkspace = {
      version: WORKSPACE_VERSION,
      projects: [project],
      activeProjectId: project.id,
    };
    const parsedWorkspace = parseStoredWorkspace(JSON.parse(JSON.stringify(workspace)));
    expect(parsedWorkspace?.projects[0]?.snapshots).toHaveLength(1);
    expect(parsedWorkspace?.projects[0]?.snapshots[0]?.name).toBe('Antes de cocina');
    expect(parsedWorkspace?.projects[0]?.snapshots[0]?.project.devices).toHaveLength(13);

    const parsedFile = parseProjectFile(serializeProject(project, 'Con versiones'));
    expect(parsedFile.ok).toBe(true);
    if (parsedFile.ok) expect(parsedFile.project.snapshots).toEqual([]);

    const link = encodeProjectLink(project, 'project', 'https://example.test/');
    const parsedLink = parseProjectLink(link.slice(link.indexOf('#')));
    expect(parsedLink?.project.snapshots).toEqual([]);
  });

  it('round-trips a full workspace backup and rejects invalid backups', () => {
    const one = projectFrom('elevated');
    const two = projectFrom('elevated-solar');
    two.clientName = 'Cliente';
    const workspace: StoredWorkspace = {
      version: WORKSPACE_VERSION,
      projects: [one, two],
      activeProjectId: two.id,
    };
    const backup = serializeWorkspaceBackup(workspace, new Date('2026-02-01T09:00:00.000Z'));
    const parsed = parseWorkspaceBackup(backup);
    expect(parsed?.version).toBe(2);
    expect(parsed?.projects).toHaveLength(2);
    expect(parsed?.activeProjectId).toBe(two.id);
    expect(parsed?.projects[1]?.clientName).toBe('Cliente');
    expect(parsed?.projects[1]?.solar.enabled).toBe(true);

    expect(parseWorkspaceBackup('{nope')).toBeNull();
    expect(parseWorkspaceBackup('{"projects":[]}')).toBeNull();
    expect(parseWorkspaceBackup('{"version":99,"projects":[]}')).toBeNull();
  });

  it('migrates legacy version 1 workspaces and fills new defaults', () => {
    const source = projectFrom('elevated');
    const raw = JSON.parse(serializeProject(source, 'Legacy')) as Record<string, unknown>;
    for (const key of [
      'locationProfile',
      'clientName',
      'clientAddress',
      'installerName',
      'installerLicense',
      'laborHours',
      'laborRateEurPerHour',
      'marginPercent',
      'vatPercent',
      'snapshots',
      'solar',
    ]) {
      delete raw[key];
    }
    raw.schemaVersion = 1;
    for (const device of raw.devices as Array<Record<string, unknown>>) {
      if (device.type === 'mcb') {
        for (const key of [
          'installationMethod',
          'insulation',
          'grouping',
          'ambientTempC',
          'phase',
          'motorStartFactor',
        ]) {
          delete device[key];
        }
      }
    }
    const migrated = parseStoredWorkspace({ version: 1, projects: [raw], activeProjectId: source.id });
    expect(migrated?.version).toBe(2);
    const project = migrated?.projects[0];
    expect(project).toBeDefined();
    if (!project) return;
    expect(project.schemaVersion).toBe(2);
    expect(project.locationProfile).toBe('standard');
    expect(project.clientName).toBe('');
    expect(project.laborHours).toBe(8);
    expect(project.vatPercent).toBe(21);
    expect(project.snapshots).toEqual([]);
    expect(project.solar.enabled).toBe(false);
    const migratedMcb = mcbs(project)[0]!;
    expect(migratedMcb).toMatchObject({
      installationMethod: 'B1',
      insulation: 'PVC',
      grouping: 1,
      ambientTempC: 40,
      phase: 'L1',
      motorStartFactor: 1,
    });

    expect(
      parseStoredWorkspace({ version: 99, projects: [source], activeProjectId: source.id }),
    ).toBeNull();
  });

  it('fuzzes JSON imports and QR deep links without throwing', () => {
    let seed = 123456789;
    const random = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 0xffffffff;
    };
    const alphabet = '{}[]",:0123456789abcdefghijklmnopqrstuvwxyz_-=#&%$';
    const valid = serializeProject(projectFrom('elevated-solar'), 'Fuzz');
    for (let iteration = 0; iteration < 120; iteration += 1) {
      const length = Math.floor(random() * 80);
      let text = '';
      for (let index = 0; index < length; index += 1) {
        text += alphabet[Math.floor(random() * alphabet.length)];
      }
      const fileResult = parseProjectFile(text);
      expect(typeof fileResult.ok).toBe('boolean');
      expect(() => parseProjectLink(`#project=${text}`)).not.toThrow();
      expect(() => parseProjectLink(`#report=${text}`)).not.toThrow();
      expect(() => parseStoredWorkspace({ random: text })).not.toThrow();
      // Mutated valid JSON must either fail cleanly or produce a valid project.
      if (valid.length > 0) {
        const position = Math.floor(random() * valid.length);
        const mutated = `${valid.slice(0, position)}${alphabet[Math.floor(random() * alphabet.length)]}${valid.slice(position + 1)}`;
        const result = parseProjectFile(mutated);
        if (result.ok) {
          expect(result.project.devices.length).toBeGreaterThanOrEqual(0);
          expect(result.project.snapshots).toEqual([]);
        }
      }
    }
  });
});

describe('translations for new checks and profiles', () => {
  it('has ES/EN messages for every generated status and variant', () => {
    const scenarios: Project[] = [projectFrom('elevated'), projectFrom('blank')];

    const bathroom = clone(projectFrom('elevated'));
    bathroom.locationProfile = 'bathroom';
    bathroom.ipRating = 'IP20';
    bathroom.devices = bathroom.devices.map((device) =>
      device.type === 'rcd' ? { ...device, sensitivity: 300 as const } : device,
    );
    scenarios.push(bathroom);

    const ev = clone(projectFrom('elevated'));
    ev.locationProfile = 'evCharging';
    scenarios.push(clone(ev));
    const evRcd = ev.devices.find((device): device is RcdDevice => device.type === 'rcd')!;
    evRcd.dcLeakage6mA = true;
    ev.ipRating = 'IP55';
    addCircuit(ev, { code: 'C13', power: 3400, rcdId: evRcd.id });
    scenarios.push(clone(ev));

    const selectivity = clone(projectFrom('elevated'));
    const rcd0 = selectivity.devices.find(
      (device): device is RcdDevice => device.type === 'rcd',
    )!;
    rcd0.sensitivity = 300;
    scenarios.push(selectivity);
    const selectivitySelective = clone(selectivity);
    (
      selectivitySelective.devices.find(
        (device): device is RcdDevice => device.type === 'rcd',
      )!
    ).selective = true;
    scenarios.push(selectivitySelective);

    const spdProject = clone(projectFrom('elevated'));
    const spd = spdProject.devices.find(
      (device): device is SpdDevice => device.type === 'spd',
    )!;
    spd.spdType = 3;
    spd.up = 2.5;
    scenarios.push(spdProject);
    const spdWarn = clone(projectFrom('elevated'));
    (
      spdWarn.devices.find((device): device is SpdDevice => device.type === 'spd')!
    ).up = 2.5;
    scenarios.push(spdWarn);

    const wet = clone(projectFrom('elevated'));
    wet.locationProfile = 'wetLocal';
    wet.ipRating = 'IP55';
    scenarios.push(wet);

    const motor = clone(projectFrom('elevated'));
    const c1 = mcbs(motor).find((mcb) => mcb.code === 'C1')!;
    c1.power = 2300;
    c1.rating = 10;
    c1.curve = 'B';
    c1.motorStartFactor = 8;
    scenarios.push(motor);
    const motorPass = clone(motor);
    mcbs(motorPass).find((mcb) => mcb.code === 'C1')!.curve = 'D';
    scenarios.push(motorPass);

    const tri = clone(projectFrom('elevated'));
    tri.system = 'tri';
    scenarios.push(tri);
    const triBalanced = clone(tri);
    mcbs(triBalanced).forEach((mcb, index) => {
      mcb.power = 1000;
      mcb.phase = (['L1', 'L2', 'L3'] as const)[index % 3]!;
    });
    scenarios.push(triBalanced);

    const solar = clone(projectFrom('elevated-solar'));
    solar.solar = {
      ...solar.solar,
      batteryEnabled: true,
      batteryCapacityKwh: 10,
      extraGroups: [
        {
          modulesPerString: 5,
          strings: 2,
          orientation: 'east',
          tiltDegrees: 20,
          shadingPercent: 20,
        },
      ],
    };
    scenarios.push(solar);

    const locales: Locale[] = ['es', 'en', 'pt'];
    const seen = new Set<string>();
    for (const scenario of scenarios) {
      for (const item of analyzeProject(scenario).checks) {
        seen.add(`${item.id}.${item.status}${item.variant ?? ''}`);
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
          const message = translate(locale, messageKey, item.params);
          expect(message, `${locale} ${messageKey}`).not.toMatch(/\{\w+\}/);
        }
      }
      const phases = phaseCurrents({ ...scenario, system: 'tri' });
      expect(Number.isFinite(phases.L1)).toBe(true);
    }
    for (const key of [
      'spd.coordination.fail',
      'spd.coordination.warn',
      'rcd.selectivity.warn',
      'rcd.selectivity.passMixed',
      'rcd.selectivity.passSimple',
      'location.circuits.fail',
      'location.circuits.pass',
      'location.circuits.passNone',
      'location.rcd.fail',
      'location.rcd.pass',
      'location.rcd.failEv',
      'location.rcd.passEv',
      'circuits.motorStart.warn',
      'circuits.motorStart.pass',
      'circuits.phaseBalance.warn',
      'circuits.phaseBalance.pass',
    ]) {
      expect(seen.has(key), key).toBe(true);
    }
  });

  it('has ES/EN solar and profile labels used by the advanced solar view', () => {
    for (const locale of ['es', 'en', 'pt'] as const) {
      for (const key of [
        'profiles.evCharging',
        'solar.config.battery',
        'solar.config.groups',
        'solar.battery.without',
        'solar.exportSvg',
        'budget.total',
        'report.signatures.title',
        'versions.title',
        'tour.title',
        'presentation.badge',
      ]) {
        expect(hasTranslation(locale, key), `${locale} ${key}`).toBe(true);
      }
    }
    expect(analyzeSolar(createProjectFromTemplate('elevated-solar').solar).status).toBe('pass');
  });
});
