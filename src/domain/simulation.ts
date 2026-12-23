import { circuitCurrent, clamp, getMcbs } from './calc';
import { createId } from './ids';
import type {
  ContactorDevice,
  Device,
  IgaDevice,
  McbDevice,
  Project,
  RcdDevice,
  SimEvent,
  SpdDevice,
  SwitchState,
} from './types';

export const MIN_LOAD_FACTOR = 0.5;
export const MAX_LOAD_FACTOR = 1.5;
export const LOAD_FACTOR_STEP = 0.05;

export type SimulationAction =
  | { type: 'toggle'; deviceId: string }
  | { type: 'setLoadFactor'; loadFactor: number }
  | { type: 'reset' };

export interface SimulationResult {
  project: Project;
  events: SimEvent[];
}

export interface SimCircuitReading {
  deviceId: string;
  code: string;
  state: SwitchState;
  energized: boolean;
  tripped: boolean;
  current: number;
  potentialCurrent: number;
  nominalCurrent: number;
  loadPercent: number;
  power: number;
}

export interface SimulationSnapshot {
  hasIga: boolean;
  igaLive: boolean;
  igaState: SwitchState;
  igaRating: number | null;
  totalCurrent: number;
  totalPower: number;
  igaLoadPercent: number;
  loadFactor: number;
  circuits: SimCircuitReading[];
}

export function primaryIga(project: Project): IgaDevice | null {
  return project.devices.find((device): device is IgaDevice => device.type === 'iga') ?? null;
}

export function switchOf(project: Project, deviceId: string): SwitchState {
  return project.simulation.switches[deviceId] ?? 'on';
}

function rcdPathIsOn(
  project: Project,
  rcdId: string | null,
  switches: Record<string, SwitchState>,
): boolean {
  if (!rcdId) return true;
  const rcd = project.devices.find(
    (device): device is RcdDevice => device.type === 'rcd' && device.id === rcdId,
  );
  if (!rcd) return true;
  return (switches[rcd.id] ?? 'on') === 'on';
}

export function isIgaLive(project: Project, switches = project.simulation.switches): boolean {
  const iga = primaryIga(project);
  return iga !== null && (switches[iga.id] ?? 'on') === 'on';
}

export function isRcdLive(
  project: Project,
  rcd: RcdDevice,
  switches = project.simulation.switches,
): boolean {
  return isIgaLive(project, switches) && (switches[rcd.id] ?? 'on') === 'on';
}

export function isMcbEnergized(
  project: Project,
  mcb: McbDevice,
  switches = project.simulation.switches,
): boolean {
  return (
    isIgaLive(project, switches) &&
    (switches[mcb.id] ?? 'on') === 'on' &&
    rcdPathIsOn(project, mcb.rcdId, switches)
  );
}

export function isSpdActive(project: Project, switches = project.simulation.switches): boolean {
  return isIgaLive(project, switches);
}

export function isContactorLive(
  project: Project,
  contactor: ContactorDevice,
  switches = project.simulation.switches,
): boolean {
  return isIgaLive(project, switches) && (switches[contactor.id] ?? 'on') === 'on';
}

export function isDeviceLive(
  project: Project,
  device: Device,
  switches = project.simulation.switches,
): boolean {
  switch (device.type) {
    case 'iga':
      return isIgaLive(project, switches);
    case 'rcd':
      return isRcdLive(project, device, switches);
    case 'mcb':
      return isMcbEnergized(project, device, switches);
    case 'spd':
      return isSpdActive(project, switches);
    case 'contactor':
      return isContactorLive(project, device, switches);
  }
}

export function canToggleInSimulation(device: Device): boolean {
  return device.type !== 'spd';
}

export function simulateProject(project: Project): SimulationSnapshot {
  const iga = primaryIga(project);
  const switches = project.simulation.switches;
  const loadFactor = clamp(
    project.simulation.loadFactor,
    MIN_LOAD_FACTOR,
    MAX_LOAD_FACTOR,
  );
  const igaLive = iga !== null && (switches[iga.id] ?? 'on') === 'on';

  const circuits: SimCircuitReading[] = getMcbs(project).map((mcb) => {
    const state = switches[mcb.id] ?? 'on';
    const energized = isMcbEnergized(project, mcb, switches);
    const potentialCurrent = circuitCurrent(mcb) * loadFactor;
    const current = energized ? potentialCurrent : 0;
    return {
      deviceId: mcb.id,
      code: mcb.code,
      state,
      energized,
      tripped: state === 'tripped',
      current,
      potentialCurrent,
      nominalCurrent: mcb.rating,
      loadPercent: mcb.rating > 0 ? (potentialCurrent / mcb.rating) * 100 : 0,
      power: energized ? mcb.power * loadFactor : 0,
    };
  });

  const totalCurrent = circuits.reduce((sum, circuit) => sum + circuit.current, 0);
  const totalPower = circuits.reduce((sum, circuit) => sum + circuit.power, 0);
  const igaRating = iga ? iga.rating : null;

  return {
    hasIga: iga !== null,
    igaLive,
    igaState: iga ? (switches[iga.id] ?? 'on') : 'off',
    igaRating,
    totalCurrent,
    totalPower,
    igaLoadPercent: igaRating ? (totalCurrent / igaRating) * 100 : 0,
    loadFactor,
    circuits,
  };
}

/** Caps load factor to the simulator range and rounds to the slider step. */
export function normalizeLoadFactor(value: number): number {
  const clamped = clamp(value, MIN_LOAD_FACTOR, MAX_LOAD_FACTOR);
  const stepped = Math.round(clamped / LOAD_FACTOR_STEP) * LOAD_FACTOR_STEP;
  return Math.round(stepped * 100) / 100;
}

function propagateTrips(project: Project, now: number): SimulationResult {
  const switches: Record<string, SwitchState> = { ...project.simulation.switches };
  for (const device of project.devices) {
    if (!(device.id in switches)) switches[device.id] = 'on';
  }

  const iga = primaryIga(project);
  const events: SimEvent[] = [];
  const loadFactor = normalizeLoadFactor(project.simulation.loadFactor);

  if (!iga || switches[iga.id] !== 'on') {
    return {
      project: { ...project, simulation: { loadFactor: project.simulation.loadFactor, switches } },
      events,
    };
  }

  for (const mcb of getMcbs(project)) {
    if (switches[mcb.id] !== 'on') continue;
    if (!rcdPathIsOn(project, mcb.rcdId, switches)) continue;
    const current = circuitCurrent(mcb) * loadFactor;
    if (current > mcb.rating + 1e-6) {
      switches[mcb.id] = 'tripped';
      events.push({
        id: createId('evt'),
        time: now,
        code: 'mcbTripped',
        deviceId: mcb.id,
        deviceLabel: mcb.code,
        current,
        rating: mcb.rating,
      });
    }
  }

  let remaining = 0;
  for (const mcb of getMcbs(project)) {
    if (switches[mcb.id] !== 'on') continue;
    if (!rcdPathIsOn(project, mcb.rcdId, switches)) continue;
    remaining += circuitCurrent(mcb) * loadFactor;
  }

  if (remaining > iga.rating + 1e-6) {
    switches[iga.id] = 'tripped';
    events.push({
      id: createId('evt'),
      time: now,
      code: 'igaTripped',
      deviceId: iga.id,
      deviceLabel: iga.label,
      current: remaining,
      rating: iga.rating,
    });
  }

  return {
    project: {
      ...project,
      simulation: {
        loadFactor: project.simulation.loadFactor,
        switches,
      },
      updatedAt: new Date(now).toISOString(),
    },
    events,
  };
}

export function applySimulationAction(
  project: Project,
  action: SimulationAction,
  now = Date.now(),
): SimulationResult {
  if (action.type === 'setLoadFactor') {
    const loadFactor = normalizeLoadFactor(action.loadFactor);
    const next = {
      ...project,
      simulation: { ...project.simulation, loadFactor },
      updatedAt: new Date(now).toISOString(),
    };
    return propagateTrips(next, now);
  }

  if (action.type === 'reset') {
    const switches: Record<string, SwitchState> = Object.fromEntries(
      project.devices.map((device) => [device.id, 'on' as SwitchState]),
    );
    const next: Project = {
      ...project,
      simulation: { loadFactor: 1, switches },
      updatedAt: new Date(now).toISOString(),
    };
    return propagateTrips(next, now);
  }

  const device = project.devices.find((item) => item.id === action.deviceId);
  if (!device || device.type === 'spd') return { project, events: [] };

  const switches: Record<string, SwitchState> = { ...project.simulation.switches };
  const current = switches[device.id] ?? 'on';
  switches[device.id] = current === 'on' ? 'off' : 'on';

  const next: Project = {
    ...project,
    simulation: { ...project.simulation, switches },
    updatedAt: new Date(now).toISOString(),
  };

  if (device.type === 'contactor') return { project: next, events: [] };
  return propagateTrips(next, now);
}

export function isDeviceTypeSimulated(device: Device): device is
  | IgaDevice
  | RcdDevice
  | McbDevice
  | ContactorDevice
  | SpdDevice {
  return true;
}
