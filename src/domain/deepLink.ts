import { deflateSync, inflateSync, strFromU8, strToU8 } from 'fflate';
import { parseProjectFile } from './serialization';
import { EARTHING_SCHEMES, POWER_SETTINGS_DEFAULTS } from './powerSystem';
import {
  INSULATIONS,
  INSTALLATION_METHODS,
  LOCATION_PROFILES,
  PHASES,
} from './rebt';
import {
  SOLAR_CABLE_SECTIONS,
  SOLAR_MODES,
  SOLAR_ORIENTATIONS,
  SOLAR_ZONES,
  createDefaultSolarConfig,
} from './solar';
import type {
  Device,
  InstallationMethod,
  Insulation,
  LocationProfile,
  PhaseId,
  Project,
  Section,
  SolarConfig,
  SolarStringGroup,
} from './types';

export type DeepLinkTarget = 'project' | 'report';

export interface DeepLinkResult {
  project: Project;
  target: DeepLinkTarget;
}

const MAX_ENCODED_LENGTH = 24_000;
const MAX_COMPRESSED_BYTES = 12_000;
const MAX_JSON_LENGTH = 160_000;

const INSTALLATIONS = ['dwelling', 'commercial', 'industrial'] as const;
const GRADES = ['basic', 'elevated'] as const;
const SYSTEMS = ['mono', 'tri'] as const;
const SUPPLY_LINES = ['overhead', 'underground'] as const;
const IP_RATINGS = ['IP20', 'IP30', 'IP40', 'IP54', 'IP44', 'IP55', 'IP65'] as const;
const IK_RATINGS = ['IK05', 'IK07', 'IK08', 'IK10'] as const;
const ROOMS = ['entrance', 'hall', 'kitchen', 'living', 'bedroom', 'bathroom', 'garage', 'other'] as const;
const RCD_TYPES = ['A', 'AC', 'F', 'B'] as const;
const CURVES = ['B', 'C', 'D'] as const;
const USES = ['lighting', 'other'] as const;

function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = '';
  const chunkSize = 0x8000;
  for (let offset = 0; offset < bytes.length; offset += chunkSize) {
    const chunk = bytes.subarray(offset, offset + chunkSize);
    binary += String.fromCharCode(...chunk);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function base64UrlToBytes(value: string): Uint8Array {
  const base64 = value.replace(/-/g, '+').replace(/_/g, '/');
  const padded = base64 + '='.repeat((4 - (base64.length % 4)) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index);
  }
  return bytes;
}

function indexOfValue<T extends string>(values: readonly T[], value: T): number {
  const index = values.indexOf(value);
  return index >= 0 ? index : 0;
}

function encodeDevice(device: Device, all: Device[]): unknown[] {
  switch (device.type) {
    case 'iga':
      return [0, device.rail, device.slot, device.label, device.rating, device.poles, device.breakingCapacity];
    case 'rcd':
      return [
        1,
        device.rail,
        device.slot,
        device.label,
        device.rating,
        device.sensitivity,
        indexOfValue(RCD_TYPES, device.rcdType),
        device.poles,
        device.selective ? 1 : 0,
        device.dcLeakage6mA ? 1 : 0,
      ];
    case 'mcb': {
      const base: unknown[] = [
        2,
        device.rail,
        device.slot,
        device.code,
        device.nameKey ?? '',
        device.nameKey ? '' : (device.name ?? ''),
        device.rating,
        device.curve,
        indexOfValue(SYSTEMS, device.phaseSystem),
        device.section,
        device.length,
        device.power,
        device.cosPhi,
        indexOfValue(USES, device.use),
        device.rcdId ? all.findIndex((item) => item.id === device.rcdId) : -1,
        device.breakingCapacity,
      ];
      const hasExtras =
        device.installationMethod !== 'B1' ||
        device.insulation !== 'PVC' ||
        device.grouping !== 1 ||
        device.ambientTempC !== 40 ||
        device.phase !== 'L1' ||
        device.motorStartFactor !== 1;
      if (hasExtras) {
        base.push(
          indexOfValue(INSTALLATION_METHODS, device.installationMethod),
          indexOfValue(INSULATIONS, device.insulation),
          device.grouping,
          device.ambientTempC,
          indexOfValue(PHASES, device.phase),
          device.motorStartFactor,
        );
      }
      return base;
    }
    case 'spd':
      return [
        3,
        device.rail,
        device.slot,
        device.label,
        device.poles,
        device.uc,
        device.imax,
        device.up,
        device.spdType,
      ];
    case 'contactor':
      return [4, device.rail, device.slot, device.label, device.rating, device.poles];
  }
}

function encodeSolar(solar: SolarConfig): unknown[] {
  return [
    solar.enabled ? 1 : 0,
    solar.modulesPerString,
    solar.strings,
    solar.moduleWatts,
    solar.moduleVoc,
    solar.moduleVmp,
    solar.moduleIsc,
    solar.moduleImp,
    solar.tempCoeffVocPercent,
    solar.minCellTempC,
    solar.inverterAcKw,
    solar.maxDcVoltage,
    solar.mppMin,
    solar.mppMax,
    solar.maxInputCurrent,
    indexOfValue(SOLAR_ZONES, solar.zone),
    indexOfValue(SOLAR_ORIENTATIONS, solar.orientation),
    solar.tiltDegrees,
    solar.systemLossPercent,
    indexOfValue(SOLAR_MODES, solar.mode),
    solar.dailyConsumptionKwh,
    solar.electricityPrice,
    solar.surplusPrice,
    solar.investmentEur,
    solar.dcIsolatorCurrentA > 0 && solar.dcSpdImaxKa > 0 ? 1 : 0,
    solar.acBreakerRatingA > 0 ? 1 : 0,
    solar.dcCableSection,
    solar.dcCableLengthM,
    solar.dcFuseRatingA,
    solar.acCableSection,
    solar.acCableLengthM,
    solar.batteryEnabled ? 1 : 0,
    solar.batteryCapacityKwh,
    solar.batteryEfficiencyPercent,
    solar.batteryCycles,
    solar.batteryInvestmentEur,
    solar.shadingPercent,
    solar.dcIsolatorCurrentA,
    solar.dcSpdImaxKa,
    solar.acBreakerRatingA,
    solar.extraGroups.map((group) => [
      group.modulesPerString,
      group.strings,
      indexOfValue(SOLAR_ORIENTATIONS, group.orientation),
      group.tiltDegrees,
      group.shadingPercent,
    ]),
  ];
}

function encodePowerSettings(project: Project): unknown[] {
  return [
    project.supplyShortCircuitKa,
    indexOfValue(EARTHING_SCHEMES, project.earthingScheme),
    project.earthConductorSection,
    project.earthResistivityOhmM,
    project.earthRodLengthM,
    project.earthRodCount,
  ];
}

function encodeProjectMeta(project: Project): unknown[] | null {
  const isDefault =
    project.locationProfile === 'standard' &&
    project.laborHours === 8 &&
    project.laborRateEurPerHour === 30 &&
    project.marginPercent === 15 &&
    project.vatPercent === 21 &&
    project.clientName === '' &&
    project.clientAddress === '' &&
    project.installerName === '' &&
    project.installerLicense === '';
  if (isDefault) return null;
  return [
    indexOfValue(LOCATION_PROFILES, project.locationProfile),
    project.laborHours,
    project.laborRateEurPerHour,
    project.marginPercent,
    project.vatPercent,
    project.clientName,
    project.clientAddress,
    project.installerName,
    project.installerLicense,
  ];
}

function decodeExtraGroups(raw: unknown): SolarStringGroup[] {
  if (!Array.isArray(raw)) return [];
  const groups: SolarStringGroup[] = [];
  for (const item of raw.slice(0, 4)) {
    if (!Array.isArray(item) || item.length < 5) continue;
    const orientation = SOLAR_ORIENTATIONS[item[2] as number] ?? 'south';
    groups.push({
      modulesPerString: typeof item[0] === 'number' ? item[0] : 6,
      strings: typeof item[1] === 'number' ? item[1] : 1,
      orientation,
      tiltDegrees: typeof item[3] === 'number' ? item[3] : 30,
      shadingPercent: typeof item[4] === 'number' ? item[4] : 0,
    });
  }
  return groups;
}

function decodeSolar(raw: unknown): SolarConfig | undefined {
  if (!Array.isArray(raw) || raw.length < 26) return undefined;
  const defaults = createDefaultSolarConfig(false);
  const numberAt = (index: number, fallback: number): number =>
    typeof raw[index] === 'number' && Number.isFinite(raw[index]) ? (raw[index] as number) : fallback;
  const hasNumericProtections = typeof raw[37] === 'number';
  const legacyDc = Boolean(raw[24]);
  const legacyAc = Boolean(raw[25]);
  return {
    enabled: Boolean(raw[0]),
    modulesPerString: raw[1] as number,
    strings: raw[2] as number,
    moduleWatts: raw[3] as number,
    moduleVoc: raw[4] as number,
    moduleVmp: raw[5] as number,
    moduleIsc: raw[6] as number,
    moduleImp: raw[7] as number,
    tempCoeffVocPercent: raw[8] as number,
    minCellTempC: raw[9] as number,
    inverterAcKw: raw[10] as number,
    maxDcVoltage: raw[11] as number,
    mppMin: raw[12] as number,
    mppMax: raw[13] as number,
    maxInputCurrent: raw[14] as number,
    zone: SOLAR_ZONES[raw[15] as number] ?? defaults.zone,
    orientation: SOLAR_ORIENTATIONS[raw[16] as number] ?? defaults.orientation,
    tiltDegrees: raw[17] as number,
    systemLossPercent: raw[18] as number,
    mode: SOLAR_MODES[raw[19] as number] ?? defaults.mode,
    dailyConsumptionKwh: raw[20] as number,
    electricityPrice: raw[21] as number,
    surplusPrice: raw[22] as number,
    investmentEur: raw[23] as number,
    dcIsolatorCurrentA: hasNumericProtections
      ? numberAt(37, defaults.dcIsolatorCurrentA)
      : legacyDc
        ? defaults.dcIsolatorCurrentA
        : 0,
    dcSpdImaxKa: hasNumericProtections
      ? numberAt(38, defaults.dcSpdImaxKa)
      : legacyDc
        ? defaults.dcSpdImaxKa
        : 0,
    acBreakerRatingA: hasNumericProtections
      ? numberAt(39, defaults.acBreakerRatingA)
      : legacyAc
        ? defaults.acBreakerRatingA
        : 0,
    dcCableSection: SOLAR_CABLE_SECTIONS.includes(raw[26] as Section)
      ? (raw[26] as Section)
      : defaults.dcCableSection,
    dcCableLengthM: numberAt(27, defaults.dcCableLengthM),
    dcFuseRatingA: numberAt(28, defaults.dcFuseRatingA),
    acCableSection: SOLAR_CABLE_SECTIONS.includes(raw[29] as Section)
      ? (raw[29] as Section)
      : defaults.acCableSection,
    acCableLengthM: numberAt(30, defaults.acCableLengthM),
    batteryEnabled: Boolean(raw[31]),
    batteryCapacityKwh: numberAt(32, defaults.batteryCapacityKwh),
    batteryEfficiencyPercent: numberAt(33, defaults.batteryEfficiencyPercent),
    batteryCycles: numberAt(34, defaults.batteryCycles),
    batteryInvestmentEur: numberAt(35, defaults.batteryInvestmentEur),
    shadingPercent: numberAt(36, defaults.shadingPercent),
    extraGroups: decodeExtraGroups(raw[40]),
  };
}

/** Compact array representation used inside the URL fragment. */
function compactProject(project: Project): unknown[] {
  const data: unknown[] = [
    1,
    project.name ?? '',
    project.nameKey ?? '',
    indexOfValue(INSTALLATIONS, project.installation),
    indexOfValue(GRADES, project.grade),
    indexOfValue(SYSTEMS, project.system),
    indexOfValue(SUPPLY_LINES, project.supplyLine),
    project.enclosureModules,
    indexOfValue(IP_RATINGS, project.ipRating),
    indexOfValue(IK_RATINGS, project.ikRating),
    project.height,
    indexOfValue(ROOMS, project.room),
    project.devices.map((device) => encodeDevice(device, project.devices)),
    encodeSolar(project.solar),
    encodePowerSettings(project),
  ];
  const meta = encodeProjectMeta(project);
  if (meta) data.push(meta);
  return data;
}

function expandCompactProject(data: unknown): Record<string, unknown> | null {
  if (!Array.isArray(data) || data[0] !== 1 || data.length < 13) return null;
  const rawDevices = data[12];
  if (!Array.isArray(rawDevices)) return null;

  const ids = rawDevices.map((_, index) => `d${index}`);
  const devices: Record<string, unknown>[] = [];

  for (let index = 0; index < rawDevices.length; index += 1) {
    const raw = rawDevices[index];
    if (!Array.isArray(raw)) return null;
    const id = ids[index]!;
    switch (raw[0]) {
      case 0:
        devices.push({
          id,
          type: 'iga',
          rail: raw[1],
          slot: raw[2],
          label: raw[3],
          rating: raw[4],
          poles: raw[5],
          breakingCapacity: raw[6],
          curve: 'C',
        });
        break;
      case 1:
        devices.push({
          id,
          type: 'rcd',
          rail: raw[1],
          slot: raw[2],
          label: raw[3],
          rating: raw[4],
          sensitivity: raw[5],
          rcdType: RCD_TYPES[raw[6] as number] ?? 'A',
          poles: raw[7],
          selective: Boolean(raw[8]),
          dcLeakage6mA: Boolean(raw[9]),
        });
        break;
      case 2: {
        const nameKey = typeof raw[4] === 'string' && raw[4].length > 0 ? raw[4] : undefined;
        const name = typeof raw[5] === 'string' && raw[5].length > 0 ? raw[5] : undefined;
        const rcdIndex = typeof raw[14] === 'number' ? raw[14] : -1;
        const hasExtras = raw.length >= 22;
        const curve = CURVES.includes(raw[7] as never) ? raw[7] : 'C';
        devices.push({
          id,
          type: 'mcb',
          rail: raw[1],
          slot: raw[2],
          code: raw[3],
          ...(nameKey ? { nameKey } : {}),
          ...(name ? { name } : {}),
          rating: raw[6],
          curve,
          breakingCapacity: raw[15] ?? 6,
          phaseSystem: SYSTEMS[raw[8] as number] ?? 'mono',
          section: raw[9],
          length: raw[10],
          power: raw[11],
          cosPhi: raw[12],
          use: USES[raw[13] as number] ?? 'other',
          rcdId: rcdIndex >= 0 && rcdIndex < ids.length ? ids[rcdIndex]! : null,
          installationMethod: hasExtras
            ? (INSTALLATION_METHODS[raw[16] as number] ?? ('B1' as InstallationMethod))
            : 'B1',
          insulation: hasExtras
            ? (INSULATIONS[raw[17] as number] ?? ('PVC' as Insulation))
            : 'PVC',
          grouping: hasExtras ? raw[18] : 1,
          ambientTempC: hasExtras ? raw[19] : 40,
          phase: hasExtras ? (PHASES[raw[20] as number] ?? ('L1' as PhaseId)) : 'L1',
          motorStartFactor: hasExtras ? raw[21] : 1,
        });
        break;
      }
      case 3:
        devices.push({
          id,
          type: 'spd',
          rail: raw[1],
          slot: raw[2],
          label: raw[3],
          poles: raw[4],
          uc: raw[5],
          in: 20,
          imax: raw[6],
          up: raw[7],
          spdType: raw[8] ?? 2,
        });
        break;
      case 4:
        devices.push({
          id,
          type: 'contactor',
          rail: raw[1],
          slot: raw[2],
          label: raw[3],
          rating: raw[4],
          poles: raw[5],
          coilVoltage: 230,
        });
        break;
      default:
        return null;
    }
  }

  const name = typeof data[1] === 'string' ? data[1] : '';
  const nameKey = typeof data[2] === 'string' ? data[2] : '';
  const solar = decodeSolar(data[13]);
  const rawPower = Array.isArray(data[14]) ? data[14] : null;
  const power =
    rawPower && rawPower.length >= 6
      ? {
          supplyShortCircuitKa: rawPower[0],
          earthingScheme:
            EARTHING_SCHEMES[rawPower[1] as number] ??
            POWER_SETTINGS_DEFAULTS.earthingScheme,
          earthConductorSection: rawPower[2],
          earthResistivityOhmM: rawPower[3],
          earthRodLengthM: rawPower[4],
          earthRodCount: rawPower[5],
        }
      : {};
  const rawMeta = Array.isArray(data[15]) ? data[15] : null;
  const meta =
    rawMeta && rawMeta.length >= 9
      ? {
          locationProfile:
            LOCATION_PROFILES[rawMeta[0] as number] ?? ('standard' as LocationProfile),
          laborHours: rawMeta[1],
          laborRateEurPerHour: rawMeta[2],
          marginPercent: rawMeta[3],
          vatPercent: rawMeta[4],
          clientName: typeof rawMeta[5] === 'string' ? rawMeta[5] : '',
          clientAddress: typeof rawMeta[6] === 'string' ? rawMeta[6] : '',
          installerName: typeof rawMeta[7] === 'string' ? rawMeta[7] : '',
          installerLicense: typeof rawMeta[8] === 'string' ? rawMeta[8] : '',
        }
      : {};
  return {
    ...(name.length > 0 ? { name } : {}),
    ...(nameKey.length > 0 ? { nameKey } : {}),
    installation: INSTALLATIONS[data[3] as number] ?? 'dwelling',
    grade: GRADES[data[4] as number] ?? 'elevated',
    system: SYSTEMS[data[5] as number] ?? 'mono',
    supplyLine: SUPPLY_LINES[data[6] as number] ?? 'overhead',
    enclosureModules: data[7],
    ipRating: IP_RATINGS[data[8] as number] ?? 'IP40',
    ikRating: IK_RATINGS[data[9] as number] ?? 'IK08',
    height: data[10],
    room: ROOMS[data[11] as number] ?? 'entrance',
    devices,
    ...power,
    ...meta,
    ...(solar ? { solar } : {}),
  };
}

/** Builds a self-contained URL: compact project data travels deflated in the fragment. */
export function encodeProjectLink(
  project: Project,
  target: DeepLinkTarget,
  baseUrl: string,
): string {
  const json = JSON.stringify(compactProject(project));
  const compressed = deflateSync(strToU8(json), { level: 9 });
  const base = baseUrl.split('#')[0] ?? baseUrl;
  return `${base}#${target}=${bytesToBase64Url(compressed)}`;
}

/**
 * Parses a deep link from a location hash. The project is sanitized with the
 * same validation rules as JSON imports before being returned.
 */
export function parseProjectLink(hash: string): DeepLinkResult | null {
  const match = /^#?(project|report)=([A-Za-z0-9_-]+)$/.exec(hash.trim());
  if (!match) return null;
  const target = match[1] as DeepLinkTarget;
  const encoded = match[2]!;
  if (encoded.length === 0 || encoded.length > MAX_ENCODED_LENGTH) return null;

  try {
    const compressed = base64UrlToBytes(encoded);
    if (compressed.length === 0 || compressed.length > MAX_COMPRESSED_BYTES) return null;
    const json = strFromU8(inflateSync(compressed));
    if (json.length === 0 || json.length > MAX_JSON_LENGTH) return null;

    let projectJson = json;
    if (json.startsWith('[')) {
      const expanded = expandCompactProject(JSON.parse(json) as unknown);
      if (!expanded) return null;
      projectJson = JSON.stringify(expanded);
    }

    const parsed = parseProjectFile(projectJson);
    if (!parsed.ok) return null;
    return { project: parsed.project, target };
  } catch {
    return null;
  }
}
