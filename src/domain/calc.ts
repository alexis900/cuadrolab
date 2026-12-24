import {
  CABLE_REACTANCE,
  COPPER_GAMMA,
  MAX_CIRCUITS_PER_RCD,
  correctedAmpacity,
  nominalVoltage,
  standardCircuitForCode,
} from './rebt';
import type {
  CircuitCalculation,
  Device,
  InstallationMethod,
  Insulation,
  McbDevice,
  PhaseId,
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

export function ampacityFor(
  section: Section,
  phaseSystem: SupplySystem,
  options?: {
    installationMethod?: InstallationMethod;
    insulation?: Insulation;
    grouping?: number;
    ambientTempC?: number;
  },
): number {
  return correctedAmpacity(section, phaseSystem, {
    method: options?.installationMethod,
    insulation: options?.insulation,
    grouping: options?.grouping,
    ambientTempC: options?.ambientTempC,
  });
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
    ampacity: ampacityFor(mcb.section, mcb.phaseSystem, mcb),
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
    phase: mcb.phase,
    installationMethod: mcb.installationMethod,
    insulation: mcb.insulation,
    grouping: mcb.grouping,
    ambientTempC: mcb.ambientTempC,
    motorStartFactor: mcb.motorStartFactor,
  };
}

const SECTIONS_ASCENDING: readonly Section[] = [1.5, 2.5, 4, 6, 10, 16, 25];

export interface RecommendedSection {
  section: Section;
  ampacity: number;
  dropPercent: number;
  changed: boolean;
}

/**
 * Smallest standard copper section that simultaneously satisfies In ≤ Iz
 * (with the circuit's installation method, insulation, grouping and ambient
 * temperature) and the voltage-drop limit for its use.
 */
export function recommendedSection(mcb: McbDevice): RecommendedSection | null {
  const standardMinimum = standardCircuitForCode(mcb.code)?.section ?? 0;
  for (const section of SECTIONS_ASCENDING) {
    if (section < standardMinimum) continue;
    const candidate: McbDevice = { ...mcb, section };
    const ampacity = ampacityFor(section, candidate.phaseSystem, candidate);
    const drop = voltageDrop(candidate);
    if (ampacity + 0.001 >= candidate.rating && drop.percent <= drop.limitPercent + 0.001) {
      return {
        section,
        ampacity,
        dropPercent: drop.percent,
        changed: section !== mcb.section,
      };
    }
  }
  return null;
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

export type PhaseLoads = Record<PhaseId, number>;

/**
 * Current per phase at the origin. Single-phase circuits add to their
 * assigned phase (L1 on single-phase supplies); three-phase circuits add their
 * line current to all three phases. The demand current is the highest phase.
 */
export function phaseCurrents(project: Project): PhaseLoads {
  const loads: PhaseLoads = { L1: 0, L2: 0, L3: 0 };
  for (const circuit of getCircuits(project)) {
    if (project.system === 'mono') {
      loads.L1 += circuit.current;
    } else if (circuit.phaseSystem === 'tri') {
      loads.L1 += circuit.current;
      loads.L2 += circuit.current;
      loads.L3 += circuit.current;
    } else {
      loads[circuit.phase] += circuit.current;
    }
  }
  return loads;
}

/** Design current at the origin, taken as the most loaded phase. */
export function demandCurrent(project: Project): number {
  const loads = phaseCurrents(project);
  return Math.max(loads.L1, loads.L2, loads.L3);
}

/** Least loaded phase for a new single-phase circuit on a three-phase supply. */
export function nextPhase(project: Project): PhaseId {
  if (project.system === 'mono') return 'L1';
  const loads = phaseCurrents(project);
  return (['L1', 'L2', 'L3'] as const).reduce((best, phase) =>
    loads[phase] < loads[best] ? phase : best,
  );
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
