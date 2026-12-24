export type InstallationType = 'dwelling' | 'commercial' | 'industrial';
export type DwellingGrade = 'basic' | 'elevated';
export type SupplySystem = 'mono' | 'tri';
export type SupplyLine = 'overhead' | 'underground';
export type EarthingScheme = 'TT' | 'TN-S';
export type LocationRoom =
  | 'entrance'
  | 'hall'
  | 'kitchen'
  | 'living'
  | 'bedroom'
  | 'bathroom'
  | 'garage'
  | 'other';
export type IpRating = 'IP20' | 'IP30' | 'IP40' | 'IP44' | 'IP54' | 'IP55' | 'IP65';
export type IkRating = 'IK05' | 'IK07' | 'IK08' | 'IK10';
export type EnclosureModules = 24 | 36 | 48;

export type Poles = 2 | 4;
export type IgaRating = 25 | 32 | 40 | 50 | 63;
export type BreakingCapacity = 3 | 4.5 | 6 | 10;
export type RcdRating = 25 | 40 | 63;
export type RcdSensitivity = 30 | 300;
export type RcdType = 'A' | 'AC' | 'F' | 'B';
export type BreakerRating = 6 | 10 | 13 | 16 | 20 | 25 | 32 | 40;
export type Curve = 'B' | 'C' | 'D';
export type Section = 1.5 | 2.5 | 4 | 6 | 10 | 16 | 25;
export type CircuitUse = 'lighting' | 'other';
export type SwitchState = 'on' | 'off' | 'tripped';
export type InstallationMethod = 'B1' | 'B2' | 'C' | 'E';
export type Insulation = 'PVC' | 'XLPE';
export type PhaseId = 'L1' | 'L2' | 'L3';
export type LocationProfile =
  | 'standard'
  | 'kitchen'
  | 'bathroom'
  | 'garage'
  | 'wetLocal'
  | 'evCharging';
export type SettingsSection =
  | 'project'
  | 'enclosure'
  | 'location'
  | 'protection'
  | 'document'
  | 'budget';

export type DeviceType = 'iga' | 'rcd' | 'mcb' | 'spd' | 'contactor';

interface DeviceBase {
  id: string;
  rail: number;
  slot: number;
}

export interface IgaDevice extends DeviceBase {
  type: 'iga';
  label: string;
  rating: IgaRating;
  poles: Poles;
  breakingCapacity: BreakingCapacity;
  curve: 'C';
}

export interface RcdDevice extends DeviceBase {
  type: 'rcd';
  label: string;
  rating: RcdRating;
  sensitivity: RcdSensitivity;
  rcdType: RcdType;
  poles: Poles;
  /** Selective (type S) RCD suitable for upstream/downstream coordination. */
  selective: boolean;
  /** 6 mA DC leakage detection (required by ITC-BT-52 for EV charging with type A). */
  dcLeakage6mA: boolean;
}

export interface McbDevice extends DeviceBase {
  type: 'mcb';
  code: string;
  name?: string;
  nameKey?: string;
  rating: BreakerRating;
  curve: Curve;
  breakingCapacity: BreakingCapacity;
  phaseSystem: SupplySystem;
  section: Section;
  length: number;
  power: number;
  cosPhi: number;
  use: CircuitUse;
  rcdId: string | null;
  installationMethod: InstallationMethod;
  insulation: Insulation;
  /** Number of grouped circuits for ampacity correction (1 = no grouping). */
  grouping: number;
  ambientTempC: number;
  /** Phase assigned to a single-phase circuit on a three-phase supply. */
  phase: PhaseId;
  /** Starting current factor for motors (1 = non-motor load). */
  motorStartFactor: number;
}

export interface SpdDevice extends DeviceBase {
  type: 'spd';
  label: string;
  poles: Poles;
  uc: 275 | 320;
  in: 20;
  imax: 20 | 40 | 65;
  up: 1.5 | 2.5;
  spdType: 1 | 2 | 3;
}

export interface ContactorDevice extends DeviceBase {
  type: 'contactor';
  label: string;
  rating: 25 | 40 | 63;
  poles: Poles;
  coilVoltage: 230;
}

export type Device = IgaDevice | RcdDevice | McbDevice | SpdDevice | ContactorDevice;

export interface ProjectSimulation {
  loadFactor: number;
  switches: Record<string, SwitchState>;
}

export type SolarZoneId =
  | 'madrid'
  | 'seville'
  | 'valencia'
  | 'granada'
  | 'bilbao'
  | 'corunna';
export type SolarOrientationId =
  | 'south'
  | 'southeast'
  | 'southwest'
  | 'east'
  | 'west'
  | 'northeast'
  | 'northwest'
  | 'north';
export type SelfConsumptionMode = 'no-surplus' | 'surplus';

/** Additional string/MPPT group with its own orientation, tilt and shading. */
export interface SolarStringGroup {
  modulesPerString: number;
  strings: number;
  orientation: SolarOrientationId;
  tiltDegrees: number;
  shadingPercent: number;
}

/** Grid-connected PV self-consumption configuration stored per project. */
export interface SolarConfig {
  enabled: boolean;
  modulesPerString: number;
  strings: number;
  moduleWatts: number;
  moduleVoc: number;
  moduleVmp: number;
  moduleIsc: number;
  moduleImp: number;
  /** Voc temperature coefficient in %/°C (negative value). */
  tempCoeffVocPercent: number;
  minCellTempC: number;
  inverterAcKw: number;
  maxDcVoltage: number;
  mppMin: number;
  mppMax: number;
  maxInputCurrent: number;
  zone: SolarZoneId;
  orientation: SolarOrientationId;
  tiltDegrees: number;
  systemLossPercent: number;
  mode: SelfConsumptionMode;
  dailyConsumptionKwh: number;
  electricityPrice: number;
  surplusPrice: number;
  investmentEur: number;
  /** DC isolator rated current (A); 0 = not installed. */
  dcIsolatorCurrentA: number;
  /** DC SPD maximum discharge current (kA); 0 = not installed. */
  dcSpdImaxKa: number;
  /** AC breaker rating at the inverter output (A); 0 = not installed. */
  acBreakerRatingA: number;
  /** One-way string-to-inverter DC cable section (mm²). */
  dcCableSection: Section;
  /** One-way distance between the generator and the inverter (m). */
  dcCableLengthM: number;
  /** Per-string DC fuse rating in A; 0 means no fuse. */
  dcFuseRatingA: number;
  /** Inverter-to-main-panel AC cable section (mm²). */
  acCableSection: Section;
  /** Distance between the inverter and the main panel (m). */
  acCableLengthM: number;
  /** Shading losses applied to the primary string group (%). */
  shadingPercent: number;
  /** Additional string groups / MPPT inputs with independent orientation and tilt. */
  extraGroups: SolarStringGroup[];
  batteryEnabled: boolean;
  batteryCapacityKwh: number;
  batteryEfficiencyPercent: number;
  batteryCycles: number;
  batteryInvestmentEur: number;
}

export interface ProjectSnapshot {
  id: string;
  name: string;
  createdAt: string;
  project: Omit<Project, 'snapshots'>;
}

/**
 * Load-simulator scenario stored per project. Missing entries fall back to the
 * circuit design power and to "connected".
 */
export interface LoadSimulationState {
  /** Simulated power in watts per MCB id. */
  powers: Record<string, number>;
  /** Whether each circuit load is plugged in. */
  connected: Record<string, boolean>;
}

export interface Project {
  schemaVersion: 2;
  id: string;
  name?: string;
  nameKey?: string;
  createdAt: string;
  updatedAt: string;
  installation: InstallationType;
  grade: DwellingGrade;
  system: SupplySystem;
  supplyLine: SupplyLine;
  enclosureModules: EnclosureModules;
  ipRating: IpRating;
  ikRating: IkRating;
  height: number;
  room: LocationRoom;
  /** Special location profile (ITC-BT-30 / ITC-BT-52). */
  locationProfile: LocationProfile;
  /** Prospective short-circuit current at the origin (kA). */
  supplyShortCircuitKa: number;
  earthingScheme: EarthingScheme;
  /** Main protective conductor section from the electrode/bonding to the panel (mm²). */
  earthConductorSection: Section;
  /** Soil resistivity used to estimate the vertical rod resistance (Ω·m). */
  earthResistivityOhmM: number;
  earthRodLengthM: number;
  earthRodCount: number;
  /** Optional client / installer data used in the delivery report. */
  clientName: string;
  clientAddress: string;
  installerName: string;
  installerLicense: string;
  /** Estimate settings for the budget section. */
  laborHours: number;
  laborRateEurPerHour: number;
  marginPercent: number;
  vatPercent: number;
  devices: Device[];
  simulation: ProjectSimulation;
  loadSimulation: LoadSimulationState;
  solar: SolarConfig;
  snapshots: ProjectSnapshot[];
}

export type ProjectSettingsPatch = Partial<
  Pick<
    Project,
    | 'name'
    | 'nameKey'
    | 'installation'
    | 'grade'
    | 'system'
    | 'supplyLine'
    | 'enclosureModules'
    | 'ipRating'
    | 'ikRating'
    | 'height'
    | 'room'
    | 'locationProfile'
    | 'supplyShortCircuitKa'
    | 'earthingScheme'
    | 'earthConductorSection'
    | 'earthResistivityOhmM'
    | 'earthRodLengthM'
    | 'earthRodCount'
    | 'clientName'
    | 'clientAddress'
    | 'installerName'
    | 'installerLicense'
    | 'laborHours'
    | 'laborRateEurPerHour'
    | 'marginPercent'
    | 'vatPercent'
  >
>;

export type CheckStatus = 'pass' | 'warn' | 'fail';
export type CheckCategory = 'panel' | 'circuits' | 'enclosure' | 'earthing' | 'practice';
export type ParamValue = string | number | string[];

export interface CheckResult {
  id: string;
  category: CheckCategory;
  status: CheckStatus;
  standard: string;
  variant?: string;
  params: Record<string, ParamValue>;
  deviceIds: string[];
  /** Project settings section this check can jump to. */
  setting?: SettingsSection;
}

export interface CircuitCalculation {
  deviceId: string;
  code: string;
  name?: string;
  nameKey?: string;
  current: number;
  ampacity: number;
  dropVolts: number;
  dropPercent: number;
  dropLimitPercent: number;
  power: number;
  section: Section;
  rating: BreakerRating;
  length: number;
  use: CircuitUse;
  phaseSystem: SupplySystem;
  rcdId: string | null;
  phase: PhaseId;
  installationMethod: InstallationMethod;
  insulation: Insulation;
  grouping: number;
  ambientTempC: number;
  motorStartFactor: number;
}

export interface AnalysisSummary {
  circuitCount: number;
  rcdCount: number;
  requiredRcds: number;
  totalPower: number;
  demandCurrent: number;
  requiredIga: number;
  installedIga: IgaRating | null;
  usedModules: number;
  freeModules: number;
  enclosureModules: EnclosureModules;
  hasSpd: boolean;
  hasContactor: boolean;
}

export interface Analysis {
  status: CheckStatus;
  checks: CheckResult[];
  counts: { pass: number; warn: number; fail: number; total: number };
  score: number;
  summary: AnalysisSummary;
  circuits: CircuitCalculation[];
}

export interface SimEvent {
  id: string;
  time: number;
  code: 'igaTripped' | 'mcbTripped';
  deviceId: string;
  deviceLabel: string;
  current: number;
  rating: number;
}
