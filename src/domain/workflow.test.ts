import { describe, expect, it } from 'vitest';
import { deviceModules, getMcbs, getRcds } from './calc';
import {
  canFitEnclosure,
  findFirstFit,
  moveDevice,
  nudgeDevice,
  tryUpdateDevice,
} from './layout';
import {
  addDevice,
  addDeviceAt,
  applySettings,
  duplicateDevice,
  duplicateProject,
  nextMcbCode,
  pasteDevice,
  removeDevice,
  setCircuitRcd,
} from './operations';
import { parseProjectFile, parseStoredWorkspace, serializeProject } from './serialization';
import {
  applySimulationAction,
  canToggleInSimulation,
  isDeviceLive,
  simulateProject,
  switchOf,
} from './simulation';
import { createProjectFromTemplate } from './templates';
import type { Device, McbDevice, Project } from './types';

const clone = <T,>(value: T): T => structuredClone(value);
const project = (): Project =>
  createProjectFromTemplate('elevated', new Date('2026-02-01T09:00:00.000Z'));
const blank = (): Project =>
  createProjectFromTemplate('blank', new Date('2026-02-01T09:00:00.000Z'));

function mcbsOf(item: Project): McbDevice[] {
  return item.devices.filter((device): device is McbDevice => device.type === 'mcb');
}

describe('layout and device operations', () => {
  it('finds the first fit and preserves non-overlapping placements', () => {
    const item = blank();
    expect(findFirstFit(item.devices, 3, 2)).toEqual({ rail: 0, slot: 0 });
    const first = addDevice(item, 'iga');
    expect(first.ok).toBe(true);
    if (!first.ok) return;
    expect(first.device).toMatchObject({ type: 'iga', rail: 0, slot: 0 });
    const second = addDevice(first.project, 'iga');
    expect(second.ok).toBe(true);
    if (!second.ok) return;
    expect(second.device).toMatchObject({ rail: 0, slot: 2 });
    expect(second.device.type === 'iga' && second.device.label).toBe('IGA 2');
  });

  it('snaps dropped library devices to the nearest free gap on the target rail', () => {
    const item = blank();
    const result = addDeviceAt(item, 'mcb', 1, 8);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.device).toMatchObject({ type: 'mcb', rail: 1, slot: 8 });
    const iga = addDeviceAt(result.project, 'iga', 1, 8);
    expect(iga.ok).toBe(true);
    if (!iga.ok) return;
    // 4 modules can no longer fit at 8; the closest free gap is 6.
    expect(iga.device).toMatchObject({ rail: 1, slot: 6 });
  });

  it('refuses to add a device when the enclosure is full', () => {
    let item = blank();
    for (let index = 0; index < 18; index += 1) {
      const result = addDevice(item, 'mcb');
      expect(result.ok).toBe(true);
      if (!result.ok) return;
      item = result.project;
    }
    expect(item.devices).toHaveLength(18);
    expect(addDevice(item, 'rcd')).toEqual({ ok: false, error: 'noSpace' });
  });

  it('moves devices to the nearest free slot and nudges them with the keyboard', () => {
    const item = project();
    const c1 = mcbsOf(item).find((mcb) => mcb.code === 'C1')!;
    const moved = moveDevice(item, c1.id, 2, 10);
    expect(moved.ok).toBe(true);
    if (!moved.ok) return;
    const movedC1 = moved.project.devices.find((device) => device.id === c1.id);
    expect(movedC1).toMatchObject({ rail: 2, slot: 10 });

    // Rail 1 is full with C1–C5; excluding C1 leaves slot 0 as the closest gap.
    const back = moveDevice(item, c1.id, 1, 1);
    expect(back.ok).toBe(true);
    if (!back.ok) return;
    expect(back.project.devices.find((device) => device.id === c1.id)).toMatchObject({
      rail: 1,
      slot: 0,
    });
  });

  it('jumps to the closest free gap when keyboard-nudging horizontally', () => {
    const item = project();
    const c1 = mcbsOf(item).find((mcb) => mcb.code === 'C1')!;

    // Row 1 is packed C1–C5: the next free 2-module gap to the right is slot 10.
    const right = nudgeDevice(item, c1.id, 1, 0);
    expect(right.ok).toBe(true);
    if (!right.ok) return;
    expect(right.project.devices.find((device) => device.id === c1.id)?.slot).toBe(10);

    // From slot 10 there is no gap further right; moving left jumps back to slot 0.
    expect(nudgeDevice(right.project, c1.id, 1, 0)).toEqual({ ok: false, error: 'noSpace' });
    const backLeft = nudgeDevice(right.project, c1.id, -1, 0);
    expect(backLeft.ok).toBe(true);
    if (backLeft.ok) {
      expect(backLeft.project.devices.find((device) => device.id === c1.id)?.slot).toBe(0);
    }

    // Moving down to row 3 lands on slot 8; one step right is then available.
    const down = nudgeDevice(item, c1.id, 0, 1);
    expect(down.ok).toBe(true);
    if (!down.ok) return;
    expect(down.project.devices.find((device) => device.id === c1.id)).toMatchObject({
      rail: 2,
      slot: 8,
    });
    const stepRight = nudgeDevice(down.project, c1.id, 1, 0);
    expect(stepRight.ok).toBe(true);
    if (!stepRight.ok) return;
    expect(stepRight.project.devices.find((device) => device.id === c1.id)?.slot).toBe(9);
    const stepLeft = nudgeDevice(stepRight.project, c1.id, -1, 0);
    expect(stepLeft.ok).toBe(true);
    if (!stepLeft.ok) return;
    expect(stepLeft.project.devices.find((device) => device.id === c1.id)?.slot).toBe(8);
    expect(nudgeDevice(down.project, c1.id, -1, 0)).toEqual({ ok: false, error: 'noSpace' });
  });

  it('relocates a device when its module width grows and fails if there is no room', () => {
    const item = project();
    const iga = item.devices.find((device) => device.type === 'iga')!;
    const wider = { ...iga, poles: 4 as const };
    const result = tryUpdateDevice(item, wider);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const updated = result.project.devices.find((device) => device.id === iga.id)!;
    expect(deviceModules(updated)).toBe(4);
    // Row 0 has a free 4-module gap at slots 8–11; the 4P IGA moves there.
    expect(updated).toMatchObject({ rail: 0, slot: 8 });

    const full = blank();
    let filled = full;
    for (let index = 0; index < 18; index += 1) {
      const added = addDevice(filled, 'mcb');
      if (!added.ok) throw new Error('fixture should fit');
      filled = added.project;
    }
    const mcbs = mcbsOf(filled);
    const asTri = { ...mcbs[0]!, phaseSystem: 'tri' as const };
    expect(tryUpdateDevice(filled, asTri)).toEqual({ ok: false, error: 'noSpace' });
  });

  it('duplicates devices with new identifiers and fresh circuit codes', () => {
    const item = project();
    expect(nextMcbCode(item)).toBe('C12');
    const c1 = mcbsOf(item).find((mcb) => mcb.code === 'C1')!;
    const result = duplicateDevice(item, c1.id);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.device.id).not.toBe(c1.id);
    expect(result.device).toMatchObject({ type: 'mcb', code: 'C12' });
    expect(result.project.simulation.switches[result.device.id]).toBe('on');
  });

  it('unassigns circuits when their RCD is removed', () => {
    const item = project();
    const rcd = getRcds(item)[0]!;
    const result = removeDevice(item, rcd.id);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(getMcbs(result.project).filter((mcb) => mcb.rcdId === rcd.id)).toHaveLength(0);
    expect(getMcbs(result.project).filter((mcb) => mcb.rcdId === null).length).toBe(5);

    const reassigned = setCircuitRcd(item, mcbsOf(item)[0]!.id, getRcds(item)[1]!.id);
    expect(reassigned.ok).toBe(true);
    if (reassigned.ok) {
      expect(getMcbs(reassigned.project)[0]!.rcdId).toBe(getRcds(item)[1]!.id);
    }
    expect(setCircuitRcd(item, 'missing', null)).toEqual({ ok: false, error: 'notFound' });
  });

  it('pastes clipboard devices with new codes and re-assigns missing RCD references', () => {
    const source = project();
    const c1 = mcbsOf(source).find((mcb) => mcb.code === 'C1')!;
    const rcd1 = getRcds(source)[0]!;

    const sameProject = pasteDevice(source, c1);
    expect(sameProject.ok).toBe(true);
    if (!sameProject.ok) return;
    expect(sameProject.device).toMatchObject({
      type: 'mcb',
      code: 'C12',
      power: c1.power,
      length: c1.length,
      rcdId: rcd1.id,
    });
    expect(sameProject.device.id).not.toBe(c1.id);
    expect(sameProject.project.devices).toHaveLength(source.devices.length + 1);

    // Pasting into an empty project without RCDs drops the dangling reference.
    const empty = blank();
    const withoutRcd = pasteDevice(empty, c1);
    expect(withoutRcd.ok).toBe(true);
    if (!withoutRcd.ok) return;
    expect(withoutRcd.device.type === 'mcb' && withoutRcd.device.rcdId).toBeNull();

    // With an RCD available in the destination, the circuit is assigned to it.
    const withRcd = addDevice(empty, 'rcd');
    expect(withRcd.ok).toBe(true);
    if (!withRcd.ok) return;
    const pasted = pasteDevice(withRcd.project, c1);
    expect(pasted.ok).toBe(true);
    if (!pasted.ok) return;
    const newRcd = getRcds(withRcd.project)[0]!;
    expect(pasted.device.type === 'mcb' ? pasted.device.rcdId : null).toBe(newRcd.id);
    expect(pasted.project.devices).toHaveLength(2);
  });

  it('applies settings and blocks shrinking the enclosure when rows are in use', () => {
    const item = project();
    const renamed = applySettings(item, { name: 'Mi cuadro' });
    expect(renamed.ok).toBe(true);
    if (renamed.ok) {
      expect(renamed.project.name).toBe('Mi cuadro');
      expect(renamed.project.nameKey).toBeUndefined();
    }

    const blocked = applySettings(item, { enclosureModules: 24 });
    expect(blocked).toEqual({ ok: false, error: 'enclosureInUse' });
    expect(canFitEnclosure(item.devices, 24)).toBe(false);

    const ground = applySettings(item, { supplyLine: 'underground', ipRating: 'IP54' });
    expect(ground.ok).toBe(true);
    if (ground.ok) {
      expect(ground.project.supplyLine).toBe('underground');
      expect(ground.project.ipRating).toBe('IP54');
    }
  });

  it('duplicates a whole project with remapped identifiers and reset simulation', () => {
    const item = clone(project());
    item.simulation.switches[mcbsOf(item)[0]!.id] = 'off';
    const copy = duplicateProject(item, 'Copia', new Date('2026-02-02T09:00:00.000Z'));
    expect(copy.id).not.toBe(item.id);
    expect(copy.name).toBe('Copia');
    expect(copy.nameKey).toBeUndefined();
    expect(copy.devices).toHaveLength(item.devices.length);
    const oldIds = new Set(item.devices.map((device) => device.id));
    expect(copy.devices.every((device) => !oldIds.has(device.id))).toBe(true);
    const rcdIds = new Set(getRcds(copy).map((rcd) => rcd.id));
    expect(getMcbs(copy).every((mcb) => mcb.rcdId === null || rcdIds.has(mcb.rcdId))).toBe(true);
    expect(getMcbs(copy).every((mcb) => copy.simulation.switches[mcb.id] === 'on')).toBe(true);
    expect(Object.values(copy.simulation.switches).every((state) => state === 'on')).toBe(true);
  });
});

describe('serialization', () => {
  it('round-trips an exported project with a fresh id', () => {
    const item = project();
    const json = serializeProject(item, 'Vivienda exportada', new Date('2026-03-01T10:00:00.000Z'));
    const parsed = JSON.parse(json) as Record<string, unknown>;
    expect(parsed.name).toBe('Vivienda exportada');
    expect(parsed.generator).toBe('CuadroLab');

    const result = parseProjectFile(json, new Date('2026-04-01T10:00:00.000Z'));
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.project.id).not.toBe(item.id);
    expect(result.project.name).toBe('Vivienda exportada');
    expect(result.project.devices).toHaveLength(item.devices.length);
    expect(result.project.enclosureModules).toBe(36);
    const rcdIds = new Set(getRcds(result.project).map((rcd) => rcd.id));
    expect(getMcbs(result.project).every((mcb) => mcb.rcdId && rcdIds.has(mcb.rcdId))).toBe(true);
  });

  it('rejects malformed JSON and invalid project structures', () => {
    expect(parseProjectFile('{nope')).toEqual({ ok: false, error: 'invalidJson' });
    expect(parseProjectFile('{"hello":"world"}')).toEqual({
      ok: false,
      error: 'invalidProject',
    });
    expect(parseProjectFile('[]')).toEqual({ ok: false, error: 'invalidProject' });
  });

  it('sanitizes unknown devices, dangling RCD links and overlapping positions', () => {
    const raw = JSON.parse(serializeProject(project(), 'Test')) as Record<string, unknown>;
    const devices = raw.devices as Array<Record<string, unknown>>;
    devices.push({ id: 'evil', type: 'not-a-device' });
    const firstMcb = devices.find((device) => device.type === 'mcb')!;
    firstMcb.rcdId = 'missing_rcd';
    firstMcb.rail = 1;
    firstMcb.slot = 0;
    raw.devices = devices;
    const result = parseProjectFile(JSON.stringify(raw));
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.project.devices.every((device: Device) => device.type !== ('not-a-device' as never))).toBe(true);
    const repaired = result.project.devices.find(
      (device) => device.type === 'mcb' && device.code === 'C1',
    );
    expect(repaired).toBeDefined();
    expect(repaired?.type === 'mcb' ? repaired.rcdId : 'not-mcb').toBeNull();
    // Overlapping devices are repaired into non-overlapping positions.
    expect(new Set(result.project.devices.map((device) => `${device.rail}:${device.slot}`)).size).toBe(
      result.project.devices.length,
    );
  });

  it('parses a stored workspace and tolerates corrupt entries', () => {
    const item = project();
    const workspace = parseStoredWorkspace({
      version: 1,
      projects: [item, { broken: true }],
      activeProjectId: 'does-not-exist',
    });
    expect(workspace?.projects).toHaveLength(1);
    expect(workspace?.activeProjectId).toBe(item.id);
    expect(parseStoredWorkspace(null)).toBeNull();
    expect(parseStoredWorkspace({ projects: [] })).toBeNull();
  });
});

describe('simulation engine', () => {
  it('starts fully energised for a compliant template', () => {
    const snapshot = simulateProject(project());
    expect(snapshot.igaLive).toBe(true);
    expect(snapshot.totalPower).toBe(9200);
    expect(snapshot.totalCurrent).toBeCloseTo(40, 6);
    expect(snapshot.circuits.every((circuit) => circuit.energized)).toBe(true);
    expect(snapshot.circuits).toHaveLength(9);
  });

  it('opens the IGA and de-energises every circuit', () => {
    const item = project();
    const iga = item.devices.find((device) => device.type === 'iga')!;
    const result = applySimulationAction(item, { type: 'toggle', deviceId: iga.id }, 1000);
    expect(switchOf(result.project, iga.id)).toBe('off');
    expect(result.events).toHaveLength(0);
    const snapshot = simulateProject(result.project);
    expect(snapshot.igaLive).toBe(false);
    expect(snapshot.totalPower).toBe(0);
    expect(snapshot.totalCurrent).toBe(0);
    expect(snapshot.circuits.every((circuit) => !circuit.energized)).toBe(true);
    expect(isDeviceLive(result.project, iga)).toBe(false);
  });

  it('opens one RCD and keeps only its downstream circuits live', () => {
    const item = project();
    const [rcd1, rcd2] = getRcds(item);
    const result = applySimulationAction(
      item,
      { type: 'toggle', deviceId: rcd1!.id },
      1000,
    );
    const snapshot = simulateProject(result.project);
    expect(snapshot.igaLive).toBe(true);
    expect(snapshot.circuits.filter((circuit) => circuit.energized)).toHaveLength(4);
    expect(snapshot.totalPower).toBe(1000 + 1000 + 700 + 200);
    expect(snapshot.circuits.find((circuit) => circuit.code === 'C1')?.energized).toBe(false);
    expect(snapshot.circuits.find((circuit) => circuit.code === 'C8')?.energized).toBe(true);
    expect(isDeviceLive(result.project, rcd1!)).toBe(false);
    expect(isDeviceLive(result.project, rcd2!)).toBe(true);
  });

  it('trips the IGA when load factor pushes demand above its rating', () => {
    const item = project();
    const iga = item.devices.find((device) => device.type === 'iga')!;
    const result = applySimulationAction(item, { type: 'setLoadFactor', loadFactor: 1.5 }, 1000);
    expect(result.project.simulation.loadFactor).toBe(1.5);
    expect(switchOf(result.project, iga.id)).toBe('tripped');
    expect(result.events.map((event) => event.code)).toEqual(['igaTripped']);
    expect(result.events[0]?.current).toBeCloseTo(60, 5);
    expect(result.events[0]?.rating).toBe(40);
    expect(simulateProject(result.project).totalCurrent).toBe(0);
  });

  it('trips an overloaded MCB first, then trips the IGA only if demand remains excessive', () => {
    const item = clone(project());
    const c1 = mcbsOf(item).find((mcb) => mcb.code === 'C1')!;
    c1.power = 6000; // Ib = 26.09 A > 10 A
    const result = applySimulationAction(item, { type: 'setLoadFactor', loadFactor: 1.2 }, 1000);
    expect(result.events.map((event) => event.code)).toEqual(['mcbTripped', 'igaTripped']);
    expect(result.events[0]?.deviceLabel).toBe('C1');
    expect(switchOf(result.project, c1.id)).toBe('tripped');
    expect(simulateProject(result.project).igaLive).toBe(false);
  });

  it('resets switches and load factor to the initial state', () => {
    const item = project();
    const iga = item.devices.find((device) => device.type === 'iga')!;
    const tripped = applySimulationAction(item, { type: 'setLoadFactor', loadFactor: 1.5 }, 1000);
    expect(simulateProject(tripped.project).igaLive).toBe(false);
    const reset = applySimulationAction(tripped.project, { type: 'reset' }, 2000);
    expect(reset.events).toHaveLength(0);
    expect(reset.project.simulation.loadFactor).toBe(1);
    expect(switchOf(reset.project, iga.id)).toBe('on');
    expect(Object.values(reset.project.simulation.switches).every((state) => state === 'on')).toBe(
      true,
    );
    expect(simulateProject(reset.project).totalCurrent).toBeCloseTo(40, 5);
  });

  it('does not switch the SPD and keeps contactor switching independent', () => {
    const item = addDevice(project(), 'contactor');
    expect(item.ok).toBe(true);
    if (!item.ok) return;
    const spd = item.project.devices.find((device) => device.type === 'spd')!;
    expect(canToggleInSimulation(spd)).toBe(false);
    const ignored = applySimulationAction(item.project, { type: 'toggle', deviceId: spd.id });
    expect(ignored.project).toBe(item.project);

    const contactor = item.device;
    const toggled = applySimulationAction(item.project, { type: 'toggle', deviceId: contactor.id });
    expect(switchOf(toggled.project, contactor.id)).toBe('off');
    expect(simulateProject(toggled.project).igaLive).toBe(true);
  });

  it('relocates a 4P device that would overflow its rail', () => {
    const item = project();
    const iga = item.devices.find((device) => device.type === 'iga')!;
    const tooWide = { ...iga, poles: 4 as const, rail: 0, slot: 10 };
    const result = tryUpdateDevice(item, tooWide);
    expect(result.ok).toBe(true);
    if (result.ok) {
      const updated = result.project.devices.find((device) => device.id === iga.id);
      expect(updated).toMatchObject({ type: 'iga', poles: 4, rail: 0, slot: 8 });
    }
  });
});
