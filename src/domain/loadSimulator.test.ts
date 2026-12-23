import { describe, expect, it } from 'vitest';
import { createProjectFromTemplate } from './templates';
import {
  LOAD_PRESETS,
  MAX_SIMULATED_POWER,
  TYPICAL_LOADS,
  applyLoadPreset,
  isLoadConnected,
  limitPowerFor,
  maxSimulatedPowerFor,
  plugTypicalLoad,
  setLoadConnected,
  setSimulatedPower,
  simulateLoads,
  simulatePowerFor,
} from './loadSimulator';
import { duplicateProject, removeDevice } from './operations';
import { parseProjectFile, serializeProject } from './serialization';
import type { McbDevice, Project } from './types';

const project = (): Project =>
  createProjectFromTemplate('elevated', new Date('2026-03-01T09:00:00.000Z'));
const blank = (): Project =>
  createProjectFromTemplate('blank', new Date('2026-03-01T09:00:00.000Z'));

function mcbOf(item: Project, code: string): McbDevice {
  const mcb = item.devices.find(
    (device): device is McbDevice => device.type === 'mcb' && device.code === code,
  );
  if (!mcb) throw new Error(`MCB ${code} not found`);
  return mcb;
}

describe('load simulator', () => {
  it('starts from the design power of every circuit', () => {
    const result = simulateLoads(project());
    expect(result.totalCount).toBe(9);
    expect(result.activeCount).toBe(9);
    expect(result.totalPower).toBe(9200);
    expect(result.totalCurrent).toBeCloseTo(40, 6);
    expect(result.igaRating).toBe(40);
    expect(result.igaOverloaded).toBe(false);
    expect(result.igaUtilizationPercent).toBeCloseTo(100, 6);
    expect(result.igaTone).toBe('warn');
    expect(result.marginCurrent).toBeCloseTo(0, 6);
    expect(result.status).toBe('ok');
    expect(result.overloadedCircuits).toEqual([]);
    expect(result.circuits.every((circuit) => circuit.status === 'ok')).toBe(true);
    expect(result.circuits[0]).toMatchObject({
      code: 'C1',
      connected: true,
      setpointPower: 400,
      simulatedPower: 400,
      rating: 10,
    });
    expect(result.rcdLoads.map((rcd) => rcd.label)).toEqual(['ID 1', 'ID 2']);
    expect(result.rcdLoads[0]?.current).toBeCloseTo(27.39, 2);
    expect(result.rcdLoads[1]?.current).toBeCloseTo(12.61, 2);
    expect(result.rcdLoads.every((rcd) => !rcd.overloaded)).toBe(true);
  });

  it('plugging a water heater into lighting overloads C1 and the IGA', () => {
    const base = project();
    const c1 = mcbOf(base, 'C1');
    const item = plugTypicalLoad(base, c1.id, 2000);

    expect(item.loadSimulation.powers[c1.id]).toBe(2400);
    expect(item.loadSimulation.connected[c1.id]).toBe(true);

    const result = simulateLoads(item);
    const first = result.circuits.find((circuit) => circuit.code === 'C1')!;
    expect(first.simulatedPower).toBe(2400);
    expect(first.current).toBeCloseTo(10.4348, 3);
    expect(first.utilizationPercent).toBeGreaterThan(100);
    expect(first.status).toBe('over');

    expect(result.totalPower).toBe(11200);
    expect(result.totalCurrent).toBeCloseTo(48.6957, 3);
    expect(result.igaOverloaded).toBe(true);
    expect(result.igaTone).toBe('over');
    expect(result.status).toBe('over');
    expect(result.overloadedCircuits).toEqual(['C1']);
    expect(result.marginCurrent).toBeCloseTo(-8.6957, 3);
    // ID 1 remains below its 40 A rating but reaches the warning band (90 %).
    expect(result.rcdLoads[0]?.overloaded).toBe(false);
    expect(result.rcdLoads[0]?.tone).toBe('warn');
    expect(result.rcdLoads[0]?.current).toBeCloseTo(36.087, 2);
  });

  it('can overload a differential by adding an appliance to one of its circuits', () => {
    const base = project();
    const c1 = mcbOf(base, 'C1');
    const item = plugTypicalLoad(base, c1.id, 4000);
    const result = simulateLoads(item);
    expect(result.circuits.find((circuit) => circuit.code === 'C1')?.setpointPower).toBe(
      maxSimulatedPowerFor(c1),
    );
    expect(result.rcdLoads[0]?.current).toBeGreaterThan(40);
    expect(result.rcdLoads[0]?.overloaded).toBe(true);
    expect(result.rcdLoads[0]?.tone).toBe('over');
  });

  it('switches circuits on and off without losing their setpoint', () => {
    const base = project();
    const c2 = mcbOf(base, 'C2');
    const tuned = setSimulatedPower(base, c2.id, 1600);
    const before = simulateLoads(tuned).circuits.find((circuit) => circuit.code === 'C2')!;
    expect(before.current).toBeCloseTo(6.9565, 3);
    expect(before.status).toBe('ok');

    const off = setLoadConnected(tuned, c2.id, false);
    expect(isLoadConnected(off, c2)).toBe(false);
    const offResult = simulateLoads(off);
    const offC2 = offResult.circuits.find((circuit) => circuit.code === 'C2')!;
    expect(offC2.setpointPower).toBe(1600);
    expect(offC2.simulatedPower).toBe(0);
    expect(offC2.current).toBe(0);
    expect(offC2.status).toBe('off');
    expect(offResult.activeCount).toBe(8);
    expect(offResult.totalPower).toBe(9200 - 1100);

    const backOn = setLoadConnected(off, c2.id, true);
    const backC2 = simulateLoads(backOn).circuits.find((circuit) => circuit.code === 'C2')!;
    expect(backC2.simulatedPower).toBe(1600);
    expect(backC2.current).toBeCloseTo(6.9565, 3);
  });

  it('clamps the power slider range and stored values', () => {
    const base = project();
    const c1 = mcbOf(base, 'C1');
    expect(limitPowerFor(c1)).toBeCloseTo(2300, 5);
    expect(maxSimulatedPowerFor(c1)).toBe(3450);
    expect(3450 / limitPowerFor(c1)).toBeCloseTo(1.5, 2);

    const zero = setSimulatedPower(base, c1.id, -50);
    expect(simulatePowerFor(zero, c1)).toBe(0);

    const huge = setSimulatedPower(base, c1.id, 999_999);
    expect(huge.loadSimulation.powers[c1.id]).toBe(MAX_SIMULATED_POWER);
    const reading = simulateLoads(huge).circuits.find((circuit) => circuit.code === 'C1')!;
    expect(reading.setpointPower).toBe(3450);
    expect(reading.current).toBeCloseTo(15, 5);
    expect(reading.status).toBe('over');
    expect(setSimulatedPower(base, 'missing', 100)).toBe(base);
  });

  it('applies the nominal, peak, lighting-only and all-off presets', () => {
    const base = project();
    expect(LOAD_PRESETS).toEqual(['nominal', 'peak', 'lighting', 'off']);

    const off = simulateLoads(applyLoadPreset(base, 'off'));
    expect(off.totalPower).toBe(0);
    expect(off.totalCurrent).toBe(0);
    expect(off.activeCount).toBe(0);
    expect(off.igaUtilizationPercent).toBe(0);
    expect(off.igaTone).toBe('ok');
    expect(off.status).toBe('ok');
    expect(off.circuits.every((circuit) => circuit.status === 'off')).toBe(true);

    const nominal = simulateLoads(applyLoadPreset(applyLoadPreset(base, 'off'), 'nominal'));
    expect(nominal.totalPower).toBe(9200);
    expect(nominal.activeCount).toBe(9);
    expect(nominal.status).toBe('ok');

    const peakProject = applyLoadPreset(base, 'peak');
    const peak = simulateLoads(peakProject);
    expect(peak.totalPower).toBeGreaterThan(11000);
    expect(peak.totalCurrent).toBeCloseTo(peak.totalPower / 230, 5);
    expect(peak.igaOverloaded).toBe(true);
    expect(peak.status).toBe('over');
    expect(peak.overloadedCircuits).toEqual([]);
    expect(peak.igaTone).toBe('over');

    const lightingProject = applyLoadPreset(base, 'lighting');
    const lighting = simulateLoads(lightingProject);
    expect(lighting.activeCount).toBe(1);
    expect(lighting.circuits.find((circuit) => circuit.code === 'C1')?.connected).toBe(true);
    expect(lighting.circuits.find((circuit) => circuit.code === 'C2')?.connected).toBe(false);
    expect(lighting.totalPower).toBe(400);
    expect(lighting.totalCurrent).toBeCloseTo(1.739, 3);
    expect(lighting.status).toBe('ok');
    expect(lighting.igaTone).toBe('ok');
  });

  it('handles projects without IGA or without circuits', () => {
    const base = project();
    const withoutIga: Project = {
      ...base,
      devices: base.devices.filter((device) => device.type !== 'iga'),
    };
    const result = simulateLoads(withoutIga);
    expect(result.hasIga).toBe(false);
    expect(result.igaRating).toBeNull();
    expect(result.marginCurrent).toBeNull();
    expect(result.igaOverloaded).toBe(false);
    expect(result.igaTone).toBe('ok');
    expect(result.status).toBe('ok');

    const overloaded = plugTypicalLoad(withoutIga, mcbOf(withoutIga, 'C1').id, 2000);
    const overloadedResult = simulateLoads(overloaded);
    expect(overloadedResult.hasIga).toBe(false);
    expect(overloadedResult.overloadedCircuits).toEqual(['C1']);
    expect(overloadedResult.status).toBe('over');

    const empty = simulateLoads(blank());
    expect(empty.totalCount).toBe(0);
    expect(empty.circuits).toEqual([]);
    expect(empty.rcdLoads).toEqual([]);
    expect(empty.totalPower).toBe(0);
    expect(empty.status).toBe('ok');
  });

  it('exposes a catalogue of typical appliances', () => {
    expect(TYPICAL_LOADS.map((load) => load.id)).toContain('waterHeater');
    expect(TYPICAL_LOADS.find((load) => load.id === 'waterHeater')?.watts).toBe(2000);
    expect(TYPICAL_LOADS.every((load) => load.watts > 0 && load.nameKey.startsWith('loads.appliances.'))).toBe(
      true,
    );
  });

  it('persists the scenario in exports, project copies and project storage', () => {
    const base = project();
    const c1 = mcbOf(base, 'C1');
    const c2 = mcbOf(base, 'C2');
    const edited = setLoadConnected(plugTypicalLoad(base, c1.id, 2000), c2.id, false);

    // Export + import keeps the simulated scenario attached to the new MCB ids.
    const json = serializeProject(edited, 'Escenario');
    const parsed = parseProjectFile(json);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    const parsedC1 = mcbOf(parsed.project, 'C1');
    const parsedC2 = mcbOf(parsed.project, 'C2');
    expect(parsed.project.loadSimulation.powers[parsedC1.id]).toBe(2400);
    expect(parsed.project.loadSimulation.connected[parsedC2.id]).toBe(false);
    expect(simulateLoads(parsed.project).totalPower).toBe(11200 - 1100);

    // Duplicating a project remaps the keys to the copied devices.
    const copy = duplicateProject(edited, 'Copia', new Date('2026-03-02T09:00:00.000Z'));
    const copyC1 = mcbOf(copy, 'C1');
    const copyC2 = mcbOf(copy, 'C2');
    expect(copyC1.id).not.toBe(c1.id);
    expect(copy.loadSimulation.powers[copyC1.id]).toBe(2400);
    expect(copy.loadSimulation.connected[copyC2.id]).toBe(false);
    expect(copy.loadSimulation.powers[c1.id]).toBeUndefined();
    expect(simulateLoads(copy).totalPower).toBe(11200 - 1100);

    // Removing a device prunes its simulator entries.
    const removed = removeDevice(edited, c1.id);
    expect(removed.ok).toBe(true);
    if (removed.ok) {
      expect(removed.project.loadSimulation.powers[c1.id]).toBeUndefined();
      expect(removed.project.loadSimulation.connected[c1.id]).toBeUndefined();
    }
  });

  it('sanitizes invalid persisted load-simulator data', () => {
    const base = project();
    const c1 = mcbOf(base, 'C1');
    const c2 = mcbOf(base, 'C2');
    const raw = JSON.parse(serializeProject(base, 'Raw')) as Record<string, unknown>;
    raw.loadSimulation = {
      powers: {
        [c1.id]: 123456,
        [c2.id]: 2400,
        ghost: 3000,
        [mcbOf(base, 'C3').id]: 'mucho',
      },
      connected: {
        [c1.id]: 'sí',
        [c2.id]: false,
        ghost: true,
      },
    };
    const parsed = parseProjectFile(JSON.stringify(raw));
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    const parsedC1 = mcbOf(parsed.project, 'C1');
    const parsedC2 = mcbOf(parsed.project, 'C2');
    expect(parsed.project.loadSimulation.powers[parsedC1.id]).toBeUndefined();
    expect(parsed.project.loadSimulation.powers[parsedC2.id]).toBe(2400);
    expect(parsed.project.loadSimulation.powers.ghost).toBeUndefined();
    expect(parsed.project.loadSimulation.connected[parsedC1.id]).toBeUndefined();
    expect(parsed.project.loadSimulation.connected[parsedC2.id]).toBe(false);

    // Older exports without the field fall back to the design power.
    delete raw.loadSimulation;
    const legacy = parseProjectFile(JSON.stringify(raw));
    expect(legacy.ok).toBe(true);
    if (legacy.ok) {
      expect(legacy.project.loadSimulation).toEqual({ powers: {}, connected: {} });
      expect(simulateLoads(legacy.project).totalPower).toBe(9200);
    }
  });
});
