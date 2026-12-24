import type {
  BreakerRating,
  CircuitUse,
  DwellingGrade,
  EnclosureModules,
  IkRating,
  IpRating,
  Section,
  SupplySystem,
} from './types';

/**
 * Reference data used by the REBT engine.
 *
 * Scope: low-voltage interior installations in Spain under RD 842/2002 (REBT).
 * The tables below are an orientative summary for prototyping. They do not
 * replace the official consolidated text, UNE standards or a signed project.
 */

export const MODULES_PER_ROW = 12;
export const MODULE_WIDTH_MM = 18;

/** Copper conductivity used for voltage-drop estimates (m / Ω·mm²). */
export const COPPER_GAMMA = 56;
/** Linear reactance of small-section copper cables (Ω/m). */
export const CABLE_REACTANCE = 0.00008;

export const MAX_CIRCUITS_PER_RCD = 5;
export const MIN_BREAKING_CAPACITY = 4.5;

export const DWELLING_REQUIRED_CODES = ['C1', 'C2', 'C3', 'C4', 'C5'] as const;

export const DWELLING_MIN_POWER: Record<DwellingGrade, number> = {
  basic: 5750,
  elevated: 9200,
};

export const DWELLING_MIN_IGA: Record<DwellingGrade, number> = {
  basic: 25,
  elevated: 40,
};

export const ENCLOSURE_OPTIONS: readonly EnclosureModules[] = [24, 36, 48];
export const IP_OPTIONS: readonly IpRating[] = ['IP20', 'IP30', 'IP40', 'IP54'];
export const IK_OPTIONS: readonly IkRating[] = ['IK05', 'IK07', 'IK08', 'IK10'];
export const MIN_IP: IpRating = 'IP30';
export const MIN_IK: IkRating = 'IK07';

export function nominalVoltage(system: SupplySystem): 230 | 400 {
  return system === 'tri' ? 400 : 230;
}

export function rowsForEnclosure(modules: EnclosureModules): number {
  return modules / MODULES_PER_ROW;
}

/**
 * ITC-BT-19, table 1 (copper, PVC, method B1, 40 °C, no grouping).
 * Two loaded conductors for single-phase circuits; three for three-phase.
 */
export const AMPACITY_B1_PVC: Record<'two' | 'three', Record<Section, number>> = {
  two: {
    1.5: 15,
    2.5: 21,
    4: 27,
    6: 36,
    10: 50,
    16: 66,
    25: 84,
  },
  three: {
    1.5: 13.5,
    2.5: 18.5,
    4: 24,
    6: 31,
    10: 44,
    16: 56,
    25: 73,
  },
};

export interface StandardCircuit {
  code: string;
  rating: BreakerRating;
  section: Section;
  use: CircuitUse;
  nameKey: string;
}

/** ITC-BT-25, table 1: standard dwelling circuits C1–C12. */
export const STANDARD_CIRCUITS: Record<string, StandardCircuit> = {
  C1: { code: 'C1', rating: 10, section: 1.5, use: 'lighting', nameKey: 'circuits.c1' },
  C2: { code: 'C2', rating: 16, section: 2.5, use: 'other', nameKey: 'circuits.c2' },
  C3: { code: 'C3', rating: 25, section: 6, use: 'other', nameKey: 'circuits.c3' },
  C4: { code: 'C4', rating: 20, section: 4, use: 'other', nameKey: 'circuits.c4' },
  C5: { code: 'C5', rating: 16, section: 2.5, use: 'other', nameKey: 'circuits.c5' },
  C6: { code: 'C6', rating: 10, section: 1.5, use: 'lighting', nameKey: 'circuits.c6' },
  C7: { code: 'C7', rating: 16, section: 2.5, use: 'other', nameKey: 'circuits.c7' },
  C8: { code: 'C8', rating: 25, section: 6, use: 'other', nameKey: 'circuits.c8' },
  C9: { code: 'C9', rating: 25, section: 6, use: 'other', nameKey: 'circuits.c9' },
  C10: { code: 'C10', rating: 16, section: 2.5, use: 'other', nameKey: 'circuits.c10' },
  C11: { code: 'C11', rating: 10, section: 1.5, use: 'other', nameKey: 'circuits.c11' },
  C12: { code: 'C12', rating: 16, section: 2.5, use: 'other', nameKey: 'circuits.c12' },
};

export function standardCircuitForCode(code: string): StandardCircuit | undefined {
  return STANDARD_CIRCUITS[code.trim().toUpperCase()];
}

export function ipNumber(value: IpRating): number {
  return Number.parseInt(value.slice(2), 10);
}

export function ikNumber(value: IkRating): number {
  return Number.parseInt(value.slice(2), 10);
}

export const CHECK_STANDARDS = {
  igaPresent: 'ITC-BT-17 §1.2',
  igaRating: 'ITC-BT-17 §1.2 / ITC-BT-25 §2.1',
  igaBreaking: 'ITC-BT-17 §1.3 / ITC-BT-22',
  mcbBreaking: 'ITC-BT-17 §1.3 / ITC-BT-22',
  magneticTrip: 'ITC-BT-22 §1.2 / UNE-EN 60898-1',
  selectivity: 'Buenas prácticas / ITC-BT-17',
  earthingConductor: 'ITC-BT-18 Tabla 1',
  earthingElectrode: 'ITC-BT-18 §2 / ITC-BT-24 Tabla 1',
  earthingCoordination: 'ITC-BT-24 §3 / ITC-BT-08',
  rcdPresent: 'ITC-BT-17 §1.2',
  rcdCoverage: 'ITC-BT-17 §1.2 / ITC-BT-24',
  rcdMaxCircuits: 'ITC-BT-25 §2.1',
  rcdSensitivity: 'ITC-BT-25 §2.1 / ITC-BT-24',
  rcdRating: 'ITC-BT-25 §2.1',
  rcdRatingGeneral: 'ITC-BT-17 §1.2',
  rcdType: 'ITC-BT-24',
  circuitsPresent: 'ITC-BT-17 §1.2',
  circuitsPhase: 'ITC-BT-17 §1.3',
  loadCurrent: 'ITC-BT-22 §1.2',
  ampacity: 'ITC-BT-22 §1.2 / ITC-BT-19 §2.2.3',
  voltageDrop: 'ITC-BT-19 §2.2.2',
  minSection: 'ITC-BT-25 Tabla 1',
  standardRating: 'ITC-BT-25 Tabla 1',
  spd: 'ITC-BT-23 §3.2 / ITC-BT-17 §1.2',
  dwellingCircuits: 'ITC-BT-25 §2.3 / Tabla 1',
  dwellingPower: 'ITC-BT-10 §2.2',
  enclosureCapacity: 'ITC-BT-17 §1.2',
  enclosureIp: 'ITC-BT-17 §1.2',
  enclosureIk: 'ITC-BT-17 §1.2',
  enclosureHeight: 'ITC-BT-17 §1.1',
  enclosureLocation: 'ITC-BT-17 §1.1',
  enclosureReserve: 'Buenas prácticas',
} as const;
