import { clamp, deviceModules, getMcbs } from './calc';
import { createId } from './ids';
import { repairLayout } from './layout';
import { rowsForEnclosure } from './rebt';
import {
  IK_OPTIONS,
  IP_OPTIONS,
  ENCLOSURE_OPTIONS,
} from './rebt';
import {
  EARTHING_SCHEMES,
  POWER_SETTINGS_DEFAULTS,
} from './powerSystem';
import {
  SOLAR_CABLE_SECTIONS,
  SOLAR_MODES,
  SOLAR_ORIENTATIONS,
  SOLAR_ZONES,
  createDefaultSolarConfig,
} from './solar';
import type {
  BreakerRating,
  CircuitUse,
  Curve,
  Device,
  DeviceType,
  DwellingGrade,
  EnclosureModules,
  IgaDevice,
  IkRating,
  InstallationType,
  IpRating,
  LoadSimulationState,
  LocationRoom,
  McbDevice,
  Project,
  RcdDevice,
  RcdSensitivity,
  RcdType,
  Section,
  SolarConfig,
  SpdDevice,
  SupplyLine,
  SupplySystem,
  SwitchState,
} from './types';

export const WORKSPACE_STORAGE_KEY = 'cuadrolab.workspace.v1';
export const MAX_DEVICES = 80;
export const MAX_PROJECTS = 40;

export interface StoredWorkspace {
  version: 1;
  projects: Project[];
  activeProjectId: string;
}

export type ParseProjectResult =
  | { ok: true; project: Project }
  | { ok: false; error: 'invalidJson' | 'invalidProject' };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isOneOf<T extends string | number>(value: unknown, allowed: readonly T[]): value is T {
  return (allowed as readonly unknown[]).includes(value);
}

function cleanString(value: unknown, maxLength: number): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (trimmed.length === 0 || trimmed.length > maxLength) return null;
  return trimmed;
}

function optionalString(value: unknown, maxLength: number): string | undefined {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  return trimmed.length > 0 && trimmed.length <= maxLength ? trimmed : undefined;
}

function cleanKey(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  return /^[A-Za-z0-9_.-]{1,80}$/.test(value) ? value : undefined;
}

function finiteNumber(value: unknown, min: number, max: number): number | null {
  if (typeof value !== 'number' || !Number.isFinite(value)) return null;
  if (value < min || value > max) return null;
  return value;
}

function isoDate(value: unknown, fallback: string): string {
  if (typeof value === 'string') {
    const time = Date.parse(value);
    if (Number.isFinite(time)) return new Date(time).toISOString();
  }
  return fallback;
}

function validId(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  return /^[A-Za-z0-9_-]{1,64}$/.test(value) ? value : null;
}

const INSTALLATIONS: readonly InstallationType[] = ['dwelling', 'commercial', 'industrial'];
const GRADES: readonly DwellingGrade[] = ['basic', 'elevated'];
const SYSTEMS: readonly SupplySystem[] = ['mono', 'tri'];
const SUPPLY_LINES: readonly SupplyLine[] = ['overhead', 'underground'];
const ROOMS: readonly LocationRoom[] = [
  'entrance',
  'hall',
  'kitchen',
  'living',
  'bedroom',
  'bathroom',
  'garage',
  'other',
];
const RATINGS_IGA = [25, 32, 40, 50, 63] as const;
const RATINGS_BREAKER = [6, 10, 13, 16, 20, 25, 32, 40] as const;
const RATINGS_RCD = [25, 40, 63] as const;
const BREAKING = [3, 4.5, 6, 10] as const;
const SENSITIVITIES: readonly RcdSensitivity[] = [30, 300];
const RCD_TYPES: readonly RcdType[] = ['A', 'AC', 'F', 'B'];
const CURVES: readonly Curve[] = ['B', 'C'];
const SECTIONS: readonly Section[] = [1.5, 2.5, 4, 6, 10, 16, 25];
const USES: readonly CircuitUse[] = ['lighting', 'other'];
const POLES = [2, 4] as const;
const DEVICE_TYPES: readonly DeviceType[] = ['iga', 'rcd', 'mcb', 'spd', 'contactor'];
const SWITCH_STATES: readonly SwitchState[] = ['on', 'off', 'tripped'];

interface SanitizeContext {
  usedIds: Set<string>;
  rows: number;
  deviceIndex: number;
}

function uniqueDeviceId(rawId: unknown, context: SanitizeContext): string {
  const valid = validId(rawId);
  if (valid && !context.usedIds.has(valid)) {
    context.usedIds.add(valid);
    return valid;
  }
  let next = createId('dev');
  while (context.usedIds.has(next)) next = createId('dev');
  context.usedIds.add(next);
  return next;
}

function sanitizeDevice(raw: unknown, context: SanitizeContext): Device | null {
  if (!isRecord(raw)) return null;
  if (!isOneOf(raw.type, DEVICE_TYPES)) return null;

  const rail = Number.isInteger(raw.rail) ? clamp(raw.rail as number, 0, context.rows - 1) : 0;
  const slot = Number.isInteger(raw.slot) ? clamp(raw.slot as number, 0, 11) : 0;
  const id = uniqueDeviceId(raw.id, context);
  context.deviceIndex += 1;

  switch (raw.type) {
    case 'iga': {
      if (!isOneOf(raw.rating, RATINGS_IGA)) return null;
      if (!isOneOf(raw.poles, POLES)) return null;
      if (!isOneOf(raw.breakingCapacity, BREAKING)) return null;
      const device: IgaDevice = {
        id,
        type: 'iga',
        rail,
        slot,
        label: cleanString(raw.label, 20) ?? 'IGA',
        rating: raw.rating,
        poles: raw.poles,
        breakingCapacity: raw.breakingCapacity,
        curve: 'C',
      };
      return device;
    }
    case 'rcd': {
      if (!isOneOf(raw.rating, RATINGS_RCD)) return null;
      if (!isOneOf(raw.sensitivity, SENSITIVITIES)) return null;
      if (!isOneOf(raw.rcdType, RCD_TYPES)) return null;
      if (!isOneOf(raw.poles, POLES)) return null;
      const device: RcdDevice = {
        id,
        type: 'rcd',
        rail,
        slot,
        label: cleanString(raw.label, 20) ?? 'ID',
        rating: raw.rating,
        sensitivity: raw.sensitivity,
        rcdType: raw.rcdType,
        poles: raw.poles,
      };
      return device;
    }
    case 'mcb': {
      if (!isOneOf(raw.rating, RATINGS_BREAKER)) return null;
      if (!isOneOf(raw.curve, CURVES)) return null;
      if (!isOneOf(raw.phaseSystem, SYSTEMS)) return null;
      if (!isOneOf(raw.section, SECTIONS)) return null;
      if (!isOneOf(raw.use, USES)) return null;
      const length = finiteNumber(raw.length, 0.5, 500);
      const power = finiteNumber(raw.power, 0, 50000);
      const cosPhi = finiteNumber(raw.cosPhi, 0.5, 1);
      if (length === null || power === null || cosPhi === null) return null;
      const code = cleanString(raw.code, 8) ?? `C${context.deviceIndex}`;
      const name = optionalString(raw.name, 60);
      const nameKey = cleanKey(raw.nameKey);
      const rcdId = raw.rcdId === null || raw.rcdId === undefined ? null : validId(raw.rcdId);
      const breakingCapacity = isOneOf(raw.breakingCapacity, BREAKING)
        ? raw.breakingCapacity
        : 6;
      const device: McbDevice = {
        id,
        type: 'mcb',
        rail,
        slot,
        code: code.toUpperCase(),
        ...(name ? { name } : {}),
        ...(nameKey ? { nameKey } : {}),
        rating: raw.rating as BreakerRating,
        curve: raw.curve,
        breakingCapacity,
        phaseSystem: raw.phaseSystem,
        section: raw.section,
        length,
        power,
        cosPhi,
        use: raw.use,
        rcdId,
      };
      return device;
    }
    case 'spd': {
      if (!isOneOf(raw.poles, POLES)) return null;
      const uc = isOneOf(raw.uc, [275, 320] as const) ? raw.uc : 275;
      const imax = isOneOf(raw.imax, [20, 40, 65] as const) ? raw.imax : 40;
      const up = isOneOf(raw.up, [1.5, 2.5] as const) ? raw.up : 1.5;
      const device: SpdDevice = {
        id,
        type: 'spd',
        rail,
        slot,
        label: cleanString(raw.label, 20) ?? 'DPS',
        poles: raw.poles,
        uc,
        in: 20,
        imax,
        up,
      };
      return device;
    }
    case 'contactor': {
      if (!isOneOf(raw.rating, [25, 40, 63] as const)) return null;
      if (!isOneOf(raw.poles, POLES)) return null;
      if (raw.coilVoltage !== 230) return null;
      const device: Device = {
        id,
        type: 'contactor',
        rail,
        slot,
        label: cleanString(raw.label, 20) ?? 'KM',
        rating: raw.rating,
        poles: raw.poles,
        coilVoltage: 230,
      };
      return device;
    }
  }
}

function sanitizeSwitches(
  raw: unknown,
  devices: Device[],
): Record<string, SwitchState> {
  const source = isRecord(raw) ? raw : {};
  return Object.fromEntries(
    devices.map((device) => {
      const value = source[device.id];
      return [device.id, isOneOf(value, SWITCH_STATES) ? value : 'on'];
    }),
  );
}

function sanitizeLoadSimulation(raw: unknown, devices: Device[]): LoadSimulationState {
  const source = isRecord(raw) ? raw : {};
  const rawPowers = isRecord(source.powers) ? source.powers : {};
  const rawConnected = isRecord(source.connected) ? source.connected : {};
  const powers: Record<string, number> = {};
  const connected: Record<string, boolean> = {};

  for (const device of devices) {
    if (device.type !== 'mcb') continue;
    const power = finiteNumber(rawPowers[device.id], 0, 60_000);
    if (power !== null) powers[device.id] = Math.round(power);
    const state = rawConnected[device.id];
    if (typeof state === 'boolean') connected[device.id] = state;
  }

  return { powers, connected };
}

function numberOr(value: unknown, min: number, max: number, fallback: number): number {
  return finiteNumber(value, min, max) ?? fallback;
}

function integerOr(value: unknown, min: number, max: number, fallback: number): number {
  const parsed = finiteNumber(value, min, max);
  return parsed === null ? fallback : Math.round(parsed);
}

function sanitizeSolarConfig(raw: unknown): SolarConfig {
  const defaults = createDefaultSolarConfig(false);
  if (!isRecord(raw)) return defaults;
  return {
    enabled: typeof raw.enabled === 'boolean' ? raw.enabled : defaults.enabled,
    modulesPerString: integerOr(
      raw.modulesPerString,
      1,
      40,
      defaults.modulesPerString,
    ),
    strings: integerOr(raw.strings, 1, 20, defaults.strings),
    moduleWatts: numberOr(raw.moduleWatts, 50, 1000, defaults.moduleWatts),
    moduleVoc: numberOr(raw.moduleVoc, 5, 100, defaults.moduleVoc),
    moduleVmp: numberOr(raw.moduleVmp, 5, 100, defaults.moduleVmp),
    moduleIsc: numberOr(raw.moduleIsc, 0.5, 30, defaults.moduleIsc),
    moduleImp: numberOr(raw.moduleImp, 0.5, 30, defaults.moduleImp),
    tempCoeffVocPercent: numberOr(
      raw.tempCoeffVocPercent,
      -1,
      0,
      defaults.tempCoeffVocPercent,
    ),
    minCellTempC: numberOr(raw.minCellTempC, -30, 50, defaults.minCellTempC),
    inverterAcKw: numberOr(raw.inverterAcKw, 0.2, 100, defaults.inverterAcKw),
    maxDcVoltage: numberOr(raw.maxDcVoltage, 50, 1500, defaults.maxDcVoltage),
    mppMin: numberOr(raw.mppMin, 20, 1500, defaults.mppMin),
    mppMax: numberOr(raw.mppMax, 20, 1500, defaults.mppMax),
    maxInputCurrent: numberOr(raw.maxInputCurrent, 1, 100, defaults.maxInputCurrent),
    zone: isOneOf(raw.zone, SOLAR_ZONES) ? raw.zone : defaults.zone,
    orientation: isOneOf(raw.orientation, SOLAR_ORIENTATIONS)
      ? raw.orientation
      : defaults.orientation,
    tiltDegrees: numberOr(raw.tiltDegrees, 0, 90, defaults.tiltDegrees),
    systemLossPercent: numberOr(
      raw.systemLossPercent,
      0,
      50,
      defaults.systemLossPercent,
    ),
    mode: isOneOf(raw.mode, SOLAR_MODES) ? raw.mode : defaults.mode,
    dailyConsumptionKwh: numberOr(
      raw.dailyConsumptionKwh,
      0,
      200,
      defaults.dailyConsumptionKwh,
    ),
    electricityPrice: numberOr(
      raw.electricityPrice,
      0,
      2,
      defaults.electricityPrice,
    ),
    surplusPrice: numberOr(raw.surplusPrice, 0, 2, defaults.surplusPrice),
    investmentEur: numberOr(raw.investmentEur, 0, 1_000_000, defaults.investmentEur),
    dcProtections:
      typeof raw.dcProtections === 'boolean'
        ? raw.dcProtections
        : defaults.dcProtections,
    acProtections:
      typeof raw.acProtections === 'boolean'
        ? raw.acProtections
        : defaults.acProtections,
    dcCableSection: isOneOf(raw.dcCableSection, SOLAR_CABLE_SECTIONS)
      ? raw.dcCableSection
      : defaults.dcCableSection,
    dcCableLengthM: numberOr(raw.dcCableLengthM, 0.5, 500, defaults.dcCableLengthM),
    dcFuseRatingA: numberOr(raw.dcFuseRatingA, 0, 125, defaults.dcFuseRatingA),
    acCableSection: isOneOf(raw.acCableSection, SOLAR_CABLE_SECTIONS)
      ? raw.acCableSection
      : defaults.acCableSection,
    acCableLengthM: numberOr(raw.acCableLengthM, 0.5, 500, defaults.acCableLengthM),
  };
}

function sanitizeProject(
  raw: unknown,
  now: Date,
  freshId: boolean,
): Project | null {
  if (!isRecord(raw)) return null;
  if (!isOneOf(raw.installation, INSTALLATIONS)) return null;
  if (!isOneOf(raw.grade, GRADES)) return null;
  if (!isOneOf(raw.system, SYSTEMS)) return null;
  if (!isOneOf(raw.supplyLine, SUPPLY_LINES)) return null;
  if (!isOneOf(raw.enclosureModules, ENCLOSURE_OPTIONS)) return null;
  if (!isOneOf(raw.ipRating, IP_OPTIONS)) return null;
  if (!isOneOf(raw.ikRating, IK_OPTIONS)) return null;
  if (!isOneOf(raw.room, ROOMS)) return null;
  const height = finiteNumber(raw.height, 0.5, 3);
  if (height === null) return null;
  if (!Array.isArray(raw.devices)) return null;

  const nowIso = now.toISOString();
  const enclosureModules = raw.enclosureModules as EnclosureModules;
  const rows = rowsForEnclosure(enclosureModules);
  const context: SanitizeContext = { usedIds: new Set(), rows, deviceIndex: 0 };
  const parsedDevices = raw.devices
    .slice(0, MAX_DEVICES)
    .map((item) => sanitizeDevice(item, context))
    .filter((device): device is Device => device !== null);

  // Drop dangling RCD references and guarantee non-overlapping placement.
  const rcdIds = new Set(
    parsedDevices.filter((device) => device.type === 'rcd').map((device) => device.id),
  );
  const linked = parsedDevices.map((device) =>
    device.type === 'mcb' && device.rcdId && !rcdIds.has(device.rcdId)
      ? { ...device, rcdId: null }
      : device,
  );
  const devices = repairLayout(linked, rows);

  const rawId = freshId ? null : validId(raw.id);
  const id = rawId ?? createId('prj');
  const name = optionalString(raw.name, 60);
  const nameKey = cleanKey(raw.nameKey);
  const rawSimulation = isRecord(raw.simulation) ? raw.simulation : {};
  const loadFactor = normalizeStoredLoadFactor(rawSimulation.loadFactor);

  return {
    schemaVersion: 1,
    id,
    ...(name ? { name } : {}),
    ...(nameKey ? { nameKey } : {}),
    createdAt: freshId ? nowIso : isoDate(raw.createdAt, nowIso),
    updatedAt: freshId ? nowIso : isoDate(raw.updatedAt, nowIso),
    installation: raw.installation,
    grade: raw.grade,
    system: raw.system,
    supplyLine: raw.supplyLine,
    enclosureModules,
    ipRating: raw.ipRating as IpRating,
    ikRating: raw.ikRating as IkRating,
    height,
    room: raw.room,
    supplyShortCircuitKa: numberOr(
      raw.supplyShortCircuitKa,
      0.5,
      50,
      POWER_SETTINGS_DEFAULTS.supplyShortCircuitKa,
    ),
    earthingScheme: isOneOf(raw.earthingScheme, EARTHING_SCHEMES)
      ? raw.earthingScheme
      : POWER_SETTINGS_DEFAULTS.earthingScheme,
    earthConductorSection: isOneOf(raw.earthConductorSection, SECTIONS)
      ? raw.earthConductorSection
      : POWER_SETTINGS_DEFAULTS.earthConductorSection,
    earthResistivityOhmM: numberOr(
      raw.earthResistivityOhmM,
      5,
      5000,
      POWER_SETTINGS_DEFAULTS.earthResistivityOhmM,
    ),
    earthRodLengthM: numberOr(
      raw.earthRodLengthM,
      0.5,
      10,
      POWER_SETTINGS_DEFAULTS.earthRodLengthM,
    ),
    earthRodCount: integerOr(
      raw.earthRodCount,
      1,
      20,
      POWER_SETTINGS_DEFAULTS.earthRodCount,
    ),
    devices,
    simulation: {
      loadFactor,
      switches: sanitizeSwitches(rawSimulation.switches, devices),
    },
    loadSimulation: sanitizeLoadSimulation(raw.loadSimulation, devices),
    solar: sanitizeSolarConfig(raw.solar),
  };
}

function normalizeStoredLoadFactor(value: unknown): number {
  const numeric = finiteNumber(value, 0.5, 1.5);
  if (numeric === null) return 1;
  return Math.round(numeric * 20) / 20;
}

/** Loads a persisted workspace, tolerating corrupted entries. */
export function parseStoredWorkspace(raw: unknown, now = new Date()): StoredWorkspace | null {
  if (!isRecord(raw)) return null;
  if (!Array.isArray(raw.projects)) return null;

  const projects: Project[] = [];
  const ids = new Set<string>();
  for (const item of raw.projects.slice(0, MAX_PROJECTS)) {
    const project = sanitizeProject(item, now, false);
    if (!project) continue;
    if (ids.has(project.id)) continue;
    ids.add(project.id);
    projects.push(project);
  }
  if (projects.length === 0) return null;
  const requestedActive = validId(raw.activeProjectId);
  const activeProjectId =
    requestedActive && ids.has(requestedActive) ? requestedActive : projects[0]!.id;

  return { version: 1, projects, activeProjectId };
}

/** Parses an exported project file. Always assigns a fresh project id. */
export function parseProjectFile(text: string, now = new Date()): ParseProjectResult {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return { ok: false, error: 'invalidJson' };
  }
  const project = sanitizeProject(raw, now, true);
  if (!project) return { ok: false, error: 'invalidProject' };
  return { ok: true, project };
}

/** Serialises a portable project file, resolving the project name for export. */
export function serializeProject(
  project: Project,
  resolvedName: string,
  now = new Date(),
): string {
  const payload = {
    ...project,
    name: resolvedName,
    exportedAt: now.toISOString(),
    generator: 'CuadroLab',
  };
  return `${JSON.stringify(payload, null, 2)}\n`;
}

/** Small integrity check used by tests and storage. */
export function isValidProject(project: Project): boolean {
  if (project.schemaVersion !== 1) return false;
  if (project.devices.length > MAX_DEVICES) return false;
  const rows = rowsForEnclosure(project.enclosureModules);
  const rcdIds = new Set(
    project.devices.filter((device) => device.type === 'rcd').map((device) => device.id),
  );
  const used = new Set<string>();
  for (const device of project.devices) {
    if (used.has(device.id)) return false;
    used.add(device.id);
    if (device.rail < 0 || device.rail >= rows) return false;
    if (device.slot < 0 || device.slot + deviceModules(device) > 12) return false;
    if (device.type === 'mcb' && device.rcdId !== null && !rcdIds.has(device.rcdId)) {
      return false;
    }
  }
  for (let rail = 0; rail < rows; rail += 1) {
    const railDevices = project.devices.filter((device) => device.rail === rail);
    for (let i = 0; i < railDevices.length; i += 1) {
      for (let j = i + 1; j < railDevices.length; j += 1) {
        const a = railDevices[i]!;
        const b = railDevices[j]!;
        if (a.slot < b.slot + deviceModules(b) && b.slot < a.slot + deviceModules(a)) {
          return false;
        }
      }
    }
  }
  return getMcbs(project).length <= project.devices.length;
}
