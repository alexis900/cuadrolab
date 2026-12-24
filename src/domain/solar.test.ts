import { describe, expect, it } from 'vitest';
import {
  SOLAR_ORIENTATIONS,
  SOLAR_ZONES,
  analyzeSolar,
  createDefaultSolarConfig,
  optimalTiltForZone,
} from './solar';
import { encodeProjectLink, parseProjectLink } from './deepLink';
import { createProjectFromTemplate } from './templates';
import { parseProjectFile, serializeProject } from './serialization';
import { hasTranslation, translate, type Locale } from '../i18n';
import type { SolarConfig } from './types';

const enabledConfig = (overrides: Partial<SolarConfig> = {}): SolarConfig => ({
  ...createDefaultSolarConfig(true),
  ...overrides,
});

function check(id: string, config: SolarConfig = enabledConfig()) {
  return analyzeSolar(config).checks.find((item) => item.id === id);
}

describe('solar PV self-consumption engine', () => {
  it('starts disabled with a sensible 2.7 kWp self-consumption example', () => {
    const config = createDefaultSolarConfig();
    expect(config.enabled).toBe(false);
    const analysis = analyzeSolar(config);
    expect(analysis.totalModules).toBe(6);
    expect(analysis.installedKwp).toBeCloseTo(2.7, 6);
    expect(analysis.dcAcRatio).toBeCloseTo(0.9, 6);
    expect(analysis.stringVocStc).toBeCloseTo(297, 6);
    expect(analysis.stringVocCold).toBeCloseTo(321.057, 3);
    expect(analysis.stringVmp).toBeCloseTo(250.8, 6);
    expect(analysis.zoneYield).toBe(1600);
    expect(analysis.orientationFactor).toBe(1);
    expect(analysis.tiltFactor).toBe(1);
    expect(analysis.performanceFactor).toBeCloseTo(0.86, 6);
    expect(analysis.annualProductionKwh).toBeCloseTo(3715.2, 3);
    expect(analysis.dailyProductionKwh).toBeCloseTo(10.1786, 3);
    expect(analysis.annualConsumptionKwh).toBe(3650);
    expect(analysis.dcDesignCurrent).toBeCloseTo(14.25, 5);
    expect(analysis.dcAmpacity).toBe(54);
    expect(analysis.dcVoltageDropPercent).toBeCloseTo(0.5079, 3);
    expect(analysis.dcCableOk).toBe(true);
    expect(analysis.dcFuseMinA).toBeCloseTo(14.25, 5);
    expect(analysis.dcFuseMaxA).toBeCloseTo(27.36, 5);
    expect(analysis.acCurrent).toBeCloseTo(13.0435, 3);
    expect(analysis.acDesignCurrent).toBeCloseTo(16.3043, 3);
    expect(analysis.acAmpacity).toBe(27);
    expect(analysis.acVoltageDropPercent).toBeCloseTo(0.7596, 3);
    expect(analysis.acCableOk).toBe(true);
    expect(analysis.counts).toEqual({ pass: 10, warn: 0, fail: 0, total: 10 });
    expect(analysis.status).toBe('pass');
    expect(analysis.checks.map((item) => item.id)).toEqual([
      'solar.vocCold',
      'solar.mppVoltage',
      'solar.inputCurrent',
      'solar.dcCable',
      'solar.dcFuse',
      'solar.acCable',
      'solar.dcAcRatio',
      'solar.dcProtections',
      'solar.acProtections',
      'solar.gridMode',
    ]);
  });

  it('checks DC and AC cable ampacity and voltage drop', () => {
    const dcFail = analyzeSolar(enabledConfig({ dcCableSection: 1.5, dcCableLengthM: 100 }));
    expect(dcFail.dcVoltageDropPercent).toBeGreaterThan(1.5);
    expect(dcFail.checks.find((item) => item.id === 'solar.dcCable')?.status).toBe('fail');
    expect(dcFail.status).toBe('fail');

    const dcAmpacity = analyzeSolar(
      enabledConfig({
        moduleIsc: 25,
        moduleImp: 22,
        dcCableSection: 1.5,
        dcCableLengthM: 1,
      }),
    );
    expect(dcAmpacity.dcDesignCurrent).toBeCloseTo(31.25, 4);
    expect(dcAmpacity.dcVoltageDropPercent).toBeLessThan(1.5);
    expect(dcAmpacity.checks.find((item) => item.id === 'solar.dcCable')?.status).toBe('fail');

    const acFail = analyzeSolar(enabledConfig({ acCableSection: 1.5, acCableLengthM: 50 }));
    expect(acFail.acVoltageDropPercent).toBeGreaterThan(1.5);
    expect(acFail.checks.find((item) => item.id === 'solar.acCable')?.status).toBe('fail');
    expect(acFail.acCableOk).toBe(false);
    expect(acFail.status).toBe('fail');
  });

  it('sizes the per-string DC fuse and requires it from three parallel strings', () => {
    const under = analyzeSolar(enabledConfig({ dcFuseRatingA: 5 }));
    const underCheck = under.checks.find((item) => item.id === 'solar.dcFuse');
    expect(underCheck?.status).toBe('fail');
    expect(underCheck?.variant).toBeUndefined();
    expect(under.status).toBe('fail');

    const missing = analyzeSolar(enabledConfig({ strings: 3, dcFuseRatingA: 0 }));
    const missingCheck = missing.checks.find((item) => item.id === 'solar.dcFuse');
    expect(missingCheck?.status).toBe('fail');
    expect(missingCheck?.variant).toBe('Missing');
    expect(missing.status).toBe('fail');

    const optional = analyzeSolar(enabledConfig({ strings: 2, dcFuseRatingA: 0 }));
    const optionalCheck = optional.checks.find((item) => item.id === 'solar.dcFuse');
    expect(optionalCheck?.status).toBe('pass');
    expect(optionalCheck?.variant).toBe('NotRequired');

    const oversized = analyzeSolar(enabledConfig({ dcFuseRatingA: 100 }));
    const oversizedCheck = oversized.checks.find((item) => item.id === 'solar.dcFuse');
    expect(oversizedCheck?.status).toBe('warn');
    expect(oversized.status).toBe('warn');
  });

  it('keeps hourly and annual energy balances coherent', () => {
    const analysis = analyzeSolar(enabledConfig());
    expect(analysis.hourly).toHaveLength(24);
    expect(analysis.hourly.every((point) => point.productionKwh >= 0)).toBe(true);
    expect(analysis.hourly.filter((point) => point.productionKwh === 0).length).toBeGreaterThanOrEqual(8);

    const productionSum =
      analysis.hourly.reduce((sum, point) => sum + point.productionKwh, 0) * 365;
    const consumptionSum =
      analysis.hourly.reduce((sum, point) => sum + point.consumptionKwh, 0) * 365;
    const selfSum = analysis.hourly.reduce((sum, point) => sum + point.selfKwh, 0) * 365;
    const surplusSum = analysis.hourly.reduce((sum, point) => sum + point.surplusKwh, 0) * 365;
    const deficitSum = analysis.hourly.reduce((sum, point) => sum + point.deficitKwh, 0) * 365;

    expect(productionSum).toBeCloseTo(analysis.annualProductionKwh, 4);
    expect(consumptionSum).toBeCloseTo(3650, 4);
    expect(selfSum).toBeCloseTo(analysis.selfConsumedKwh, 4);
    expect(surplusSum).toBeCloseTo(analysis.surplusKwh, 4);
    expect(deficitSum).toBeCloseTo(analysis.gridImportKwh, 4);
    expect(selfSum + surplusSum).toBeCloseTo(productionSum, 3);
    expect(selfSum + deficitSum).toBeCloseTo(consumptionSum, 3);
    expect(analysis.selfConsumedKwh).toBeGreaterThan(0);
    expect(analysis.surplusKwh).toBeGreaterThan(0);
    expect(analysis.gridImportKwh).toBeGreaterThan(0);
    expect(analysis.selfSufficiencyPercent).toBeGreaterThan(0);
    expect(analysis.selfSufficiencyPercent).toBeLessThan(100);
    expect(analysis.selfConsumptionPercent).toBeGreaterThan(0);
    expect(analysis.selfConsumptionPercent).toBeLessThan(100);
    expect(analysis.compensatedSurplusKwh).toBeCloseTo(analysis.surplusKwh, 5);
    expect(analysis.curtailedKwh).toBe(0);

    const expectedSavings =
      analysis.selfConsumedKwh * 0.15 + analysis.surplusKwh * 0.06;
    expect(analysis.annualSavingsEur).toBeCloseTo(expectedSavings, 5);
    expect(analysis.paybackYears).toBeCloseTo(5000 / expectedSavings, 5);
  });

  it('fails the string voltage check when cold Voc exceeds the inverter limit', () => {
    const analysis = analyzeSolar(enabledConfig({ modulesPerString: 22 }));
    const voc = check('solar.vocCold', enabledConfig({ modulesPerString: 22 }));
    expect(voc?.status).toBe('fail');
    expect(voc?.params.value).toBeGreaterThan(1000);
    expect(analysis.status).toBe('fail');
    expect(voc?.params.max).toBe(1000);
  });

  it('fails when the string MPP voltage is outside the inverter window', () => {
    const low = check('solar.mppVoltage', enabledConfig({ modulesPerString: 2 }));
    expect(low?.status).toBe('fail');
    const high = check('solar.mppVoltage', enabledConfig({ mppMax: 200 }));
    expect(high?.status).toBe('fail');
    expect(high?.params).toMatchObject({ value: 250.8, min: 120, max: 200 });
  });

  it('fails when module current exceeds the inverter input rating', () => {
    const result = check('solar.inputCurrent', enabledConfig({ maxInputCurrent: 9 }));
    expect(result?.status).toBe('fail');
    expect(result?.params).toMatchObject({ value: 10.7, max: 9 });
  });

  it('warns when the DC/AC ratio is outside the recommended band', () => {
    const oversized = analyzeSolar(enabledConfig({ inverterAcKw: 1.5 }));
    expect(oversized.dcAcRatio).toBeCloseTo(1.8, 6);
    expect(oversized.checks.find((item) => item.id === 'solar.dcAcRatio')?.status).toBe('warn');
    expect(oversized.status).toBe('warn');
    expect(oversized.counts.warn).toBe(1);

    const undersized = check('solar.dcAcRatio', enabledConfig({ inverterAcKw: 6 }));
    expect(undersized?.status).toBe('warn');
  });

  it('checks numeric DC and AC protections against the design currents', () => {
    const noIsolator = analyzeSolar(enabledConfig({ dcIsolatorCurrentA: 0 }));
    expect(noIsolator.checks.find((item) => item.id === 'solar.dcProtections')?.status).toBe(
      'fail',
    );
    expect(noIsolator.status).toBe('fail');

    const weakIsolator = analyzeSolar(enabledConfig({ dcIsolatorCurrentA: 10 }));
    expect(
      weakIsolator.checks.find((item) => item.id === 'solar.dcProtections')?.status,
    ).toBe('fail');

    const weakSpd = analyzeSolar(enabledConfig({ dcSpdImaxKa: 10 }));
    expect(weakSpd.checks.find((item) => item.id === 'solar.dcProtections')?.status).toBe(
      'fail',
    );

    const noAc = analyzeSolar(enabledConfig({ acBreakerRatingA: 0 }));
    expect(noAc.checks.find((item) => item.id === 'solar.acProtections')?.status).toBe(
      'fail',
    );
    expect(noAc.status).toBe('fail');

    const weakAc = analyzeSolar(enabledConfig({ acBreakerRatingA: 12 }));
    expect(weakAc.checks.find((item) => item.id === 'solar.acProtections')?.status).toBe(
      'fail',
    );
  });

  it('simulates battery storage and compares savings and payback', () => {
    const without = analyzeSolar(enabledConfig({ dailyConsumptionKwh: 10 }));
    const withBattery = analyzeSolar(
      enabledConfig({
        dailyConsumptionKwh: 10,
        batteryEnabled: true,
        batteryCapacityKwh: 10,
        batteryEfficiencyPercent: 90,
        batteryCycles: 6000,
        batteryInvestmentEur: 4000,
      }),
    );
    expect(withBattery.selfConsumedKwh).toBeGreaterThan(without.selfConsumedKwh);
    expect(withBattery.surplusKwh).toBeLessThan(without.surplusKwh);
    expect(withBattery.gridImportKwh).toBeLessThan(without.gridImportKwh);
    expect(withBattery.batteryDischargedKwh).toBeGreaterThan(0);
    expect(withBattery.batteryCyclesPerYear).toBeGreaterThan(0);
    expect(withBattery.batteryLifetimeYears).toBeGreaterThan(0);
    expect(withBattery.batterySavingsEur).toBeGreaterThan(0);
    expect(withBattery.batteryPaybackYears).toBeGreaterThan(0);
    expect(withBattery.savingsWithoutBatteryEur).toBeCloseTo(
      without.savingsWithoutBatteryEur,
      6,
    );
    expect(withBattery.annualSavingsEur).toBeGreaterThan(
      withBattery.savingsWithoutBatteryEur,
    );
    expect(withBattery.checks.find((item) => item.id === 'solar.battery')?.status).toBe(
      'pass',
    );
    expect(withBattery.checks).toHaveLength(11);
    expect(withBattery.hourly.some((point) => (point.batteryKwh ?? 0) > 0)).toBe(true);

    const bad = analyzeSolar(enabledConfig({ batteryEnabled: true, batteryCapacityKwh: 0 }));
    expect(bad.checks.find((item) => item.id === 'solar.battery')?.status).toBe('fail');
  });

  it('supports independent string groups, shading and optimal tilt per zone', () => {
    const base = analyzeSolar(enabledConfig());
    const shaded = analyzeSolar(enabledConfig({ shadingPercent: 20 }));
    expect(shaded.annualProductionKwh).toBeCloseTo(base.annualProductionKwh * 0.8, 6);
    expect(shaded.orientationFactor).toBe(1);
    expect(shaded.shadingFactor).toBeCloseTo(0.8, 6);

    const twoGroups = analyzeSolar(
      enabledConfig({
        extraGroups: [
          {
            modulesPerString: 6,
            strings: 1,
            orientation: 'east',
            tiltDegrees: 15,
            shadingPercent: 10,
          },
        ],
      }),
    );
    expect(twoGroups.totalModules).toBe(12);
    expect(twoGroups.installedKwp).toBeCloseTo(5.4, 6);
    expect(twoGroups.groups).toHaveLength(2);
    expect(twoGroups.groups[1]?.orientation).toBe('east');
    expect(twoGroups.annualProductionKwh).toBeGreaterThan(base.annualProductionKwh);
    expect(twoGroups.annualProductionKwh).toBeLessThan(base.annualProductionKwh * 2);
    expect(twoGroups.dcAcRatio).toBeCloseTo(1.8, 6);
    expect(twoGroups.checks.find((item) => item.id === 'solar.dcAcRatio')?.status).toBe(
      'warn',
    );
    // Two parallel strings in the extra group do not require a per-string fuse.
    expect(twoGroups.checks.find((item) => item.id === 'solar.dcFuse')?.status).toBe(
      'pass',
    );

    const parallel = analyzeSolar(
      enabledConfig({
        extraGroups: [
          {
            modulesPerString: 6,
            strings: 3,
            orientation: 'west',
            tiltDegrees: 30,
            shadingPercent: 0,
          },
        ],
      }),
    );
    expect(
      parallel.checks.find((item) => item.id === 'solar.dcFuse')?.params.strings,
    ).toBe(3);
    expect(parallel.checks.find((item) => item.id === 'solar.dcFuse')?.status).toBe('pass');

    // A string group with too many modules fails the cold Voc check even if the primary passes.
    const longExtra = analyzeSolar(
      enabledConfig({
        extraGroups: [
          {
            modulesPerString: 22,
            strings: 1,
            orientation: 'south',
            tiltDegrees: 30,
            shadingPercent: 0,
          },
        ],
      }),
    );
    expect(longExtra.checks.find((item) => item.id === 'solar.vocCold')?.status).toBe('fail');
    expect(longExtra.status).toBe('fail');

    expect(optimalTiltForZone('madrid')).toBe(30);
    expect(optimalTiltForZone('seville')).toBe(27);
    expect(optimalTiltForZone('bilbao')).toBe(33);
    expect(optimalTiltForZone('corunna')).toBe(33);
  });

  it('handles surplus and no-surplus self-consumption modes', () => {
    const surplus = analyzeSolar(enabledConfig({ mode: 'surplus' }));
    expect(surplus.checks.find((item) => item.id === 'solar.gridMode')?.status).toBe('pass');
    expect(surplus.curtailedKwh).toBe(0);

    const noSurplus = analyzeSolar(enabledConfig({ mode: 'no-surplus' }));
    const mode = noSurplus.checks.find((item) => item.id === 'solar.gridMode');
    expect(mode?.status).toBe('warn');
    expect(noSurplus.status).toBe('warn');
    expect(noSurplus.curtailedKwh).toBeCloseTo(noSurplus.surplusKwh, 5);
    expect(noSurplus.compensatedSurplusKwh).toBe(0);
    expect(noSurplus.annualSavingsEur).toBeCloseTo(noSurplus.selfConsumedKwh * 0.15, 5);
    expect(noSurplus.annualSavingsEur).toBeLessThan(surplus.annualSavingsEur);

    // Zero daily consumption means no surplus at all: no anti-dump warning needed.
    const noLoad = analyzeSolar(
      enabledConfig({ mode: 'no-surplus', dailyConsumptionKwh: 0 }),
    );
    expect(noLoad.surplusKwh).toBeCloseTo(noLoad.annualProductionKwh, 4);
    expect(noLoad.checks.find((item) => item.id === 'solar.gridMode')?.status).toBe('warn');
    expect(noLoad.selfConsumedKwh).toBe(0);
    expect(noLoad.selfSufficiencyPercent).toBe(0);
    // Without surplus mode the potential surplus is curtailed, not compensated.
    expect(noLoad.annualSavingsEur).toBe(0);

    const allExported = analyzeSolar(
      enabledConfig({ mode: 'surplus', dailyConsumptionKwh: 0 }),
    );
    expect(allExported.annualSavingsEur).toBeCloseTo(allExported.surplusKwh * 0.06, 4);
  });

  it('reduces production with worse orientation, tilt, losses or zones', () => {
    const base = analyzeSolar(enabledConfig()).annualProductionKwh;
    const north = analyzeSolar(enabledConfig({ orientation: 'north' })).annualProductionKwh;
    const tiltFlat = analyzeSolar(enabledConfig({ tiltDegrees: 0 })).annualProductionKwh;
    const losses = analyzeSolar(enabledConfig({ systemLossPercent: 30 })).annualProductionKwh;
    const corunna = analyzeSolar(enabledConfig({ zone: 'corunna' })).annualProductionKwh;
    const seville = analyzeSolar(enabledConfig({ zone: 'seville' })).annualProductionKwh;
    expect(north).toBeLessThan(base);
    expect(tiltFlat).toBeLessThan(base);
    expect(losses).toBeLessThan(base);
    expect(corunna).toBeLessThan(base);
    expect(seville).toBeGreaterThan(base);
    expect(SOLAR_ZONES).toHaveLength(6);
    expect(SOLAR_ORIENTATIONS).toHaveLength(8);
    // Tilt factor never grows above 100 % and has a floor of 60 %.
    const extreme = analyzeSolar(enabledConfig({ tiltDegrees: 90 }));
    expect(extreme.tiltFactor).toBeGreaterThanOrEqual(0.6);
    expect(extreme.tiltFactor).toBeLessThanOrEqual(1);
  });

  it('handles zero consumption and zero investment without dividing by zero', () => {
    const zeroLoad = analyzeSolar(
      enabledConfig({ dailyConsumptionKwh: 0, investmentEur: 0 }),
    );
    expect(zeroLoad.selfConsumedKwh).toBe(0);
    expect(zeroLoad.gridImportKwh).toBe(0);
    expect(zeroLoad.selfSufficiencyPercent).toBe(0);
    expect(zeroLoad.paybackYears).toBeNull();
    expect(Number.isFinite(zeroLoad.annualProductionKwh)).toBe(true);

    const zeroSun = analyzeSolar(
      enabledConfig({
        inverterAcKw: 3,
        moduleWatts: 0.05,
        modulesPerString: 1,
        strings: 1,
        dailyConsumptionKwh: 0,
        systemLossPercent: 0,
        mode: 'no-surplus',
      }),
    );
    expect(Number.isFinite(zeroSun.annualSavingsEur)).toBe(true);
    expect(zeroSun.annualSavingsEur).toBe(0);
  });

  it('has translations for every generated solar check in both locales', () => {
    const scenarios: SolarConfig[] = [
      enabledConfig(),
      enabledConfig({
        modulesPerString: 22,
        dcIsolatorCurrentA: 0,
        dcSpdImaxKa: 0,
        acBreakerRatingA: 0,
        maxInputCurrent: 8,
      }),
      enabledConfig({ mode: 'no-surplus', inverterAcKw: 1.5 }),
      enabledConfig({ strings: 3, dcFuseRatingA: 0, dcCableSection: 1.5, dcCableLengthM: 80 }),
      enabledConfig({ strings: 2, dcFuseRatingA: 0 }),
      enabledConfig({ dcFuseRatingA: 100, acCableSection: 1.5, acCableLengthM: 40 }),
      enabledConfig({ dcFuseRatingA: 5 }),
      enabledConfig({ dcIsolatorCurrentA: 5, dcSpdImaxKa: 5, acBreakerRatingA: 5 }),
      enabledConfig({ batteryEnabled: true, batteryCapacityKwh: 10 }),
      enabledConfig({ batteryEnabled: true, batteryCapacityKwh: 0 }),
      enabledConfig({
        extraGroups: [
          {
            modulesPerString: 22,
            strings: 3,
            orientation: 'north',
            tiltDegrees: 0,
            shadingPercent: 50,
          },
        ],
      }),
    ];
    const locales: Locale[] = ['es', 'en', 'pt'];
    for (const scenario of scenarios) {
      for (const item of analyzeSolar(scenario).checks) {
        for (const locale of locales) {
          const titleKey = `checks.${item.id}.title`;
          const messageKey = `checks.${item.id}.${item.status}${item.variant ?? ''}`;
          expect(hasTranslation(locale, titleKey), titleKey).toBe(true);
          expect(hasTranslation(locale, messageKey), messageKey).toBe(true);
          const title = translate(locale, titleKey, item.params);
          const message = translate(locale, messageKey, item.params);
          expect(title).not.toMatch(/\{\w+\}/);
          expect(message).not.toMatch(/\{\w+\}/);
        }
      }
    }
  });
});

describe('solar persistence and deep links', () => {
  it('ships an elevated-dwelling template with solar enabled and a disabled default otherwise', () => {
    const solar = createProjectFromTemplate('elevated-solar');
    expect(solar.solar.enabled).toBe(true);
    expect(solar.nameKey).toBe('templates.solar.name');
    expect(solar.solar.modulesPerString).toBe(6);
    expect(solar.solar.inverterAcKw).toBe(3);
    expect(analyzeSolar(solar.solar).status).toBe('pass');
    expect(createProjectFromTemplate('elevated').solar.enabled).toBe(false);
    expect(createProjectFromTemplate('elevated-solar').solar.zone).toBe('madrid');
  });

  it('round-trips solar settings through JSON export and sanitizes bad values', () => {
    const source = createProjectFromTemplate('elevated-solar');
    source.solar = {
      ...source.solar,
      modulesPerString: 8,
      strings: 2,
      inverterAcKw: 5,
      zone: 'seville',
      orientation: 'southeast',
      mode: 'no-surplus',
      dailyConsumptionKwh: 14.5,
      electricityPrice: 0.22,
      investmentEur: 7200,
      dcIsolatorCurrentA: 0,
      acBreakerRatingA: 5,
      batteryEnabled: true,
      extraGroups: [
        {
          modulesPerString: 5,
          strings: 2,
          orientation: 'west',
          tiltDegrees: 20,
          shadingPercent: 15,
        },
      ],
    };
    const parsed = parseProjectFile(serializeProject(source, 'Solar'));
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.project.solar).toEqual(source.solar);

    const raw = JSON.parse(serializeProject(source, 'Solar')) as {
      solar: Record<string, unknown>;
    };
    raw.solar = {
      ...raw.solar,
      modulesPerString: 999,
      strings: -3,
      inverterAcKw: 'grande',
      zone: 'atlantis',
      orientation: 'upside-down',
      mode: 'magic',
      electricityPrice: 99,
      dcIsolatorCurrentA: 'many',
      dcSpdImaxKa: 9999,
      acBreakerRatingA: 'no',
      batteryEfficiencyPercent: 5,
      extraGroups: 'nope',
      enabled: 'sí',
    };
    const sanitized = parseProjectFile(JSON.stringify(raw));
    expect(sanitized.ok).toBe(true);
    if (!sanitized.ok) return;
    const defaults = createDefaultSolarConfig(false);
    expect(sanitized.project.solar.modulesPerString).toBe(defaults.modulesPerString);
    expect(sanitized.project.solar.strings).toBe(defaults.strings);
    expect(sanitized.project.solar.inverterAcKw).toBe(defaults.inverterAcKw);
    expect(sanitized.project.solar.zone).toBe(defaults.zone);
    expect(sanitized.project.solar.orientation).toBe(defaults.orientation);
    expect(sanitized.project.solar.mode).toBe(defaults.mode);
    expect(sanitized.project.solar.electricityPrice).toBe(defaults.electricityPrice);
    expect(sanitized.project.solar.dcIsolatorCurrentA).toBe(defaults.dcIsolatorCurrentA);
    expect(sanitized.project.solar.dcSpdImaxKa).toBe(defaults.dcSpdImaxKa);
    expect(sanitized.project.solar.acBreakerRatingA).toBe(defaults.acBreakerRatingA);
    expect(sanitized.project.solar.batteryEfficiencyPercent).toBe(
      defaults.batteryEfficiencyPercent,
    );
    expect(sanitized.project.solar.extraGroups).toEqual([]);
    expect(sanitized.project.solar.enabled).toBe(defaults.enabled);

    // Legacy boolean protection flags are migrated to numeric ratings.
    const legacy = JSON.parse(serializeProject(source, 'Legacy solar')) as {
      solar: Record<string, unknown>;
    };
    delete legacy.solar.dcIsolatorCurrentA;
    delete legacy.solar.dcSpdImaxKa;
    delete legacy.solar.acBreakerRatingA;
    legacy.solar.dcProtections = false;
    legacy.solar.acProtections = true;
    const migrated = parseProjectFile(JSON.stringify(legacy));
    expect(migrated.ok).toBe(true);
    if (!migrated.ok) return;
    expect(migrated.project.solar.dcIsolatorCurrentA).toBe(0);
    expect(migrated.project.solar.dcSpdImaxKa).toBe(0);
    expect(migrated.project.solar.acBreakerRatingA).toBeGreaterThan(0);
  });

  it('adds legacy projects without solar data as disabled with defaults', () => {
    const source = createProjectFromTemplate('elevated');
    const raw = JSON.parse(serializeProject(source, 'Legacy')) as Record<string, unknown>;
    delete raw.solar;
    const parsed = parseProjectFile(JSON.stringify(raw));
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.project.solar).toEqual(createDefaultSolarConfig(false));
  });

  it('keeps the solar configuration in compact QR deep links', () => {
    const source = createProjectFromTemplate('elevated-solar');
    source.solar = {
      ...source.solar,
      modulesPerString: 7,
      strings: 2,
      inverterAcKw: 6,
      zone: 'seville',
      orientation: 'southwest',
      mode: 'no-surplus',
      dcIsolatorCurrentA: 0,
      batteryEnabled: true,
      extraGroups: [
        {
          modulesPerString: 5,
          strings: 2,
          orientation: 'east',
          tiltDegrees: 20,
          shadingPercent: 25,
        },
      ],
    };
    const link = encodeProjectLink(source, 'project', 'https://alexis900.github.io/cuadrolab/');
    expect(link.length).toBeLessThan(700);
    const parsed = parseProjectLink(link.slice(link.indexOf('#')));
    expect(parsed).not.toBeNull();
    if (!parsed) return;
    expect(parsed.project.solar).toEqual(source.solar);
    expect(parsed.project.solar.enabled).toBe(true);
    expect(parsed.project.solar.extraGroups).toHaveLength(1);
    expect(parsed.project.solar.extraGroups[0]?.orientation).toBe('east');
    expect(parsed.project.solar.batteryEnabled).toBe(true);
  });
});
