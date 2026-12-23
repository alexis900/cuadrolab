import { circuitCurrent, getMcbs, getRcds } from './calc';
import { nominalVoltage } from './rebt';
import type {
  Device,
  IgaDevice,
  LoadSimulationState,
  McbDevice,
  Project,
  RcdDevice,
} from './types';

export const MAX_SIMULATED_POWER = 60_000;

export type LoadPreset = 'nominal' | 'peak' | 'lighting' | 'off';
export const LOAD_PRESETS: readonly LoadPreset[] = ['nominal', 'peak', 'lighting', 'off'];

export type CircuitLoadStatus = 'ok' | 'warn' | 'over' | 'off';
export type LoadTone = 'ok' | 'warn' | 'over';

export interface TypicalLoad {
  id: string;
  watts: number;
  nameKey: string;
}

/**
 * Common appliances that can be "plugged" into any circuit of the simulator.
 * Loads are added on top of the circuit's current simulated power so scenarios
 * such as a water heater on the lighting circuit can be tested safely.
 */
export const TYPICAL_LOADS: readonly TypicalLoad[] = [
  { id: 'waterHeater', watts: 2000, nameKey: 'loads.appliances.waterHeater' },
  { id: 'oven', watts: 2500, nameKey: 'loads.appliances.oven' },
  { id: 'hob', watts: 2500, nameKey: 'loads.appliances.hob' },
  { id: 'airConditioner', watts: 1800, nameKey: 'loads.appliances.airConditioner' },
  { id: 'washingMachine', watts: 2000, nameKey: 'loads.appliances.washingMachine' },
  { id: 'dryer', watts: 2500, nameKey: 'loads.appliances.dryer' },
  { id: 'radiator', watts: 1500, nameKey: 'loads.appliances.radiator' },
  { id: 'hairDryer', watts: 1800, nameKey: 'loads.appliances.hairDryer' },
];

export interface LoadCircuitReading {
  deviceId: string;
  code: string;
  connected: boolean;
  /** Power set in the simulator before applying the connection state. */
  setpointPower: number;
  /** Power actually drawn (0 when disconnected). */
  simulatedPower: number;
  current: number;
  rating: number;
  utilizationPercent: number;
  status: CircuitLoadStatus;
  maxPower: number;
  step: number;
}

export interface RcdLoadReading {
  rcdId: string;
  label: string;
  rating: number;
  current: number;
  utilizationPercent: number;
  circuitCount: number;
  overloaded: boolean;
  tone: LoadTone;
}

export interface LoadSimulationResult {
  circuits: LoadCircuitReading[];
  totalPower: number;
  totalCurrent: number;
  activeCount: number;
  totalCount: number;
  hasIga: boolean;
  igaRating: number | null;
  igaUtilizationPercent: number;
  igaOverloaded: boolean;
  igaTone: LoadTone;
  marginCurrent: number | null;
  overloadedCircuits: string[];
  status: 'ok' | 'over';
  rcdLoads: RcdLoadReading[];
}

function byPosition<T extends Device>(devices: T[]): T[] {
  return [...devices].sort((a, b) => a.rail - b.rail || a.slot - b.slot);
}

/** Power that would trip the MCB at its rated current, for the circuit's cos φ. */
export function limitPowerFor(mcb: McbDevice): number {
  const voltageFactor =
    mcb.phaseSystem === 'tri'
      ? Math.sqrt(3) * nominalVoltage('tri')
      : nominalVoltage('mono');
  return mcb.rating * voltageFactor * Math.max(0.1, mcb.cosPhi);
}

/** Slider step: fine for small loads, coarser for large ones. */
export function powerStepFor(mcb: McbDevice): number {
  const raw = Math.max(mcb.power * 1.5, limitPowerFor(mcb) * 1.5, 1000);
  return raw <= 3000 ? 25 : 50;
}

/** Maximum power selectable for a circuit: 150 % of its rated capacity. */
export function maxSimulatedPowerFor(mcb: McbDevice): number {
  const step = powerStepFor(mcb);
  const raw = Math.max(mcb.power * 1.5, limitPowerFor(mcb) * 1.5, 1000);
  return Math.ceil(raw / step) * step;
}

export function simulatePowerFor(project: Project, mcb: McbDevice): number {
  const stored = project.loadSimulation.powers[mcb.id];
  const value = typeof stored === 'number' && Number.isFinite(stored) ? stored : mcb.power;
  return Math.min(maxSimulatedPowerFor(mcb), Math.max(0, value));
}

export function isLoadConnected(project: Project, mcb: McbDevice): boolean {
  const stored = project.loadSimulation.connected[mcb.id];
  return stored === undefined ? true : stored;
}

function circuitTone(current: number, rating: number): LoadTone {
  if (rating <= 0) return 'ok';
  const utilization = (current / rating) * 100;
  if (utilization > 100 + 0.001) return 'over';
  if (utilization >= 80) return 'warn';
  return 'ok';
}

function rcdReading(load: RcdLoadReading): RcdLoadReading {
  return { ...load, tone: circuitTone(load.current, load.rating), overloaded: load.current > load.rating + 0.001 };
}

/** Evaluates the whole panel under the current simulated load scenario. */
export function simulateLoads(project: Project): LoadSimulationResult {
  const mcbs = byPosition(getMcbs(project));
  const rcds = byPosition(getRcds(project));
  const iga = project.devices.find((device): device is IgaDevice => device.type === 'iga') ?? null;

  const circuits: LoadCircuitReading[] = mcbs.map((mcb) => {
    const connected = isLoadConnected(project, mcb);
    const setpointPower = simulatePowerFor(project, mcb);
    const simulatedPower = connected ? setpointPower : 0;
    const current =
      simulatedPower > 0
        ? circuitCurrent({
            power: simulatedPower,
            cosPhi: mcb.cosPhi,
            phaseSystem: mcb.phaseSystem,
          })
        : 0;
    const utilizationPercent = mcb.rating > 0 ? (current / mcb.rating) * 100 : 0;
    const status: CircuitLoadStatus =
      !connected || simulatedPower <= 0 ? 'off' : circuitTone(current, mcb.rating);
    return {
      deviceId: mcb.id,
      code: mcb.code,
      connected,
      setpointPower,
      simulatedPower,
      current,
      rating: mcb.rating,
      utilizationPercent,
      status,
      maxPower: maxSimulatedPowerFor(mcb),
      step: powerStepFor(mcb),
    };
  });

  const totalPower = circuits.reduce((sum, circuit) => sum + circuit.simulatedPower, 0);
  const totalCurrent = circuits.reduce((sum, circuit) => sum + circuit.current, 0);
  const activeCount = circuits.filter((circuit) => circuit.status !== 'off').length;
  const overloadedCircuits = circuits
    .filter((circuit) => circuit.status === 'over')
    .map((circuit) => circuit.code);

  const igaRating = iga ? iga.rating : null;
  const igaUtilizationPercent = igaRating ? (totalCurrent / igaRating) * 100 : 0;
  const igaOverloaded = igaRating !== null && totalCurrent > igaRating + 0.001;
  const igaTone: LoadTone =
    igaRating === null ? 'ok' : igaOverloaded ? 'over' : igaUtilizationPercent >= 80 ? 'warn' : 'ok';

  const rcdLoads: RcdLoadReading[] = rcds.map((rcd: RcdDevice) => {
    const assigned = circuits.filter((circuit) => {
      const mcb = mcbs.find((item) => item.id === circuit.deviceId);
      return mcb?.rcdId === rcd.id;
    });
    const current = assigned.reduce((sum, circuit) => sum + circuit.current, 0);
    return rcdReading({
      rcdId: rcd.id,
      label: rcd.label,
      rating: rcd.rating,
      current,
      utilizationPercent: rcd.rating > 0 ? (current / rcd.rating) * 100 : 0,
      circuitCount: assigned.length,
      overloaded: false,
      tone: 'ok',
    });
  });

  return {
    circuits,
    totalPower,
    totalCurrent,
    activeCount,
    totalCount: circuits.length,
    hasIga: iga !== null,
    igaRating,
    igaUtilizationPercent,
    igaOverloaded,
    igaTone,
    marginCurrent: igaRating !== null ? igaRating - totalCurrent : null,
    overloadedCircuits,
    status: igaOverloaded || overloadedCircuits.length > 0 ? 'over' : 'ok',
    rcdLoads,
  };
}

function withLoadSimulation(project: Project, loadSimulation: LoadSimulationState): Project {
  return {
    ...project,
    loadSimulation,
    updatedAt: new Date().toISOString(),
  };
}

function findMcb(project: Project, mcbId: string): McbDevice | null {
  const device = project.devices.find((item) => item.id === mcbId);
  return device?.type === 'mcb' ? device : null;
}

export function setSimulatedPower(project: Project, mcbId: string, power: number): Project {
  const mcb = findMcb(project, mcbId);
  if (!mcb) return project;
  const clamped = Math.min(MAX_SIMULATED_POWER, Math.max(0, Math.round(power)));
  return withLoadSimulation(project, {
    ...project.loadSimulation,
    powers: { ...project.loadSimulation.powers, [mcbId]: clamped },
  });
}

export function setLoadConnected(project: Project, mcbId: string, connected: boolean): Project {
  const mcb = findMcb(project, mcbId);
  if (!mcb) return project;
  return withLoadSimulation(project, {
    ...project.loadSimulation,
    connected: { ...project.loadSimulation.connected, [mcbId]: connected },
  });
}

/**
 * "Plugs" an appliance into a circuit: its power is added on top of the current
 * simulated load and the circuit is connected.
 */
export function plugTypicalLoad(project: Project, mcbId: string, watts: number): Project {
  const mcb = findMcb(project, mcbId);
  if (!mcb) return project;
  const currentSetpoint = simulatePowerFor(project, mcb);
  const nextPower = Math.min(maxSimulatedPowerFor(mcb), currentSetpoint + Math.max(0, watts));
  return withLoadSimulation(project, {
    powers: { ...project.loadSimulation.powers, [mcbId]: nextPower },
    connected: { ...project.loadSimulation.connected, [mcbId]: true },
  });
}

export function applyLoadPreset(project: Project, preset: LoadPreset): Project {
  const mcbs = getMcbs(project);
  const powers: Record<string, number> = {};
  const connected: Record<string, boolean> = {};

  for (const mcb of mcbs) {
    const step = powerStepFor(mcb);
    const max = maxSimulatedPowerFor(mcb);
    switch (preset) {
      case 'nominal':
        powers[mcb.id] = Math.min(max, mcb.power);
        connected[mcb.id] = true;
        break;
      case 'peak': {
        const peak = Math.round((mcb.power * 1.25) / step) * step;
        powers[mcb.id] = Math.min(max, peak);
        connected[mcb.id] = true;
        break;
      }
      case 'lighting':
        powers[mcb.id] = Math.min(max, mcb.power);
        connected[mcb.id] = mcb.use === 'lighting';
        break;
      case 'off':
        powers[mcb.id] = Math.min(max, mcb.power);
        connected[mcb.id] = false;
        break;
    }
  }

  return withLoadSimulation(project, { powers, connected });
}
