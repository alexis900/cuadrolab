import { AMPACITY_B1_PVC, COPPER_GAMMA, nominalVoltage } from './rebt';
import type {
  ParamValue,
  Section,
  SelfConsumptionMode,
  SolarConfig,
  SolarOrientationId,
  SolarZoneId,
} from './types';

/**
 * PV self-consumption sizing and estimates.
 *
 * Scope: guidance for grid-connected low-voltage PV self-consumption in Spain.
 * References: REBT ITC-BT-40 (generating installations), RD 244/2019
 * (self-consumption) and UNE-EN 62548 / inverter datasheets for string design.
 * Production and savings are estimates from a simplified average-day profile.
 */

export const SOLAR_ZONE_YIELD: Record<SolarZoneId, number> = {
  madrid: 1600,
  seville: 1720,
  valencia: 1550,
  granada: 1650,
  bilbao: 1250,
  corunna: 1200,
};

export const SOLAR_ORIENTATION_FACTOR: Record<SolarOrientationId, number> = {
  south: 1,
  southeast: 0.97,
  southwest: 0.97,
  east: 0.88,
  west: 0.88,
  northeast: 0.72,
  northwest: 0.72,
  north: 0.55,
};

export const SOLAR_ZONES: readonly SolarZoneId[] = [
  'madrid',
  'seville',
  'valencia',
  'granada',
  'bilbao',
  'corunna',
];

export const SOLAR_ORIENTATIONS: readonly SolarOrientationId[] = [
  'south',
  'southeast',
  'southwest',
  'east',
  'west',
  'northeast',
  'northwest',
  'north',
];

export const SOLAR_MODES: readonly SelfConsumptionMode[] = ['surplus', 'no-surplus'];

export const SOLAR_CABLE_SECTIONS: readonly Section[] = [1.5, 2.5, 4, 6, 10, 16, 25];
/**
 * Orientative ampacity for single-core PV cable (two loaded conductors, free
 * air / ventilated duct). Used only as a guidance check.
 */
export const PV_DC_AMPACITY: Record<Section, number> = {
  1.5: 24,
  2.5: 32,
  4: 42,
  6: 54,
  10: 74,
  16: 98,
  25: 130,
};
export const SOLAR_DC_DROP_LIMIT_PERCENT = 1.5;
export const SOLAR_AC_DROP_LIMIT_PERCENT = 1.5;
export const SOLAR_FUSE_MIN_FACTOR = 1.25;
export const SOLAR_FUSE_MAX_FACTOR = 2.4;
/** Three or more parallel strings require a per-string overcurrent device. */
export const SOLAR_FUSE_MIN_STRINGS = 3;

export function createDefaultSolarConfig(enabled = false): SolarConfig {
  return {
    enabled,
    modulesPerString: 6,
    strings: 1,
    moduleWatts: 450,
    moduleVoc: 49.5,
    moduleVmp: 41.8,
    moduleIsc: 11.4,
    moduleImp: 10.7,
    tempCoeffVocPercent: -0.27,
    minCellTempC: -5,
    inverterAcKw: 3,
    maxDcVoltage: 1000,
    mppMin: 120,
    mppMax: 850,
    maxInputCurrent: 13.5,
    zone: 'madrid',
    orientation: 'south',
    tiltDegrees: 30,
    systemLossPercent: 14,
    mode: 'surplus',
    dailyConsumptionKwh: 10,
    electricityPrice: 0.15,
    surplusPrice: 0.06,
    investmentEur: 5000,
    dcProtections: true,
    acProtections: true,
    dcCableSection: 6,
    dcCableLengthM: 20,
    dcFuseRatingA: 15,
    acCableSection: 4,
    acCableLengthM: 15,
  };
}

export type SolarCheckStatus = 'pass' | 'warn' | 'fail';

export interface SolarCheck {
  id: string;
  status: SolarCheckStatus;
  standard: string;
  variant?: string;
  params: Record<string, ParamValue>;
}

export interface SolarHourlyPoint {
  hour: number;
  productionKwh: number;
  consumptionKwh: number;
  selfKwh: number;
  surplusKwh: number;
  deficitKwh: number;
}

export interface SolarAnalysis {
  totalModules: number;
  installedKwp: number;
  dcAcRatio: number;
  stringVocStc: number;
  stringVocCold: number;
  stringVmp: number;
  zoneYield: number;
  orientationFactor: number;
  tiltFactor: number;
  performanceFactor: number;
  annualProductionKwh: number;
  dailyProductionKwh: number;
  annualConsumptionKwh: number;
  selfConsumedKwh: number;
  surplusKwh: number;
  compensatedSurplusKwh: number;
  curtailedKwh: number;
  gridImportKwh: number;
  selfSufficiencyPercent: number;
  selfConsumptionPercent: number;
  annualSavingsEur: number;
  paybackYears: number | null;
  dcDesignCurrent: number;
  dcAmpacity: number;
  dcVoltageDropPercent: number;
  dcVoltageDropLimitPercent: number;
  dcCableOk: boolean;
  dcFuseMinA: number;
  dcFuseMaxA: number;
  acCurrent: number;
  acDesignCurrent: number;
  acAmpacity: number;
  acVoltageDropPercent: number;
  acVoltageDropLimitPercent: number;
  acCableOk: boolean;
  hourly: SolarHourlyPoint[];
  checks: SolarCheck[];
  counts: { pass: number; warn: number; fail: number; total: number };
  status: SolarCheckStatus;
}

/** Normalised average-day load profile (higher in the evening). */
const RAW_LOAD_WEIGHTS = [
  0.55, 0.5, 0.45, 0.45, 0.5, 0.65, 0.9, 1.2, 1.1, 0.95, 0.9, 0.95, 1.1, 1.05, 0.95, 0.9,
  1.0, 1.25, 1.55, 1.8, 1.75, 1.45, 1.1, 0.8,
];

function normalise(weights: number[]): number[] {
  const total = weights.reduce((sum, value) => sum + value, 0);
  return total > 0 ? weights.map((value) => value / total) : weights.map(() => 0);
}

const LOAD_WEIGHTS = normalise(RAW_LOAD_WEIGHTS);

/** Normalised average-day solar profile (sunrise ≈ 6:30, sunset ≈ 19:30). */
const SOLAR_WEIGHTS = normalise(
  Array.from({ length: 24 }, (_, hour) => {
    const position = (hour + 0.5 - 6.5) / 13;
    return position > 0 && position < 1 ? Math.sin(Math.PI * position) ** 2 : 0;
  }),
);

function tiltFactorFor(tiltDegrees: number): number {
  return Math.min(1, Math.max(0.6, 1 - 0.00015 * (tiltDegrees - 30) ** 2));
}

function round(value: number, decimals = 2): number {
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
}

/** Evaluates string design, protections and the estimated energy balance. */
export function analyzeSolar(config: SolarConfig): SolarAnalysis {
  const totalModules = config.modulesPerString * config.strings;
  const installedKwp = (totalModules * config.moduleWatts) / 1000;
  const dcAcRatio = config.inverterAcKw > 0 ? installedKwp / config.inverterAcKw : 0;

  const stringVocStc = config.modulesPerString * config.moduleVoc;
  const coldFactor = 1 + (config.tempCoeffVocPercent / 100) * (config.minCellTempC - 25);
  const stringVocCold = stringVocStc * coldFactor;
  const stringVmp = config.modulesPerString * config.moduleVmp;

  // DC string cable: design current 1.25 × Isc, operating drop with Imp at Vmp.
  const dcDesignCurrent = SOLAR_FUSE_MIN_FACTOR * config.moduleIsc;
  const dcAmpacity = PV_DC_AMPACITY[config.dcCableSection] ?? 0;
  const dcDropVolts =
    stringVmp > 0
      ? (2 * config.dcCableLengthM * config.moduleImp) /
        (COPPER_GAMMA * config.dcCableSection)
      : 0;
  const dcVoltageDropPercent = stringVmp > 0 ? (dcDropVolts / stringVmp) * 100 : 0;
  const dcCableOk =
    dcAmpacity + 0.01 >= dcDesignCurrent &&
    dcVoltageDropPercent <= SOLAR_DC_DROP_LIMIT_PERCENT + 0.01;
  const dcFuseMinA = SOLAR_FUSE_MIN_FACTOR * config.moduleIsc;
  const dcFuseMaxA = SOLAR_FUSE_MAX_FACTOR * config.moduleIsc;

  // AC inverter cable: single-phase 230 V output, 1.25 service factor.
  const acVoltage = nominalVoltage('mono');
  const acCurrent = (config.inverterAcKw * 1000) / acVoltage;
  const acDesignCurrent = SOLAR_FUSE_MIN_FACTOR * acCurrent;
  const acAmpacity = AMPACITY_B1_PVC.two[config.acCableSection] ?? 0;
  const acDropVolts =
    (2 * config.acCableLengthM * acCurrent) / (COPPER_GAMMA * config.acCableSection);
  const acVoltageDropPercent = (acDropVolts / acVoltage) * 100;
  const acCableOk =
    acAmpacity + 0.01 >= acDesignCurrent &&
    acVoltageDropPercent <= SOLAR_AC_DROP_LIMIT_PERCENT + 0.01;

  const zoneYield = SOLAR_ZONE_YIELD[config.zone];
  const orientationFactor = SOLAR_ORIENTATION_FACTOR[config.orientation];
  const tiltFactor = tiltFactorFor(config.tiltDegrees);
  const performanceFactor = Math.max(0, 1 - config.systemLossPercent / 100);

  const annualProductionKwh =
    installedKwp * zoneYield * orientationFactor * tiltFactor * performanceFactor;
  const dailyProductionKwh = annualProductionKwh / 365;
  const annualConsumptionKwh = config.dailyConsumptionKwh * 365;

  let selfDaily = 0;
  let surplusDaily = 0;
  let deficitDaily = 0;
  const hourly: SolarHourlyPoint[] = SOLAR_WEIGHTS.map((solarWeight, hour) => {
    const productionKwh = dailyProductionKwh * solarWeight;
    const consumptionKwh = config.dailyConsumptionKwh * (LOAD_WEIGHTS[hour] ?? 0);
    const selfKwh = Math.min(productionKwh, consumptionKwh);
    const surplusKwh = Math.max(0, productionKwh - consumptionKwh);
    const deficitKwh = Math.max(0, consumptionKwh - productionKwh);
    selfDaily += selfKwh;
    surplusDaily += surplusKwh;
    deficitDaily += deficitKwh;
    return {
      hour,
      productionKwh,
      consumptionKwh,
      selfKwh,
      surplusKwh,
      deficitKwh,
    };
  });

  const selfConsumedKwh = selfDaily * 365;
  const surplusKwh = surplusDaily * 365;
  const gridImportKwh = deficitDaily * 365;
  const compensatedSurplusKwh = config.mode === 'surplus' ? surplusKwh : 0;
  const curtailedKwh = config.mode === 'no-surplus' ? surplusKwh : 0;

  const selfSufficiencyPercent =
    annualConsumptionKwh > 0 ? (selfConsumedKwh / annualConsumptionKwh) * 100 : 0;
  const selfConsumptionPercent =
    annualProductionKwh > 0 ? (selfConsumedKwh / annualProductionKwh) * 100 : 0;

  const annualSavingsEur =
    selfConsumedKwh * config.electricityPrice + compensatedSurplusKwh * config.surplusPrice;
  const paybackYears =
    config.investmentEur > 0 && annualSavingsEur > 0
      ? config.investmentEur / annualSavingsEur
      : null;

  const checks: SolarCheck[] = [];
  const add = (
    id: string,
    status: SolarCheckStatus,
    standard: string,
    params: Record<string, ParamValue> = {},
    variant?: string,
  ) =>
    checks.push({
      id,
      status,
      standard,
      ...(variant ? { variant } : {}),
      params,
    });

  // 1. Open-circuit voltage at the minimum cell temperature.
  add(
    'solar.vocCold',
    stringVocCold <= config.maxDcVoltage + 0.01 ? 'pass' : 'fail',
    'UNE-EN 62548 / ITC-BT-40',
    {
      value: round(stringVocCold, 1),
      max: config.maxDcVoltage,
      modules: config.modulesPerString,
      temp: config.minCellTempC,
    },
  );

  // 2. MPP voltage window at STC.
  add(
    'solar.mppVoltage',
    stringVmp >= config.mppMin - 0.01 && stringVmp <= config.mppMax + 0.01 ? 'pass' : 'fail',
    'UNE-EN 62548',
    { value: round(stringVmp, 1), min: config.mppMin, max: config.mppMax },
  );

  // 3. String current against the inverter input.
  add(
    'solar.inputCurrent',
    config.moduleImp <= config.maxInputCurrent + 0.01 ? 'pass' : 'fail',
    'UNE-EN 62548',
    {
      value: round(config.moduleImp, 2),
      max: config.maxInputCurrent,
      isc: round(config.moduleIsc, 2),
    },
  );

  // 4. DC string cable: ampacity and voltage drop.
  add(
    'solar.dcCable',
    dcCableOk ? 'pass' : 'fail',
    'ITC-BT-40 / UNE-EN 62548',
    {
      section: config.dcCableSection,
      length: config.dcCableLengthM,
      design: round(dcDesignCurrent, 1),
      ampacity: round(dcAmpacity, 0),
      drop: round(dcVoltageDropPercent, 2),
      maxDrop: SOLAR_DC_DROP_LIMIT_PERCENT,
    },
  );

  // 5. Per-string DC fuse (or equivalent overcurrent protection).
  if (config.dcFuseRatingA <= 0) {
    if (config.strings >= SOLAR_FUSE_MIN_STRINGS) {
      add(
        'solar.dcFuse',
        'fail',
        'UNE-EN 62548 / ITC-BT-22',
        {
          fuse: 0,
          min: round(dcFuseMinA, 1),
          max: round(dcFuseMaxA, 1),
          strings: config.strings,
          isc: round(config.moduleIsc, 2),
        },
        'Missing',
      );
    } else {
      add(
        'solar.dcFuse',
        'pass',
        'UNE-EN 62548 / ITC-BT-22',
        {
          fuse: 0,
          min: round(dcFuseMinA, 1),
          max: round(dcFuseMaxA, 1),
          strings: config.strings,
          isc: round(config.moduleIsc, 2),
        },
        'NotRequired',
      );
    }
  } else if (config.dcFuseRatingA + 0.01 < dcFuseMinA) {
    add('solar.dcFuse', 'fail', 'UNE-EN 62548 / ITC-BT-22', {
      fuse: config.dcFuseRatingA,
      min: round(dcFuseMinA, 1),
      max: round(dcFuseMaxA, 1),
      strings: config.strings,
      isc: round(config.moduleIsc, 2),
    });
  } else if (config.dcFuseRatingA - 0.01 > dcFuseMaxA) {
    add('solar.dcFuse', 'warn', 'UNE-EN 62548 / ITC-BT-22', {
      fuse: config.dcFuseRatingA,
      min: round(dcFuseMinA, 1),
      max: round(dcFuseMaxA, 1),
      strings: config.strings,
      isc: round(config.moduleIsc, 2),
    });
  } else {
    add('solar.dcFuse', 'pass', 'UNE-EN 62548 / ITC-BT-22', {
      fuse: config.dcFuseRatingA,
      min: round(dcFuseMinA, 1),
      max: round(dcFuseMaxA, 1),
      strings: config.strings,
      isc: round(config.moduleIsc, 2),
    });
  }

  // 6. AC inverter cable: ampacity and voltage drop.
  add(
    'solar.acCable',
    acCableOk ? 'pass' : 'fail',
    'ITC-BT-40 / ITC-BT-19',
    {
      section: config.acCableSection,
      length: config.acCableLengthM,
      current: round(acCurrent, 1),
      design: round(acDesignCurrent, 1),
      ampacity: round(acAmpacity, 0),
      drop: round(acVoltageDropPercent, 2),
      maxDrop: SOLAR_AC_DROP_LIMIT_PERCENT,
    },
  );

  // 7. DC/AC sizing ratio (recommended band, not a hard REBT limit).
  add(
    'solar.dcAcRatio',
    dcAcRatio >= 0.8 - 0.001 && dcAcRatio <= 1.35 + 0.001 ? 'pass' : 'warn',
    'Buenas prácticas FV',
    {
      ratio: round(dcAcRatio, 2),
      kwp: round(installedKwp, 2),
      inverter: config.inverterAcKw,
      min: 0.8,
      max: 1.35,
    },
  );

  // 8-9. DC and AC protections / anti-islanding.
  add(
    'solar.dcProtections',
    config.dcProtections ? 'pass' : 'fail',
    'ITC-BT-40 §3 / UNE-EN 62548',
  );
  add(
    'solar.acProtections',
    config.acProtections ? 'pass' : 'fail',
    'ITC-BT-40 / RD 244/2019',
  );

  // 10. Self-consumption mode and surplus handling.
  if (config.mode === 'surplus') {
    add('solar.gridMode', 'pass', 'RD 244/2019', {
      mode: '@solar.mode.surplus',
      surplus: round(surplusKwh, 0),
    });
  } else if (surplusKwh > 0.5) {
    add('solar.gridMode', 'warn', 'RD 244/2019', {
      surplus: round(surplusKwh, 0),
    });
  } else {
    add('solar.gridMode', 'pass', 'RD 244/2019', {
      mode: '@solar.mode.noSurplus',
      surplus: 0,
    });
  }

  const counts = checks.reduce(
    (accumulator, check) => {
      accumulator[check.status] += 1;
      accumulator.total += 1;
      return accumulator;
    },
    { pass: 0, warn: 0, fail: 0, total: 0 },
  );
  const status: SolarCheckStatus =
    counts.fail > 0 ? 'fail' : counts.warn > 0 ? 'warn' : 'pass';

  return {
    totalModules,
    installedKwp,
    dcAcRatio,
    stringVocStc,
    stringVocCold,
    stringVmp,
    zoneYield,
    orientationFactor,
    tiltFactor,
    performanceFactor,
    annualProductionKwh,
    dailyProductionKwh,
    annualConsumptionKwh,
    selfConsumedKwh,
    surplusKwh,
    compensatedSurplusKwh,
    curtailedKwh,
    gridImportKwh,
    selfSufficiencyPercent,
    selfConsumptionPercent,
    annualSavingsEur,
    paybackYears,
    dcDesignCurrent,
    dcAmpacity,
    dcVoltageDropPercent,
    dcVoltageDropLimitPercent: SOLAR_DC_DROP_LIMIT_PERCENT,
    dcCableOk,
    dcFuseMinA,
    dcFuseMaxA,
    acCurrent,
    acDesignCurrent,
    acAmpacity,
    acVoltageDropPercent,
    acVoltageDropLimitPercent: SOLAR_AC_DROP_LIMIT_PERCENT,
    acCableOk,
    hourly,
    checks,
    counts,
    status,
  };
}
