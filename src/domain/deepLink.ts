import { deflateSync, inflateSync, strFromU8, strToU8 } from 'fflate';
import { parseProjectFile } from './serialization';
import type { Device, Project } from './types';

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
const IP_RATINGS = ['IP20', 'IP30', 'IP40', 'IP54'] as const;
const IK_RATINGS = ['IK05', 'IK07', 'IK08', 'IK10'] as const;
const ROOMS = ['entrance', 'hall', 'kitchen', 'living', 'bedroom', 'bathroom', 'garage', 'other'] as const;
const RCD_TYPES = ['A', 'AC', 'F', 'B'] as const;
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
      ];
    case 'mcb':
      return [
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
      ];
    case 'spd':
      return [3, device.rail, device.slot, device.label, device.poles, device.uc, device.imax, device.up];
    case 'contactor':
      return [4, device.rail, device.slot, device.label, device.rating, device.poles];
  }
}

/** Compact array representation used inside the URL fragment. */
function compactProject(project: Project): unknown[] {
  return [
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
  ];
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
        });
        break;
      case 2: {
        const nameKey = typeof raw[4] === 'string' && raw[4].length > 0 ? raw[4] : undefined;
        const name = typeof raw[5] === 'string' && raw[5].length > 0 ? raw[5] : undefined;
        const rcdIndex = typeof raw[14] === 'number' ? raw[14] : -1;
        devices.push({
          id,
          type: 'mcb',
          rail: raw[1],
          slot: raw[2],
          code: raw[3],
          ...(nameKey ? { nameKey } : {}),
          ...(name ? { name } : {}),
          rating: raw[6],
          curve: raw[7],
          phaseSystem: SYSTEMS[raw[8] as number] ?? 'mono',
          section: raw[9],
          length: raw[10],
          power: raw[11],
          cosPhi: raw[12],
          use: USES[raw[13] as number] ?? 'other',
          rcdId: rcdIndex >= 0 && rcdIndex < ids.length ? ids[rcdIndex]! : null,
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
