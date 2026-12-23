import { deviceModules } from './calc';
import { MODULES_PER_ROW, rowsForEnclosure } from './rebt';
import type { Device, EnclosureModules, Project } from './types';

export interface Placement {
  rail: number;
  slot: number;
}

export type LayoutResult =
  | { ok: true; project: Project }
  | { ok: false; error: 'noSpace' | 'notFound' };

function rangesOverlap(aStart: number, aWidth: number, bStart: number, bWidth: number): boolean {
  return aStart < bStart + bWidth && bStart < aStart + aWidth;
}

/**
 * Checks whether a device of `modules` width can be placed at `rail`/`slot`.
 * Devices may leave empty module gaps; overlapping is never allowed.
 */
export function canPlace(
  devices: Device[],
  rows: number,
  rail: number,
  slot: number,
  modules: number,
  excludeId?: string,
): boolean {
  if (!Number.isInteger(rail) || !Number.isInteger(slot)) return false;
  if (rail < 0 || rail >= rows) return false;
  if (slot < 0 || slot + modules > MODULES_PER_ROW) return false;
  return !devices.some(
    (device) =>
      device.id !== excludeId &&
      device.rail === rail &&
      rangesOverlap(slot, modules, device.slot, deviceModules(device)),
  );
}

/** First left-to-right, top-to-bottom free placement for a new device. */
export function findFirstFit(devices: Device[], rows: number, modules: number): Placement | null {
  for (let rail = 0; rail < rows; rail += 1) {
    for (let slot = 0; slot <= MODULES_PER_ROW - modules; slot += 1) {
      if (canPlace(devices, rows, rail, slot, modules)) return { rail, slot };
    }
  }
  return null;
}

/** Closest free slot on a given rail to the desired starting module. */
export function findNearestFreeSlot(
  devices: Device[],
  rows: number,
  rail: number,
  modules: number,
  desiredSlot: number,
  excludeId?: string,
): number | null {
  if (rail < 0 || rail >= rows) return null;
  const maxSlot = MODULES_PER_ROW - modules;
  if (maxSlot < 0) return null;
  const clampedDesired = Math.min(maxSlot, Math.max(0, Math.round(desiredSlot)));
  const slots = Array.from({ length: maxSlot + 1 }, (_, slot) => slot).sort((a, b) => {
    const distance = Math.abs(a - clampedDesired) - Math.abs(b - clampedDesired);
    return distance !== 0 ? distance : a - b;
  });
  for (const slot of slots) {
    if (canPlace(devices, rows, rail, slot, modules, excludeId)) return slot;
  }
  return null;
}

/** Tries the preferred rail/slot first and then any other free position. */
export function findPlacementNear(
  devices: Device[],
  rows: number,
  modules: number,
  preferredRail: number,
  preferredSlot: number,
  excludeId?: string,
): Placement | null {
  const preferred = findNearestFreeSlot(
    devices,
    rows,
    preferredRail,
    modules,
    preferredSlot,
    excludeId,
  );
  if (preferred !== null) return { rail: preferredRail, slot: preferred };
  return findFirstFit(devices, rows, modules);
}

export function canFitEnclosure(devices: Device[], modules: EnclosureModules): boolean {
  const rows = rowsForEnclosure(modules);
  return devices.every((device) => device.rail >= 0 && device.rail < rows);
}

function replaceDevice(project: Project, updated: Device): Project {
  return {
    ...project,
    devices: project.devices.map((device) => (device.id === updated.id ? updated : device)),
    updatedAt: new Date().toISOString(),
  };
}

/**
 * Applies an edited device. If its module width grew (for example a 2P breaker
 * converted to 4P) it is relocated to the closest free position or rejected.
 */
export function tryUpdateDevice(project: Project, updated: Device): LayoutResult {
  const current = project.devices.find((device) => device.id === updated.id);
  if (!current) return { ok: false, error: 'notFound' };

  const rows = rowsForEnclosure(project.enclosureModules);
  const modules = deviceModules(updated);

  if (canPlace(project.devices, rows, updated.rail, updated.slot, modules, updated.id)) {
    return { ok: true, project: replaceDevice(project, updated) };
  }

  const placement = findPlacementNear(
    project.devices,
    rows,
    modules,
    current.rail,
    current.slot,
    updated.id,
  );
  if (!placement) return { ok: false, error: 'noSpace' };
  return { ok: true, project: replaceDevice(project, { ...updated, ...placement }) };
}

export function moveDevice(
  project: Project,
  deviceId: string,
  rail: number,
  desiredSlot: number,
): LayoutResult {
  const device = project.devices.find((item) => item.id === deviceId);
  if (!device) return { ok: false, error: 'notFound' };

  const rows = rowsForEnclosure(project.enclosureModules);
  const modules = deviceModules(device);
  const slot = findNearestFreeSlot(project.devices, rows, rail, modules, desiredSlot, deviceId);
  if (slot === null) return { ok: false, error: 'noSpace' };
  return { ok: true, project: replaceDevice(project, { ...device, rail, slot }) };
}

export function moveDeviceToRail(
  project: Project,
  deviceId: string,
  targetRail: number,
): LayoutResult {
  const device = project.devices.find((item) => item.id === deviceId);
  if (!device) return { ok: false, error: 'notFound' };
  return moveDevice(project, deviceId, targetRail, device.slot);
}

/** Keyboard nudging: horizontal moves keep the slot exact, vertical moves look for the nearest gap. */
export function nudgeDevice(project: Project, deviceId: string, dx: number, dy: number): LayoutResult {
  const device = project.devices.find((item) => item.id === deviceId);
  if (!device) return { ok: false, error: 'notFound' };

  const rows = rowsForEnclosure(project.enclosureModules);
  const modules = deviceModules(device);

  if (dx !== 0 && dy === 0) {
    const maxSlot = MODULES_PER_ROW - modules;
    const freeSlots: number[] = [];
    for (let slot = 0; slot <= maxSlot; slot += 1) {
      if (canPlace(project.devices, rows, device.rail, slot, modules, device.id)) {
        freeSlots.push(slot);
      }
    }

    // Try a one-module step first; if the neighbour is occupied, jump to the
    // closest free gap in the requested direction.
    const exact = device.slot + dx;
    let target: number | null = freeSlots.includes(exact) ? exact : null;
    if (target === null) {
      const directional = freeSlots.filter((slot) =>
        dx > 0 ? slot > device.slot : slot < device.slot,
      );
      if (directional.length > 0) {
        target = dx > 0 ? Math.min(...directional) : Math.max(...directional);
      }
    }
    if (target === null) return { ok: false, error: 'noSpace' };
    return { ok: true, project: replaceDevice(project, { ...device, slot: target }) };
  }

  if (dy !== 0 && dx === 0) {
    const rail = device.rail + dy;
    const slot = findNearestFreeSlot(project.devices, rows, rail, modules, device.slot, device.id);
    if (slot === null) return { ok: false, error: 'noSpace' };
    return { ok: true, project: replaceDevice(project, { ...device, rail, slot }) };
  }

  return { ok: false, error: 'noSpace' };
}

/** Ensures an imported device list has valid, non-overlapping positions. */
export function repairLayout(devices: Device[], rows: number): Device[] {
  const accepted: Device[] = [];
  for (const device of devices) {
    const modules = deviceModules(device);
    const placement: Placement | null = canPlace(accepted, rows, device.rail, device.slot, modules)
      ? { rail: device.rail, slot: device.slot }
      : findFirstFit(accepted, rows, modules);
    if (placement) accepted.push({ ...device, ...placement });
  }
  return accepted;
}
