import {
  deviceModules,
  getMcbs,
  getRcds,
  nextPhase,
  recommendedSection,
} from './calc';
import { createId } from './ids';
import { canFitEnclosure, findFirstFit, findNearestFreeSlot } from './layout';
import { peSectionForPhase } from './powerSystem';
import { rowsForEnclosure, standardCircuitForCode } from './rebt';
import type {
  BreakerRating,
  ContactorDevice,
  Device,
  DeviceType,
  IgaDevice,
  IgaRating,
  McbDevice,
  Project,
  ProjectSettingsPatch,
  RcdDevice,
  Section,
  SpdDevice,
  SwitchState,
} from './types';

export type OperationResult =
  | { ok: true; project: Project }
  | { ok: false; error: 'notFound' | 'noSpace' | 'enclosureInUse' };

export type AddDeviceResult =
  | { ok: true; project: Project; device: Device }
  | { ok: false; error: 'notFound' | 'noSpace' | 'enclosureInUse' };

function touch(project: Project, changes: Partial<Project>): Project {
  return { ...project, ...changes, updatedAt: new Date().toISOString() };
}

function nextSuffixedLabel(project: Project, type: DeviceType, base: string): string {
  const labels = project.devices
    .filter((device) => device.type === type && 'label' in device)
    .map((device) => (device as { label: string }).label);
  if (!labels.includes(base)) return base;
  let suffix = 2;
  while (labels.includes(`${base} ${suffix}`)) suffix += 1;
  return `${base} ${suffix}`;
}

function nextRcdLabel(project: Project): string {
  const labels = getRcds(project).map((rcd) => rcd.label.trim());
  let max = 0;
  for (const label of labels) {
    const match = /^ID\s*(\d+)$/i.exec(label);
    if (match) max = Math.max(max, Number.parseInt(match[1] ?? '0', 10));
  }
  return `ID ${max + 1}`;
}

function nextContactorLabel(project: Project): string {
  const labels = project.devices
    .filter((device): device is ContactorDevice => device.type === 'contactor')
    .map((device) => device.label.trim());
  let max = 0;
  for (const label of labels) {
    const match = /^KM\s*(\d+)$/i.exec(label);
    if (match) max = Math.max(max, Number.parseInt(match[1] ?? '0', 10));
  }
  return `KM${max + 1}`;
}

export function nextMcbCode(project: Project): string {
  const mcbs = getMcbs(project);
  const prefixes = mcbs
    .map((mcb) => /^([A-Za-z]+)(\d+)$/.exec(mcb.code.trim()))
    .filter((match): match is RegExpExecArray => match !== null)
    .map((match) => match[1]?.toUpperCase() ?? 'C');
  const prefix =
    prefixes[0] ?? (project.installation === 'dwelling' ? 'C' : 'L');
  let max = 0;
  for (const mcb of mcbs) {
    const match = /^([A-Za-z]+)(\d+)$/.exec(mcb.code.trim());
    if (match && match[1]?.toUpperCase() === prefix) {
      max = Math.max(max, Number.parseInt(match[2] ?? '0', 10));
    }
  }
  const next = max + 1;
  const candidate = `${prefix}${next}`;
  // Avoid colliding with an existing literal code such as "C1" when the
  // selected prefix comes from a different series.
  return mcbs.some((mcb) => mcb.code.trim().toUpperCase() === candidate)
    ? nextMcbCode({ ...project, devices: [...project.devices, { ...mcbs[0]!, code: candidate }] })
    : candidate;
}

function defaultIgaRating(project: Project): IgaRating {
  if (project.installation === 'dwelling' && project.grade === 'basic') return 25;
  return 40;
}

function defaultRcdRating(project: Project): RcdDevice['rating'] {
  const iga = project.devices.find((device): device is IgaDevice => device.type === 'iga');
  const needed = iga?.rating ?? 40;
  if (needed <= 25) return 25;
  if (needed <= 40) return 40;
  return 63;
}

function defaultMcbData(code: string, project: Project): {
  rating: BreakerRating;
  section: Section;
  use: McbDevice['use'];
  nameKey: string;
} {
  const standard = project.installation === 'dwelling' ? standardCircuitForCode(code) : undefined;
  if (standard) {
    return {
      rating: standard.rating,
      section: standard.section,
      use: standard.use,
      nameKey: standard.nameKey,
    };
  }
  return { rating: 16, section: 2.5, use: 'other', nameKey: 'circuits.extra' };
}

function pickRcdForNewCircuit(project: Project): string | null {
  const rcds = getRcds(project);
  if (rcds.length === 0) return null;
  const mcbs = getMcbs(project);
  const sorted = [...rcds].sort((a, b) => {
    const countA = mcbs.filter((mcb) => mcb.rcdId === a.id).length;
    const countB = mcbs.filter((mcb) => mcb.rcdId === b.id).length;
    return countA - countB || a.rail - b.rail || a.slot - b.slot;
  });
  return sorted[0]?.id ?? null;
}

/** Builds a new device with sensible REBT-oriented defaults (without placing it yet). */
export function buildNewDevice(project: Project, type: DeviceType): Device {
  const poles: 2 | 4 = project.system === 'tri' ? 4 : 2;
  const base = { id: createId(type), rail: 0, slot: 0 };

  switch (type) {
    case 'iga': {
      const device: IgaDevice = {
        ...base,
        id: createId('iga'),
        type: 'iga',
        label: nextSuffixedLabel(project, 'iga', 'IGA'),
        rating: defaultIgaRating(project),
        poles,
        breakingCapacity: 6,
        curve: 'C',
      };
      return device;
    }
    case 'rcd': {
      const device: RcdDevice = {
        ...base,
        id: createId('rcd'),
        type: 'rcd',
        label: nextRcdLabel(project),
        rating: defaultRcdRating(project),
        sensitivity: 30,
        rcdType: 'A',
        poles,
        selective: false,
        dcLeakage6mA: false,
      };
      return device;
    }
    case 'mcb': {
      const code = nextMcbCode(project);
      const data = defaultMcbData(code, project);
      const device: McbDevice = {
        ...base,
        id: createId('mcb'),
        type: 'mcb',
        code,
        nameKey: data.nameKey,
        rating: data.rating,
        curve: 'C',
        breakingCapacity: 6,
        phaseSystem: project.system,
        section: data.section,
        length: 15,
        power: 1000,
        cosPhi: 1,
        use: data.use,
        rcdId: pickRcdForNewCircuit(project),
        installationMethod: 'B1',
        insulation: 'PVC',
        grouping: 1,
        ambientTempC: 40,
        phase: nextPhase(project),
        motorStartFactor: 1,
      };
      if (code.trim().toUpperCase().startsWith('C') && data.nameKey === 'circuits.extra') {
        // Custom codes keep the generic translated name.
        device.nameKey = 'circuits.extra';
      }
      return device;
    }
    case 'spd': {
      const device: SpdDevice = {
        ...base,
        id: createId('spd'),
        type: 'spd',
        label: nextSuffixedLabel(project, 'spd', 'DPS'),
        poles,
        uc: 275,
        in: 20,
        imax: 40,
        up: 1.5,
        spdType: 2,
      };
      return device;
    }
    case 'contactor': {
      const device: ContactorDevice = {
        ...base,
        id: createId('contactor'),
        type: 'contactor',
        label: nextContactorLabel(project),
        rating: 25,
        poles,
        coilVoltage: 230,
      };
      return device;
    }
  }
}

export function addDevice(project: Project, type: DeviceType): AddDeviceResult {
  const device = buildNewDevice(project, type);
  const rows = rowsForEnclosure(project.enclosureModules);
  const placement = findFirstFit(project.devices, rows, deviceModules(device));
  if (!placement) return { ok: false, error: 'noSpace' };

  const placed: Device = { ...device, ...placement };
  const next = touch(project, {
    devices: [...project.devices, placed],
    simulation: {
      ...project.simulation,
      switches: { ...project.simulation.switches, [placed.id]: 'on' },
    },
  });
  return { ok: true, project: next, device: placed };
}

/**
 * Adds a device on a specific rail, snapping to the nearest free gap around
 * the requested module. Used by drag-and-drop from the library.
 */
export function addDeviceAt(
  project: Project,
  type: DeviceType,
  rail: number,
  desiredSlot: number,
): AddDeviceResult {
  const device = buildNewDevice(project, type);
  const rows = rowsForEnclosure(project.enclosureModules);
  const slot = findNearestFreeSlot(
    project.devices,
    rows,
    rail,
    deviceModules(device),
    desiredSlot,
  );
  if (slot === null) return { ok: false, error: 'noSpace' };

  const placed: Device = { ...device, rail, slot };
  const next = touch(project, {
    devices: [...project.devices, placed],
    simulation: {
      ...project.simulation,
      switches: { ...project.simulation.switches, [placed.id]: 'on' },
    },
  });
  return { ok: true, project: next, device: placed };
}

export function duplicateDevice(project: Project, deviceId: string): AddDeviceResult {
  const original = project.devices.find((device) => device.id === deviceId);
  if (!original) return { ok: false, error: 'notFound' };
  return pasteDevice(project, original);
}

/**
 * Inserts a copy of a device template (e.g. from the internal clipboard) with a
 * fresh identifier, circuit code/label and placement. Dangling RCD references
 * are re-assigned to the least loaded RCD of the destination project.
 */
export function pasteDevice(project: Project, source: Device): AddDeviceResult {
  let copy: Device;
  switch (source.type) {
    case 'mcb': {
      const code = nextMcbCode(project);
      const standard = standardCircuitForCode(code);
      const hadStandardName = source.nameKey?.startsWith('circuits.c') ?? false;
      const rcdExists =
        source.rcdId !== null && getRcds(project).some((rcd) => rcd.id === source.rcdId);
      copy = {
        ...source,
        id: createId('mcb'),
        rail: 0,
        slot: 0,
        code,
        rcdId: rcdExists ? source.rcdId : pickRcdForNewCircuit(project),
        ...(source.nameKey
          ? {
              nameKey: standard
                ? standard.nameKey
                : hadStandardName
                  ? 'circuits.extra'
                  : source.nameKey,
              name: undefined,
            }
          : { name: source.name, nameKey: undefined }),
      };
      break;
    }
    case 'rcd':
      copy = {
        ...source,
        id: createId('rcd'),
        rail: 0,
        slot: 0,
        label: nextRcdLabel(project),
      };
      break;
    case 'iga':
      copy = {
        ...source,
        id: createId('iga'),
        rail: 0,
        slot: 0,
        label: nextSuffixedLabel(project, 'iga', 'IGA'),
      };
      break;
    case 'spd':
      copy = {
        ...source,
        id: createId('spd'),
        rail: 0,
        slot: 0,
        label: nextSuffixedLabel(project, 'spd', 'DPS'),
      };
      break;
    case 'contactor':
      copy = {
        ...source,
        id: createId('contactor'),
        rail: 0,
        slot: 0,
        label: nextContactorLabel(project),
      };
      break;
  }

  const rows = rowsForEnclosure(project.enclosureModules);
  const placement = findFirstFit(project.devices, rows, deviceModules(copy));
  if (!placement) return { ok: false, error: 'noSpace' };

  const placed: Device = { ...copy, ...placement };
  const next = touch(project, {
    devices: [...project.devices, placed],
    simulation: {
      ...project.simulation,
      switches: { ...project.simulation.switches, [placed.id]: 'on' },
    },
  });
  return { ok: true, project: next, device: placed };
}

export function removeDevice(project: Project, deviceId: string): OperationResult {
  const target = project.devices.find((device) => device.id === deviceId);
  if (!target) return { ok: false, error: 'notFound' };

  const devices = project.devices
    .filter((device) => device.id !== deviceId)
    .map((device) =>
      device.type === 'mcb' && device.rcdId === deviceId ? { ...device, rcdId: null } : device,
    );
  const switches: Record<string, SwitchState> = { ...project.simulation.switches };
  delete switches[deviceId];

  const loadPowers = { ...project.loadSimulation.powers };
  const loadConnected = { ...project.loadSimulation.connected };
  delete loadPowers[deviceId];
  delete loadConnected[deviceId];

  return {
    ok: true,
    project: touch(project, {
      devices,
      simulation: { ...project.simulation, switches },
      loadSimulation: { powers: loadPowers, connected: loadConnected },
    }),
  };
}

export function setCircuitRcd(
  project: Project,
  mcbId: string,
  rcdId: string | null,
): OperationResult {
  const mcb = project.devices.find((device) => device.id === mcbId);
  if (!mcb || mcb.type !== 'mcb') return { ok: false, error: 'notFound' };
  if (rcdId !== null) {
    const rcd = project.devices.find((device) => device.id === rcdId);
    if (!rcd || rcd.type !== 'rcd') return { ok: false, error: 'notFound' };
  }
  return {
    ok: true,
    project: touch(project, {
      devices: project.devices.map((device) =>
        device.id === mcbId && device.type === 'mcb' ? { ...device, rcdId } : device,
      ),
    }),
  };
}

/**
 * Replaces a circuit's cable section with the smallest standard section that
 * satisfies In ≤ Iz and the voltage-drop limit, and propagates the required
 * main protective conductor section when needed.
 */
export function applyRecommendedSection(
  project: Project,
  mcbId: string,
): OperationResult {
  const mcb = project.devices.find(
    (device): device is McbDevice => device.id === mcbId && device.type === 'mcb',
  );
  if (!mcb) return { ok: false, error: 'notFound' };
  const recommended = recommendedSection(mcb);
  if (!recommended) return { ok: false, error: 'notFound' };
  const requiredPe = peSectionForPhase(recommended.section);
  const earthConductorSection =
    project.earthConductorSection >= requiredPe
      ? project.earthConductorSection
      : requiredPe;
  if (!recommended.changed && earthConductorSection === project.earthConductorSection) {
    return { ok: true, project };
  }
  return {
    ok: true,
    project: touch(project, {
      earthConductorSection,
      devices: project.devices.map((device) =>
        device.id === mcbId && device.type === 'mcb'
          ? { ...device, section: recommended.section }
          : device,
      ),
    }),
  };
}

export function applySettings(
  project: Project,
  patch: ProjectSettingsPatch,
): OperationResult {
  if (patch.enclosureModules !== undefined) {
    if (!canFitEnclosure(project.devices, patch.enclosureModules)) {
      return { ok: false, error: 'enclosureInUse' };
    }
  }

  const nextName = patch.name !== undefined ? patch.name.trim().slice(0, 60) : undefined;
  const hasNewName = nextName !== undefined && nextName.length > 0;

  const next: Project = {
    ...project,
    ...patch,
    ...(hasNewName ? { name: nextName, nameKey: undefined } : {}),
    ...(nextName === '' && patch.name !== undefined ? { name: project.name, nameKey: project.nameKey } : {}),
    updatedAt: new Date().toISOString(),
  };

  return { ok: true, project: next };
}

/** Deep-clones a project with fresh device identifiers and remapped RCD links. */
export function duplicateProject(project: Project, newName: string, now = new Date()): Project {
  const idMap = new Map<string, string>();
  for (const device of project.devices) {
    idMap.set(device.id, createId(device.type));
  }

  const iso = now.toISOString();
  const devices: Device[] = project.devices.map((device) => {
    const newId = idMap.get(device.id) ?? createId(device.type);
    if (device.type === 'mcb') {
      return {
        ...device,
        id: newId,
        rcdId: device.rcdId ? (idMap.get(device.rcdId) ?? null) : null,
      };
    }
    return { ...device, id: newId };
  });

  const switches: Record<string, SwitchState> = Object.fromEntries(
    devices.map((device) => [device.id, 'on' as SwitchState]),
  );

  const remap = <T,>(source: Record<string, T>): Record<string, T> => {
    const result: Record<string, T> = {};
    for (const [oldId, value] of Object.entries(source)) {
      const newId = idMap.get(oldId);
      if (newId) result[newId] = value;
    }
    return result;
  };

  return {
    ...project,
    id: createId('prj'),
    name: newName,
    nameKey: undefined,
    createdAt: iso,
    updatedAt: iso,
    devices,
    simulation: { loadFactor: 1, switches },
    loadSimulation: {
      powers: remap(project.loadSimulation.powers),
      connected: remap(project.loadSimulation.connected),
    },
  };
}
