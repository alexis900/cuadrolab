import { getMcbs } from './calc';
import { analyzeSolar, solarGroups } from './solar';
import type { Device, Project, RcdDevice, Section } from './types';

/**
 * Orientative budget estimate built from the panel bill of materials.
 *
 * Unit prices are approximate Spanish retail prices (EUR, excluding VAT) for
 * guidance only; projects can adjust labour hours/rate, margin and VAT.
 */

export type BudgetCategory = 'material' | 'cable' | 'solar' | 'labor';
export type BudgetUnit = 'ud' | 'm' | 'h';

export interface BudgetLine {
  id: string;
  category: BudgetCategory;
  conceptKey: string;
  params: Record<string, string | number>;
  quantity: number;
  unit: BudgetUnit;
  unitPriceEur: number;
  totalEur: number;
}

export interface BudgetSummary {
  lines: BudgetLine[];
  materialsSubtotalEur: number;
  laborSubtotalEur: number;
  subtotalEur: number;
  marginPercent: number;
  marginEur: number;
  baseEur: number;
  vatPercent: number;
  vatEur: number;
  totalEur: number;
  deviceCount: number;
  cableMeters: number;
}

export const CABLE_PRICE_PER_METER: Record<Section, number> = {
  1.5: 0.35,
  2.5: 0.5,
  4: 0.75,
  6: 1.05,
  10: 1.65,
  16: 2.45,
  25: 3.6,
};

const IGA_PRICE: Record<number, number> = { 25: 18, 32: 22, 40: 26, 50: 34, 63: 42 };
const RCD_PRICE: Record<number, number> = { 25: 35, 40: 45, 63: 65 };
const MCB_PRICE: Record<number, number> = {
  6: 4.5,
  10: 4.5,
  13: 5,
  16: 5,
  20: 6.5,
  25: 8,
  32: 10,
  40: 13,
};
const CONTACTOR_PRICE: Record<number, number> = { 25: 28, 40: 38, 63: 55 };

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

export function deviceUnitPrice(device: Device): number {
  switch (device.type) {
    case 'iga': {
      const base = IGA_PRICE[device.rating] ?? 26;
      const breakingExtra = device.breakingCapacity >= 10 ? 15 : device.breakingCapacity >= 6 ? 4 : 0;
      return round2(base + breakingExtra);
    }
    case 'rcd': {
      const base = RCD_PRICE[device.rating] ?? 45;
      let extra = 0;
      if (device.rcdType === 'B') extra += 25;
      if (device.rcdType === 'F') extra += 15;
      if (device.selective) extra += 15;
      if (device.dcLeakage6mA) extra += 20;
      return round2(base + extra);
    }
    case 'mcb': {
      const base = MCB_PRICE[device.rating] ?? 6;
      const curveExtra = device.curve === 'D' ? 1 : 0;
      const breakingExtra =
        device.breakingCapacity >= 10
          ? 4
          : device.breakingCapacity >= 6
            ? 0
            : device.breakingCapacity >= 4.5
              ? -0.5
              : -1.5;
      return round2(Math.max(1, base + curveExtra + breakingExtra));
    }
    case 'spd': {
      const base = device.spdType === 1 ? 110 : device.spdType === 3 ? 35 : 65;
      const extra = (device.imax >= 65 ? 15 : 0) + (device.up <= 1.5 ? 5 : 0);
      return round2(base + extra);
    }
    case 'contactor':
      return CONTACTOR_PRICE[device.rating] ?? 35;
  }
}

function rcdPrice(rcd: RcdDevice): number {
  return deviceUnitPrice(rcd);
}

export function buildBudget(project: Project): BudgetSummary {
  const lines: BudgetLine[] = [];
  const pushLine = (line: Omit<BudgetLine, 'totalEur'>) => {
    lines.push({
      ...line,
      quantity: round2(line.quantity),
      unitPriceEur: round2(line.unitPriceEur),
      totalEur: round2(line.quantity * line.unitPriceEur),
    });
  };

  for (const device of project.devices) {
    if (device.type === 'rcd') {
      pushLine({
        id: `device-${device.id}`,
        category: 'material',
        conceptKey: 'budget.concept.rcd',
        params: {
          label: device.label,
          rating: device.rating,
          sensitivity: device.sensitivity,
          type: device.rcdType,
        },
        quantity: 1,
        unit: 'ud',
        unitPriceEur: rcdPrice(device),
      });
    } else if (device.type === 'mcb') {
      pushLine({
        id: `device-${device.id}`,
        category: 'material',
        conceptKey: 'budget.concept.mcb',
        params: {
          code: device.code,
          rating: device.rating,
          curve: device.curve,
          breaking: device.breakingCapacity,
        },
        quantity: 1,
        unit: 'ud',
        unitPriceEur: deviceUnitPrice(device),
      });
    } else if (device.type === 'iga') {
      pushLine({
        id: `device-${device.id}`,
        category: 'material',
        conceptKey: 'budget.concept.iga',
        params: {
          rating: device.rating,
          poles: device.poles,
          breaking: device.breakingCapacity,
        },
        quantity: 1,
        unit: 'ud',
        unitPriceEur: deviceUnitPrice(device),
      });
    } else if (device.type === 'spd') {
      pushLine({
        id: `device-${device.id}`,
        category: 'material',
        conceptKey: 'budget.concept.spd',
        params: { type: device.spdType, imax: device.imax, up: device.up },
        quantity: 1,
        unit: 'ud',
        unitPriceEur: deviceUnitPrice(device),
      });
    } else {
      pushLine({
        id: `device-${device.id}`,
        category: 'material',
        conceptKey: 'budget.concept.contactor',
        params: { rating: device.rating, poles: device.poles },
        quantity: 1,
        unit: 'ud',
        unitPriceEur: deviceUnitPrice(device),
      });
    }
  }

  let cableMeters = 0;
  for (const mcb of getMcbs(project)) {
    const conductors = mcb.phaseSystem === 'tri' ? 5 : 3;
    const meters = mcb.length * conductors;
    cableMeters += meters;
    pushLine({
      id: `cable-${mcb.id}`,
      category: 'cable',
      conceptKey: 'budget.concept.cable',
      params: { code: mcb.code, section: mcb.section, conductors },
      quantity: meters,
      unit: 'm',
      unitPriceEur: CABLE_PRICE_PER_METER[mcb.section] ?? 1,
    });
  }

  let deviceCount = project.devices.length;
  if (project.solar.enabled) {
    const solar = analyzeSolar(project.solar);
    const groups = solarGroups(project.solar);
    const totalStrings = groups.reduce((sum, group) => sum + group.strings, 0);
    deviceCount += solar.totalModules;
    pushLine({
      id: 'solar-modules',
      category: 'solar',
      conceptKey: 'budget.concept.solarModules',
      params: { watts: project.solar.moduleWatts },
      quantity: solar.totalModules,
      unit: 'ud',
      unitPriceEur: project.solar.moduleWatts * 0.35,
    });
    pushLine({
      id: 'solar-inverter',
      category: 'solar',
      conceptKey: 'budget.concept.solarInverter',
      params: { kw: project.solar.inverterAcKw },
      quantity: 1,
      unit: 'ud',
      unitPriceEur: 200 + project.solar.inverterAcKw * 180,
    });
    const dcMeters = project.solar.dcCableLengthM * 2 * Math.max(1, totalStrings);
    cableMeters += dcMeters;
    pushLine({
      id: 'solar-dc-cable',
      category: 'solar',
      conceptKey: 'budget.concept.solarDcCable',
      params: { section: project.solar.dcCableSection },
      quantity: dcMeters,
      unit: 'm',
      unitPriceEur: CABLE_PRICE_PER_METER[project.solar.dcCableSection] ?? 1,
    });
    const acMeters = project.solar.acCableLengthM * 3;
    cableMeters += acMeters;
    pushLine({
      id: 'solar-ac-cable',
      category: 'solar',
      conceptKey: 'budget.concept.solarAcCable',
      params: { section: project.solar.acCableSection },
      quantity: acMeters,
      unit: 'm',
      unitPriceEur: CABLE_PRICE_PER_METER[project.solar.acCableSection] ?? 1,
    });
    if (project.solar.dcFuseRatingA > 0) {
      pushLine({
        id: 'solar-dc-fuse',
        category: 'solar',
        conceptKey: 'budget.concept.solarDcFuse',
        params: { fuse: project.solar.dcFuseRatingA },
        quantity: Math.max(1, totalStrings),
        unit: 'ud',
        unitPriceEur: 6 + project.solar.dcFuseRatingA * 0.4,
      });
    }
    if (project.solar.dcIsolatorCurrentA > 0) {
      pushLine({
        id: 'solar-dc-isolator',
        category: 'solar',
        conceptKey: 'budget.concept.solarDcIsolator',
        params: { current: project.solar.dcIsolatorCurrentA },
        quantity: 1,
        unit: 'ud',
        unitPriceEur: 18 + project.solar.dcIsolatorCurrentA * 0.4,
      });
    }
    if (project.solar.dcSpdImaxKa > 0) {
      pushLine({
        id: 'solar-dc-spd',
        category: 'solar',
        conceptKey: 'budget.concept.solarDcSpd',
        params: { imax: project.solar.dcSpdImaxKa },
        quantity: 1,
        unit: 'ud',
        unitPriceEur: 55 + project.solar.dcSpdImaxKa * 1.2,
      });
    }
    if (project.solar.acBreakerRatingA > 0) {
      pushLine({
        id: 'solar-ac-breaker',
        category: 'solar',
        conceptKey: 'budget.concept.solarAcBreaker',
        params: { rating: project.solar.acBreakerRatingA },
        quantity: 1,
        unit: 'ud',
        unitPriceEur: 8 + project.solar.acBreakerRatingA * 0.5,
      });
    }
    if (project.solar.batteryEnabled) {
      pushLine({
        id: 'solar-battery',
        category: 'solar',
        conceptKey: 'budget.concept.solarBattery',
        params: { capacity: project.solar.batteryCapacityKwh },
        quantity: 1,
        unit: 'ud',
        unitPriceEur: project.solar.batteryCapacityKwh * 450,
      });
    }
  }

  pushLine({
    id: 'labor',
    category: 'labor',
    conceptKey: 'budget.concept.labor',
    params: { hours: project.laborHours },
    quantity: project.laborHours,
    unit: 'h',
    unitPriceEur: project.laborRateEurPerHour,
  });

  const materialsSubtotalEur = round2(
    lines
      .filter((line) => line.category !== 'labor')
      .reduce((sum, line) => sum + line.totalEur, 0),
  );
  const laborSubtotalEur = round2(
    lines
      .filter((line) => line.category === 'labor')
      .reduce((sum, line) => sum + line.totalEur, 0),
  );
  const subtotalEur = round2(materialsSubtotalEur + laborSubtotalEur);
  const marginEur = round2((subtotalEur * project.marginPercent) / 100);
  const baseEur = round2(subtotalEur + marginEur);
  const vatEur = round2((baseEur * project.vatPercent) / 100);
  const totalEur = round2(baseEur + vatEur);

  return {
    lines,
    materialsSubtotalEur,
    laborSubtotalEur,
    subtotalEur,
    marginPercent: project.marginPercent,
    marginEur,
    baseEur,
    vatPercent: project.vatPercent,
    vatEur,
    totalEur,
    deviceCount,
    cableMeters: round2(cableMeters),
  };
}
