import type {
  BreakerRating,
  CircuitUse,
  DwellingGrade,
  EnclosureModules,
  IkRating,
  InstallationMethod,
  Insulation,
  IpRating,
  LocationProfile,
  PhaseId,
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
export const IP_OPTIONS: readonly IpRating[] = [
  'IP20',
  'IP30',
  'IP40',
  'IP44',
  'IP54',
  'IP55',
  'IP65',
];
export const IK_OPTIONS: readonly IkRating[] = ['IK05', 'IK07', 'IK08', 'IK10'];
export const MIN_IP: IpRating = 'IP30';
export const MIN_IK: IkRating = 'IK07';

export const INSTALLATION_METHODS: readonly InstallationMethod[] = ['B1', 'B2', 'C', 'E'];
export const INSULATIONS: readonly Insulation[] = ['PVC', 'XLPE'];
export const PHASES: readonly PhaseId[] = ['L1', 'L2', 'L3'];
export const LOCATION_PROFILES: readonly LocationProfile[] = [
  'standard',
  'kitchen',
  'bathroom',
  'garage',
  'wetLocal',
  'evCharging',
];

/** Minimum enclosure IP for each special location profile (ITC-BT-30 / ITC-BT-52). */
export const PROFILE_MIN_IP: Record<LocationProfile, IpRating> = {
  standard: 'IP30',
  kitchen: 'IP40',
  bathroom: 'IP44',
  garage: 'IP40',
  wetLocal: 'IP55',
  evCharging: 'IP55',
};

/** Additional mandatory circuit codes for each location profile. */
export const PROFILE_REQUIRED_CODES: Record<LocationProfile, readonly string[]> = {
  standard: [],
  kitchen: ['C5'],
  bathroom: ['C5'],
  garage: [],
  wetLocal: [],
  evCharging: ['C13'],
};

export function minimumIpForProfile(profile: LocationProfile): IpRating {
  const profileIp = PROFILE_MIN_IP[profile];
  return ipNumber(profileIp) >= ipNumber(MIN_IP) ? profileIp : MIN_IP;
}

export function nominalVoltage(system: SupplySystem): 230 | 400 {
  return system === 'tri' ? 400 : 230;
}

export function rowsForEnclosure(modules: EnclosureModules): number {
  return modules / MODULES_PER_ROW;
}

export type LoadedConductors = 'two' | 'three';

/**
 * Orientative ampacity tables (A) for copper conductors, 40 °C, no grouping.
 * Summarised from ITC-BT-19 table 1 / UNE-HD 60364-5-52 for methods B1, B2,
 * C and E and PVC / XLPE insulation. Two loaded conductors for single-phase
 * circuits, three for three-phase circuits.
 */
export const AMPACITY_TABLES: Record<
  Insulation,
  Record<InstallationMethod, Record<LoadedConductors, Record<Section, number>>>
> = {
  PVC: {
    B1: {
      two: { 1.5: 15, 2.5: 21, 4: 27, 6: 36, 10: 50, 16: 66, 25: 84 },
      three: { 1.5: 13.5, 2.5: 18.5, 4: 24, 6: 31, 10: 44, 16: 56, 25: 73 },
    },
    B2: {
      two: { 1.5: 15, 2.5: 20, 4: 27, 6: 34, 10: 46, 16: 62, 25: 80 },
      three: { 1.5: 13.5, 2.5: 18, 4: 24, 6: 31, 10: 42, 16: 56, 25: 73 },
    },
    C: {
      two: { 1.5: 17.5, 2.5: 24, 4: 32, 6: 41, 10: 57, 16: 76, 25: 96 },
      three: { 1.5: 15.5, 2.5: 21, 4: 28, 6: 36, 10: 50, 16: 68, 25: 89 },
    },
    E: {
      two: { 1.5: 18.5, 2.5: 25, 4: 34, 6: 43, 10: 60, 16: 80, 25: 101 },
      three: { 1.5: 16.5, 2.5: 23, 4: 30, 6: 38, 10: 53, 16: 71, 25: 94 },
    },
  },
  XLPE: {
    B1: {
      two: { 1.5: 19, 2.5: 26, 4: 35, 6: 45, 10: 61, 16: 81, 25: 101 },
      three: { 1.5: 17, 2.5: 23, 4: 30, 6: 39, 10: 54, 16: 73, 25: 95 },
    },
    B2: {
      two: { 1.5: 19, 2.5: 26, 4: 35, 6: 44, 10: 59, 16: 79, 25: 98 },
      three: { 1.5: 17, 2.5: 23, 4: 30, 6: 38, 10: 52, 16: 68, 25: 91 },
    },
    C: {
      two: { 1.5: 23, 2.5: 31, 4: 42, 6: 54, 10: 75, 16: 100, 25: 127 },
      three: { 1.5: 20, 2.5: 28, 4: 37, 6: 48, 10: 66, 16: 88, 25: 112 },
    },
    E: {
      two: { 1.5: 24, 2.5: 33, 4: 45, 6: 58, 10: 80, 16: 107, 25: 135 },
      three: { 1.5: 21, 2.5: 29, 4: 39, 6: 50, 10: 69, 16: 91, 25: 116 },
    },
  },
};

/** ITC-BT-19, table 1 (copper, PVC, method B1, 40 °C, no grouping). */
export const AMPACITY_B1_PVC = AMPACITY_TABLES.PVC.B1;

const AMBIENT_FACTORS: Record<Insulation, readonly number[]> = {
  // Values for 10, 15, ... 60 °C normalised to 1.00 at the 40 °C reference.
  PVC: [1.45, 1.38, 1.3, 1.2, 1.1, 1.05, 1, 0.92, 0.84, 0.75, 0.67],
  XLPE: [1.26, 1.2, 1.15, 1.1, 1.05, 1.02, 1, 0.95, 0.89, 0.84, 0.77],
};

const GROUPING_FACTORS: readonly number[] = [1, 0.8, 0.7, 0.65, 0.6, 0.57];

export function ambientFactor(tempC: number, insulation: Insulation): number {
  const index = Math.min(10, Math.max(0, Math.round((tempC - 10) / 5)));
  return AMBIENT_FACTORS[insulation][index] ?? 1;
}

export function groupingFactor(grouping: number): number {
  const count = Math.min(6, Math.max(1, Math.round(grouping)));
  return GROUPING_FACTORS[count - 1] ?? 1;
}

/** Corrected ampacity after ambient temperature and grouping factors. */
export function correctedAmpacity(
  section: Section,
  phaseSystem: SupplySystem,
  options: {
    method?: InstallationMethod;
    insulation?: Insulation;
    grouping?: number;
    ambientTempC?: number;
  } = {},
): number {
  const loaded: LoadedConductors = phaseSystem === 'tri' ? 'three' : 'two';
  const method = options.method ?? 'B1';
  const insulation = options.insulation ?? 'PVC';
  const base = AMPACITY_TABLES[insulation][method][loaded][section];
  return (
    base *
    ambientFactor(options.ambientTempC ?? 40, insulation) *
    groupingFactor(options.grouping ?? 1)
  );
}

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
  // Dedicated EV charging circuit (ITC-BT-52); orientative 16 A / 6 mm².
  C13: { code: 'C13', rating: 16, section: 6, use: 'other', nameKey: 'circuits.c13' },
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
  spdCoordination: 'ITC-BT-23 §3 / UNE-EN 61643-11',
  rcdSelectivity: 'ITC-BT-24 §4 / UNE-EN 61008-1',
  locationCircuits: 'ITC-BT-30 / ITC-BT-52 / ITC-BT-25',
  locationRcd: 'ITC-BT-24 / ITC-BT-30 / ITC-BT-52',
  phaseBalance: 'ITC-BT-17 / Buenas prácticas',
  motorStart: 'ITC-BT-22 / UNE-EN 60898-1',
  dwellingCircuits: 'ITC-BT-25 §2.3 / Tabla 1',
  dwellingPower: 'ITC-BT-10 §2.2',
  enclosureCapacity: 'ITC-BT-17 §1.2',
  enclosureIp: 'ITC-BT-17 §1.2',
  enclosureIk: 'ITC-BT-17 §1.2',
  enclosureHeight: 'ITC-BT-17 §1.1',
  enclosureLocation: 'ITC-BT-17 §1.1',
  enclosureReserve: 'Buenas prácticas',
} as const;
