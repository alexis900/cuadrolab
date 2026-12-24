import { createId } from './ids';
import { POWER_SETTINGS_DEFAULTS } from './powerSystem';
import { createDefaultSolarConfig } from './solar';
import type {
  CircuitUse,
  Device,
  EnclosureModules,
  IgaDevice,
  IgaRating,
  InstallationType,
  McbDevice,
  Project,
  RcdDevice,
  Section,
  SpdDevice,
  SupplyLine,
  SupplySystem,
  SwitchState,
} from './types';

export type TemplateId = 'elevated' | 'elevated-solar' | 'basic' | 'commercial' | 'blank';

export interface TemplateInfo {
  id: TemplateId;
  nameKey: string;
  descriptionKey: string;
  enclosureModules: EnclosureModules;
  circuitCount: number;
  featured?: boolean;
}

export const TEMPLATES: readonly TemplateInfo[] = [
  {
    id: 'elevated',
    nameKey: 'templates.elevated.name',
    descriptionKey: 'templates.elevated.description',
    enclosureModules: 36,
    circuitCount: 9,
    featured: true,
  },
  {
    id: 'elevated-solar',
    nameKey: 'templates.solar.name',
    descriptionKey: 'templates.solar.description',
    enclosureModules: 36,
    circuitCount: 9,
  },
  {
    id: 'basic',
    nameKey: 'templates.basic.name',
    descriptionKey: 'templates.basic.description',
    enclosureModules: 24,
    circuitCount: 5,
  },
  {
    id: 'commercial',
    nameKey: 'templates.commercial.name',
    descriptionKey: 'templates.commercial.description',
    enclosureModules: 36,
    circuitCount: 8,
  },
  {
    id: 'blank',
    nameKey: 'templates.blank.name',
    descriptionKey: 'templates.blank.description',
    enclosureModules: 36,
    circuitCount: 0,
  },
];

const DEFAULT_POWER_FACTOR = 1;

function makeIga(
  rail: number,
  slot: number,
  rating: IgaRating,
  poles: 2 | 4 = 2,
  label = 'IGA',
): IgaDevice {
  return {
    id: createId('iga'),
    type: 'iga',
    rail,
    slot,
    label,
    rating,
    poles,
    breakingCapacity: 6,
    curve: 'C',
  };
}

function makeRcdBase(rail: number, slot: number, label: string, rating: 25 | 40 | 63 = 40, poles: 2 | 4 = 2): RcdDevice {
  return {
    id: createId('rcd'),
    type: 'rcd',
    rail,
    slot,
    label,
    rating,
    sensitivity: 30,
    rcdType: 'A',
    poles,
    selective: false,
    dcLeakage6mA: false,
  };
}

function makeRcd(
  rail: number,
  slot: number,
  label: string,
  rating: 25 | 40 | 63 = 40,
  poles: 2 | 4 = 2,
): RcdDevice {
  return makeRcdBase(rail, slot, label, rating, poles);
}

function makeSpd(rail: number, slot: number): SpdDevice {
  return {
    id: createId('spd'),
    type: 'spd',
    rail,
    slot,
    label: 'DPS',
    poles: 2,
    uc: 275,
    in: 20,
    imax: 40,
    up: 1.5,
    spdType: 2,
  };
}

interface CircuitSeed {
  code: string;
  nameKey: string;
  rating: McbDevice['rating'];
  section: Section;
  length: number;
  power: number;
  use: CircuitUse;
  curve?: McbDevice['curve'];
  cosPhi?: number;
  phaseSystem?: SupplySystem;
}

function makeMcb(
  seed: CircuitSeed,
  rail: number,
  slot: number,
  rcdId: string | null,
): McbDevice {
  return {
    id: createId('mcb'),
    type: 'mcb',
    rail,
    slot,
    code: seed.code,
    nameKey: seed.nameKey,
    rating: seed.rating,
    curve: seed.curve ?? 'C',
    breakingCapacity: 6,
    phaseSystem: seed.phaseSystem ?? 'mono',
    section: seed.section,
    length: seed.length,
    power: seed.power,
    cosPhi: seed.cosPhi ?? DEFAULT_POWER_FACTOR,
    use: seed.use,
    rcdId,
    installationMethod: 'B1',
    insulation: 'PVC',
    grouping: 1,
    ambientTempC: 40,
    phase: 'L1',
    motorStartFactor: 1,
  };
}

function switchesFor(devices: Device[]): Record<string, SwitchState> {
  return Object.fromEntries(devices.map((device) => [device.id, 'on' as SwitchState]));
}

interface ProjectSeed {
  id: TemplateId;
  nameKey: string;
  installation: InstallationType;
  grade: Project['grade'];
  system: SupplySystem;
  supplyLine: SupplyLine;
  enclosureModules: EnclosureModules;
  ipRating: Project['ipRating'];
  ikRating: Project['ikRating'];
  height: number;
  room: Project['room'];
  devices: Device[];
}

function buildProject(seed: ProjectSeed, now: Date): Project {
  const iso = now.toISOString();
  return {
    schemaVersion: 2,
    id: createId('prj'),
    nameKey: seed.nameKey,
    createdAt: iso,
    updatedAt: iso,
    installation: seed.installation,
    grade: seed.grade,
    system: seed.system,
    supplyLine: seed.supplyLine,
    enclosureModules: seed.enclosureModules,
    ipRating: seed.ipRating,
    ikRating: seed.ikRating,
    height: seed.height,
    room: seed.room,
    locationProfile: 'standard',
    ...POWER_SETTINGS_DEFAULTS,
    clientName: '',
    clientAddress: '',
    installerName: '',
    installerLicense: '',
    laborHours: 8,
    laborRateEurPerHour: 30,
    marginPercent: 15,
    vatPercent: 21,
    devices: seed.devices,
    simulation: {
      loadFactor: 1,
      switches: switchesFor(seed.devices),
    },
    loadSimulation: {
      powers: {},
      connected: {},
    },
    solar: createDefaultSolarConfig(false),
    snapshots: [],
  };
}

function createElevated(now: Date): Project {
  const iga = makeIga(0, 0, 40);
  const rcd1 = makeRcd(0, 2, 'ID 1', 40);
  const rcd2 = makeRcd(0, 4, 'ID 2', 40);
  const spd = makeSpd(0, 6);

  const seeds: Array<{ seed: CircuitSeed; rail: number; slot: number; rcdId: string }> = [
    {
      seed: { code: 'C1', nameKey: 'circuits.c1', rating: 10, section: 1.5, length: 20, power: 400, use: 'lighting' },
      rail: 1,
      slot: 0,
      rcdId: rcd1.id,
    },
    {
      seed: { code: 'C2', nameKey: 'circuits.c2', rating: 16, section: 2.5, length: 18, power: 1100, use: 'other' },
      rail: 1,
      slot: 2,
      rcdId: rcd1.id,
    },
    {
      seed: { code: 'C3', nameKey: 'circuits.c3', rating: 25, section: 6, length: 14, power: 2600, use: 'other' },
      rail: 1,
      slot: 4,
      rcdId: rcd1.id,
    },
    {
      seed: { code: 'C4', nameKey: 'circuits.c4', rating: 20, section: 4, length: 16, power: 1400, use: 'other' },
      rail: 1,
      slot: 6,
      rcdId: rcd1.id,
    },
    {
      seed: { code: 'C5', nameKey: 'circuits.c5', rating: 16, section: 2.5, length: 15, power: 800, use: 'other' },
      rail: 1,
      slot: 8,
      rcdId: rcd1.id,
    },
    {
      seed: { code: 'C8', nameKey: 'circuits.c8', rating: 25, section: 6, length: 18, power: 1000, use: 'other' },
      rail: 2,
      slot: 0,
      rcdId: rcd2.id,
    },
    {
      seed: { code: 'C9', nameKey: 'circuits.c9', rating: 25, section: 6, length: 18, power: 1000, use: 'other' },
      rail: 2,
      slot: 2,
      rcdId: rcd2.id,
    },
    {
      seed: { code: 'C10', nameKey: 'circuits.c10', rating: 16, section: 2.5, length: 14, power: 700, use: 'other' },
      rail: 2,
      slot: 4,
      rcdId: rcd2.id,
    },
    {
      seed: { code: 'C11', nameKey: 'circuits.c11', rating: 10, section: 1.5, length: 22, power: 200, use: 'other' },
      rail: 2,
      slot: 6,
      rcdId: rcd2.id,
    },
  ];

  const devices: Device[] = [
    iga,
    rcd1,
    rcd2,
    spd,
    ...seeds.map((item) => makeMcb(item.seed, item.rail, item.slot, item.rcdId)),
  ];

  return buildProject(
    {
      id: 'elevated',
      nameKey: 'templates.elevated.name',
      installation: 'dwelling',
      grade: 'elevated',
      system: 'mono',
      supplyLine: 'overhead',
      enclosureModules: 36,
      ipRating: 'IP40',
      ikRating: 'IK08',
      height: 1.6,
      room: 'entrance',
      devices,
    },
    now,
  );
}

function createBasic(now: Date): Project {
  const iga = makeIga(0, 0, 25);
  const rcd = makeRcd(0, 2, 'ID 1', 40);
  const spd = makeSpd(0, 4);

  const seeds: Array<{ seed: CircuitSeed; slot: number }> = [
    { seed: { code: 'C1', nameKey: 'circuits.c1', rating: 10, section: 1.5, length: 16, power: 300, use: 'lighting' }, slot: 0 },
    { seed: { code: 'C2', nameKey: 'circuits.c2', rating: 16, section: 2.5, length: 16, power: 1000, use: 'other' }, slot: 2 },
    { seed: { code: 'C3', nameKey: 'circuits.c3', rating: 25, section: 6, length: 12, power: 2600, use: 'other' }, slot: 4 },
    { seed: { code: 'C4', nameKey: 'circuits.c4', rating: 20, section: 4, length: 14, power: 1100, use: 'other' }, slot: 6 },
    { seed: { code: 'C5', nameKey: 'circuits.c5', rating: 16, section: 2.5, length: 14, power: 750, use: 'other' }, slot: 8 },
  ];

  const devices: Device[] = [
    iga,
    rcd,
    spd,
    ...seeds.map((item) => makeMcb(item.seed, 1, item.slot, rcd.id)),
  ];

  return buildProject(
    {
      id: 'basic',
      nameKey: 'templates.basic.name',
      installation: 'dwelling',
      grade: 'basic',
      system: 'mono',
      supplyLine: 'overhead',
      enclosureModules: 24,
      ipRating: 'IP40',
      ikRating: 'IK07',
      height: 1.6,
      room: 'entrance',
      devices,
    },
    now,
  );
}

function createCommercial(now: Date): Project {
  const iga = makeIga(0, 0, 50);
  const rcd1 = makeRcd(0, 2, 'ID 1', 63);
  const rcd2 = makeRcd(0, 4, 'ID 2', 63);
  const spd = makeSpd(0, 6);

  const seeds: Array<{ seed: CircuitSeed; rail: number; slot: number; rcdId: string }> = [
    { seed: { code: 'L1', nameKey: 'circuits.l1', rating: 10, section: 1.5, length: 24, power: 400, use: 'lighting' }, rail: 1, slot: 0, rcdId: rcd1.id },
    { seed: { code: 'L2', nameKey: 'circuits.l2', rating: 16, section: 2.5, length: 22, power: 1500, use: 'other' }, rail: 1, slot: 2, rcdId: rcd1.id },
    { seed: { code: 'L3', nameKey: 'circuits.l3', rating: 20, section: 4, length: 20, power: 1800, use: 'other' }, rail: 1, slot: 4, rcdId: rcd1.id },
    { seed: { code: 'L4', nameKey: 'circuits.l4', rating: 20, section: 4, length: 22, power: 1800, use: 'other' }, rail: 1, slot: 6, rcdId: rcd1.id },
    { seed: { code: 'L5', nameKey: 'circuits.l5', rating: 10, section: 1.5, length: 16, power: 600, use: 'lighting' }, rail: 1, slot: 8, rcdId: rcd2.id },
    { seed: { code: 'L6', nameKey: 'circuits.l6', rating: 25, section: 6, length: 14, power: 2200, use: 'other' }, rail: 2, slot: 0, rcdId: rcd2.id },
    { seed: { code: 'L7', nameKey: 'circuits.l7', rating: 10, section: 1.5, length: 18, power: 300, use: 'lighting' }, rail: 2, slot: 2, rcdId: rcd2.id },
    { seed: { code: 'L8', nameKey: 'circuits.l8', rating: 16, section: 2.5, length: 24, power: 1100, use: 'other' }, rail: 2, slot: 4, rcdId: rcd2.id },
  ];

  const devices: Device[] = [
    iga,
    rcd1,
    rcd2,
    spd,
    ...seeds.map((item) => makeMcb(item.seed, item.rail, item.slot, item.rcdId)),
  ];

  return buildProject(
    {
      id: 'commercial',
      nameKey: 'templates.commercial.name',
      installation: 'commercial',
      grade: 'elevated',
      system: 'mono',
      supplyLine: 'overhead',
      enclosureModules: 36,
      ipRating: 'IP40',
      ikRating: 'IK08',
      height: 1.3,
      room: 'hall',
      devices,
    },
    now,
  );
}

function createBlank(now: Date): Project {
  return buildProject(
    {
      id: 'blank',
      nameKey: 'templates.blank.name',
      installation: 'dwelling',
      grade: 'elevated',
      system: 'mono',
      supplyLine: 'overhead',
      enclosureModules: 36,
      ipRating: 'IP40',
      ikRating: 'IK08',
      height: 1.6,
      room: 'entrance',
      devices: [],
    },
    now,
  );
}

export function createProjectFromTemplate(id: TemplateId, now = new Date()): Project {
  switch (id) {
    case 'elevated':
      return createElevated(now);
    case 'elevated-solar': {
      const project = createElevated(now);
      return {
        ...project,
        nameKey: 'templates.solar.name',
        solar: createDefaultSolarConfig(true),
      };
    }
    case 'basic':
      return createBasic(now);
    case 'commercial':
      return createCommercial(now);
    case 'blank':
      return createBlank(now);
  }
}
