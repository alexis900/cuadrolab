import {
  AMPACITY_B1_PVC,
  CABLE_REACTANCE,
  COPPER_GAMMA,
  MAX_CIRCUITS_PER_RCD,
  nominalVoltage,
} from './rebt';
import type {
  CircuitCalculation,
  Device,
  McbDevice,
  Project,
  RcdDevice,
  Section,
  SupplySystem,
} from './types';

/** Physical width of a modular device, expressed in 18 mm modules. */
export function deviceModules(device: Device): number {
  switch (device.type) {
    case 'mcb':
      return device.phaseSystem === 'tri' ? 4 : 2;
    case 'iga':
    case 'rcd':
    case 'spd':
    case 'contactor':
      return device.poles;
  }
}

export function circuitCurrent(circuit: Pick<McbDevice, 'power' | 'cosPhi' | 'phaseSystem'>): number {
  const cosPhi = Math.max(0.1, circuit.cosPhi);
  if (circuit.phaseSystem === 'tri') {
    return circuit.power / (Math.sqrt(3) * nominalVoltage('tri') * cosPhi);
  }
  return circuit.power / (nominalVoltage('mono') * cosPhi);
}

export function ampacityFor(section: Section, phaseSystem: SupplySystem): number {
  const loaded = phaseSystem === 'tri' ? 'three' : 'two';
  return AMPACITY_B1_PVC[loaded][section];
}

export interface VoltageDropResult {
  volts: number;
  percent: number;
  limitPercent: number;
}

export function voltageDrop(
  circuit: Pick<
    McbDevice,
    'power' | 'cosPhi' | 'phaseSystem' | 'section' | 'length' | 'use'
  >,
): VoltageDropResult {
  const current = circuitCurrent(circuit);
  const cosPhi = Math.min(1, Math.max(0.1, circuit.cosPhi));
  const sinPhi = Math.sqrt(Math.max(0, 1 - cosPhi * cosPhi));
  const resistancePerMeter = 1 / (COPPER_GAMMA * circuit.section);
  const impedanceFactor = resistancePerMeter * cosPhi + CABLE_REACTANCE * sinPhi;
  const voltage = nominalVoltage(circuit.phaseSystem);
  const geometry = circuit.phaseSystem === 'tri' ? Math.sqrt(3) : 2;
  const volts = geometry * circuit.length * current * impedanceFactor;
  return {
    volts,
    percent: (volts / voltage) * 100,
    limitPercent: circuit.use === 'lighting' ? 3 : 5,
  };
}

export function calculateCircuit(mcb: McbDevice): CircuitCalculation {
  const drop = voltageDrop(mcb);
  return {
    deviceId: mcb.id,
    code: mcb.code,
    name: mcb.name,
    nameKey: mcb.nameKey,
    current: circuitCurrent(mcb),
    ampacity: ampacityFor(mcb.section, mcb.phaseSystem),
    dropVolts: drop.volts,
    dropPercent: drop.percent,
    dropLimitPercent: drop.limitPercent,
    power: mcb.power,
    section: mcb.section,
    rating: mcb.rating,
    length: mcb.length,
    use: mcb.use,
    phaseSystem: mcb.phaseSystem,
    rcdId: mcb.rcdId,
  };
}

export function getMcbs(project: Project): McbDevice[] {
  return project.devices.filter((device): device is McbDevice => device.type === 'mcb');
}

export function getRcds(project: Project): RcdDevice[] {
  return project.devices.filter((device): device is RcdDevice => device.type === 'rcd');
}

export function getCircuits(project: Project): CircuitCalculation[] {
  return getMcbs(project).map(calculateCircuit);
}

export function totalPower(project: Project): number {
  return getMcbs(project).reduce((sum, mcb) => sum + mcb.power, 0);
}

/**
 * Design current at the origin. Three-phase line currents are added
 * arithmetically (conservative hypothesis; phase balancing is not evaluated).
 */
export function demandCurrent(project: Project): number {
  return getCircuits(project).reduce((sum, circuit) => sum + circuit.current, 0);
}

export function usedModules(project: Project): number {
  return project.devices.reduce((sum, device) => sum + deviceModules(device), 0);
}

export function freeModules(project: Project): number {
  return project.enclosureModules - usedModules(project);
}

export function requiredRcdCount(project: Project): number {
  const circuits = getMcbs(project).length;
  if (circuits === 0) return 0;
  if (project.installation === 'dwelling') {
    return Math.ceil(circuits / MAX_CIRCUITS_PER_RCD);
  }
  return 1;
}

export function rcdsWithCircuitCount(
  project: Project,
): Array<{ rcd: RcdDevice; count: number; mcbs: McbDevice[] }> {
  return getRcds(project).map((rcd) => {
    const mcbs = getMcbs(project).filter((mcb) => mcb.rcdId === rcd.id);
    return { rcd, count: mcbs.length, mcbs };
  });
}

export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}
