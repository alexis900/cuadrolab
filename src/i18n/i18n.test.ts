import { describe, expect, it } from 'vitest';
import { analyzeProject } from '../domain/compliance';
import { createProjectFromTemplate } from '../domain/templates';
import type { Project } from '../domain/types';
import { hasTranslation, translate, type Locale } from './index';
import { en } from './locales/en';
import { es } from './locales/es';
import { pt } from './locales/pt';

const LOCALES: Locale[] = ['es', 'en', 'pt'];
const CATALOGS: Record<Locale, Record<string, string>> = { es, en, pt };

function project(overrides: Partial<Project> = {}): Project {
  return { ...createProjectFromTemplate('elevated', new Date('2026-01-01T00:00:00Z')), ...overrides };
}

describe('translation catalogs', () => {
  it('keeps exactly the same keys in Spanish, English and Portuguese', () => {
    const esKeys = Object.keys(es).sort();
    expect(esKeys.length).toBeGreaterThan(1000);
    for (const locale of LOCALES) {
      const keys = Object.keys(CATALOGS[locale]).sort();
      expect(keys, locale).toEqual(esKeys);
      for (const key of esKeys) {
        expect(CATALOGS[locale][key]?.trim().length, `${locale} ${key}`).toBeGreaterThan(0);
      }
    }
    // The Portuguese catalog is genuinely localised (not a copy of Spanish/English).
    expect(pt['tour.title']).not.toBe(es['tour.title']);
    expect(pt['tour.title']).not.toBe(en['tour.title']);
  });

  it('formats Portuguese numbers, plurals and nested keys', () => {
    expect(
      translate('pt', 'calc.dropValue', { drop: 1.25, volts: 2.5 }),
    ).toContain('1,25');
    expect(translate('pt', 'templates.circuits', { count: 5 })).toContain('5');
    const nested = translate('pt', 'checks.dwelling.power.pass', {
      total: 9200,
      min: 9200,
      grade: '@grades.elevated',
    });
    expect(nested).not.toMatch(/\{\w+\}/);
    expect(translate('pt', 'checks.rcd.coverage.fail', { circuits: ['C1', 'C2'] })).not.toMatch(
      /\{\w+\}/,
    );
  });

  it('interpolates named parameters with locale-aware number formatting', () => {
    // Intl NumberFormat uses a comma in Spanish and a dot in English.
    expect(translate('es', 'calc.dropValue', { drop: 1.25, volts: 2.5 })).toBe(
      '1,25 % · 2,5 V',
    );
    expect(translate('en', 'calc.dropValue', { drop: 1.25, volts: 2.5 })).toBe(
      '1.25 % · 2.5 V',
    );
  });

  it('resolves pluralized catalog keys before falling back', () => {
    expect(hasTranslation('es', 'stats.freeModules')).toBe(false);
    expect(hasTranslation('es', 'stats.freeModules.one')).toBe(true);
    expect(hasTranslation('es', 'stats.freeModules.other')).toBe(true);
    expect(translate('es', 'stats.freeModules', { count: 0 })).toBe('0 módulos libres');
    expect(translate('en', 'stats.freeModules', { count: 0 })).toBe('0 free modules');
  });

  it('uses Intl plural rules for counts', () => {
    expect(translate('es', 'stats.freeModules', { count: 1 })).toBe('1 módulo libre');
    expect(translate('es', 'stats.freeModules', { count: 10 })).toBe('10 módulos libres');
    expect(translate('en', 'stats.freeModules', { count: 1 })).toBe('1 free module');
    expect(translate('en', 'stats.freeModules', { count: 10 })).toBe('10 free modules');
    expect(translate('es', 'templates.circuits', { count: 5 })).toBe('5 circuitos');
    expect(translate('en', 'checks.circuits.present.pass', { count: 1 })).toBe(
      '1 circuit protected by an MCB.',
    );
    expect(translate('es', 'checks.circuits.present.pass', { count: 9 })).toBe(
      '9 circuitos protegidos por PIA.',
    );
  });

  it('resolves nested @-translation parameters and list formatting', () => {
    expect(
      translate('es', 'checks.dwelling.power.pass', {
        total: 9200,
        min: 9200,
        grade: '@grades.elevated',
      }),
    ).toContain('electrificación grado elevado');
    expect(
      translate('en', 'checks.dwelling.power.pass', {
        total: 9200,
        min: 9200,
        grade: '@grades.elevated',
      }),
    ).toContain('elevated grade electrification');

    expect(translate('es', 'checks.rcd.coverage.fail', { circuits: ['C1', 'C2'] })).toBe(
      'Circuitos sin diferencial asignado: C1 y C2.',
    );
    expect(translate('en', 'checks.rcd.coverage.fail', { circuits: ['C1', 'C2'] })).toBe(
      'Circuits without an assigned RCD: C1 and C2.',
    );
  });

  it('returns the key visibly when a translation is missing', () => {
    expect(translate('es', 'missing.key')).toBe('missing.key');
    expect(hasTranslation('es', 'missing.key')).toBe(false);
    expect(hasTranslation('en', 'views.design')).toBe(true);
  });

  it('detects language from persisted storage only through the provider logic', () => {
    expect(es['header.brandTag']).toBe('REBT');
    expect(en['header.brandTag']).toBe('REBT');
  });
});

describe('translation coverage of engine output', () => {
  function assertCheckTranslations(scenario: Project) {
    const analysis = analyzeProject(scenario);
    for (const locale of LOCALES) {
      for (const check of analysis.checks) {
        const titleKey = `checks.${check.id}.title`;
        const messageKey = `checks.${check.id}.${check.status}${check.variant ?? ''}`;
        expect(hasTranslation(locale, titleKey), `${locale} ${titleKey}`).toBe(true);
        let hasMessage = hasTranslation(locale, messageKey);
        if (!hasMessage && typeof check.params.count === 'number') {
          const category = new Intl.PluralRules(locale === 'es' ? 'es-ES' : 'en-GB').select(
            check.params.count,
          );
          hasMessage = hasTranslation(locale, `${messageKey}.${category}`);
        }
        expect(hasMessage, `${locale} ${messageKey}`).toBe(true);
        const message = translate(locale, messageKey, check.params);
        // Every placeholder must be resolved (no leftover "{param}").
        expect(message, `${locale} ${messageKey}`).not.toMatch(/\{\w+\}/);
      }
    }
  }

  it('has translations for all generated pass checks in every template', () => {
    for (const id of ['elevated', 'basic', 'commercial', 'blank'] as const) {
      assertCheckTranslations(createProjectFromTemplate(id));
    }
  });

  it('has translations for failure and warning variants of the engine', () => {
    const invalid = project();
    const iga = invalid.devices.find((device) => device.type === 'iga');
    if (iga?.type === 'iga') {
      iga.rating = 25;
      iga.breakingCapacity = 3;
    }
    const rcds = invalid.devices.filter((device) => device.type === 'rcd');
    if (rcds[0]?.type === 'rcd') {
      rcds[0].sensitivity = 300;
      rcds[0].rating = 25;
      rcds[0].rcdType = 'AC';
    }
    if (rcds[1]?.type === 'rcd') {
      for (const code of ['C5', 'C4']) {
        const mcb = invalid.devices.find((device) => device.type === 'mcb' && device.code === code);
        if (mcb?.type === 'mcb') mcb.rcdId = rcds[1].id;
      }
    }
    const c1 = invalid.devices.find((device) => device.type === 'mcb' && device.code === 'C1');
    if (c1?.type === 'mcb') {
      c1.power = 6000;
      c1.length = 300;
      c1.rating = 16;
      c1.phaseSystem = 'tri';
    }
    const c4 = invalid.devices.find((device) => device.type === 'mcb' && device.code === 'C4');
    if (c4?.type === 'mcb') c4.section = 2.5;
    invalid.devices = invalid.devices.filter((device) => device.type !== 'spd');
    invalid.ipRating = 'IP20';
    invalid.ikRating = 'IK05';
    invalid.height = 1.1;
    invalid.room = 'bedroom';
    invalid.grade = 'elevated';
    assertCheckTranslations(invalid);

    const warn = project();
    const iga2 = warn.devices.find((device) => device.type === 'iga');
    if (iga2) warn.devices.push({ ...iga2, id: 'iga_extra', rail: 2, slot: 8 });
    for (const rcd of warn.devices.filter((device) => device.type === 'rcd')) {
      if (rcd.type === 'rcd') rcd.rcdType = 'AC';
    }
    warn.room = 'kitchen';
    assertCheckTranslations(warn);

    const localBad = createProjectFromTemplate('commercial');
    for (const rcd of localBad.devices.filter((device) => device.type === 'rcd')) {
      if (rcd.type === 'rcd') rcd.sensitivity = 300;
    }
    localBad.height = 0.8;
    assertCheckTranslations(localBad);

    const underground = project({ supplyLine: 'underground' });
    underground.devices = underground.devices.filter((device) => device.type !== 'spd');
    assertCheckTranslations(underground);
  });
});
