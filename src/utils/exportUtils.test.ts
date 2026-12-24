import { strFromU8, unzipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import { getMcbs } from '../domain/calc';
import { createProjectFromTemplate } from '../domain/templates';
import type { Device, Project } from '../domain/types';
import { translate, type Locale, type TranslateParams } from '../i18n';
import { createQrDataUrl } from './qr';
import {
  bomTableToCsv,
  bomTableToXlsx,
  buildBomTable,
  deviceSpecification,
  downloadBomCsv,
  downloadBomXlsx,
  type BomTable,
} from './exportBom';
import { buildBudgetTable } from './exportBudget';

const project = (): Project =>
  createProjectFromTemplate('elevated', new Date('2026-04-01T09:00:00.000Z'));

function translator(locale: Locale) {
  return (key: string, params?: TranslateParams) => translate(locale, key, params);
}

function formatter(locale: Locale) {
  const bcp = locale === 'es' ? 'es-ES' : 'en-GB';
  return (value: number, options?: Intl.NumberFormatOptions) =>
    new Intl.NumberFormat(bcp, options ?? { maximumFractionDigits: 2 }).format(value);
}

function deviceOf<T extends Device['type']>(item: Project, type: T): Extract<Device, { type: T }> {
  const device = item.devices.find((candidate) => candidate.type === type);
  if (!device) throw new Error(`missing ${type}`);
  return device as Extract<Device, { type: T }>;
}

describe('bill of materials exports', () => {
  it('builds localised BOM rows from the panel devices', () => {
    const item = project();
    const table = buildBomTable(item, 'es', translator('es'), formatter('es'));
    expect(table.headers).toEqual(['Tipo', 'Designación', 'Características', 'Diferencial', 'Módulos']);
    expect(table.rows).toHaveLength(13);

    const iga = table.rows[0]!;
    expect(iga[0]).toBe('IGA');
    expect(iga[1]).toBe('IGA');
    expect(iga[2]).toBe('40 A · 2P · curva C · 6 kA');
    expect(iga[3]).toBe('');
    expect(iga[4]).toBe('2');

    const c1 = table.rows.find((row) => row[1]?.startsWith('C1'))!;
    expect(c1).toEqual([
      'PIA',
      'C1 · Alumbrado',
      '10 A · curva C · 1,5 mm² · 2P',
      'ID 1',
      '2',
    ]);
    expect(c1[2]).not.toContain('2PP');
    expect(table.totals).toEqual(['', '', '', 'Total de módulos', '26 / 36']);
  });

  it('translates headers and specifications to English', () => {
    const table = buildBomTable(project(), 'en', translator('en'), formatter('en'));
    expect(table.headers).toEqual(['Type', 'Designation', 'Specifications', 'RCD', 'Modules']);
    const c1 = table.rows.find((row) => row[1]?.startsWith('C1'))!;
    expect(c1[1]).toBe('C1 · Lighting');
    expect(c1[2]).toBe('10 A · curve C · 1.5 mm² · 2P');
    expect(table.totals[3]).toBe('Total modules');
  });

  it('formats the main device specifications', () => {
    const item = project();
    const t = translator('es');
    const f = formatter('es');
    const c3 = getMcbs(item).find((mcb) => mcb.code === 'C3')!;
    expect(deviceSpecification(c3, t, f)).toBe('25 A · curva C · 6 mm² · 2P');
    expect(deviceSpecification(deviceOf(item, 'iga'), t, f)).toBe('40 A · 2P · curva C · 6 kA');
    expect(deviceSpecification(deviceOf(item, 'rcd'), t, f)).toBe(
      '40 A · 30 mA · tipo A · 2P',
    );
    expect(deviceSpecification(deviceOf(item, 'spd'), t, f)).toBe(
      'Tipo 2 · Uc 275 V · In 20 kA · Imax 40 kA · Up 1,5 kV',
    );
    const withContactor: Project = {
      ...item,
      devices: [
        ...item.devices,
        {
          id: 'km1',
          type: 'contactor',
          rail: 2,
          slot: 8,
          label: 'KM1',
          rating: 25,
          poles: 2,
          coilVoltage: 230,
        },
      ],
    };
    expect(deviceSpecification(deviceOf(withContactor, 'contactor'), t, f)).toBe(
      '25 A · 2P · bobina 230 V',
    );
  });

  it('exports CSV with UTF-8 BOM, CRLF and proper quoting', () => {
    const table = buildBomTable(project(), 'es', translator('es'), formatter('es'));
    const csv = bomTableToCsv(table);
    expect(csv.charCodeAt(0)).toBe(0xfeff);
    expect(csv).toContain('\r\n');
    const lines = csv.slice(1).trim().split('\r\n');
    expect(lines[0]).toBe('Tipo;Designación;Características;Diferencial;Módulos');
    expect(lines[1]).toBe('IGA;IGA;40 A · 2P · curva C · 6 kA;;2');
    expect(lines.some((line) => line.includes('PIA;C1 · Alumbrado;10 A · curva C · 1,5 mm² · 2P;ID 1;2'))).toBe(
      true,
    );
    expect(lines[lines.length - 1]).toBe(';;;Total de módulos;26 / 36');

    const tricky: BomTable = {
      headers: ['A', 'B'],
      rows: [
        ['normal', 'con;semicolon'],
        ['con "comillas"', 'con\nsalto'],
      ],
      totals: ['', ''],
    };
    const trickyCsv = bomTableToCsv(tricky);
    expect(trickyCsv).toContain('normal;"con;semicolon"');
    expect(trickyCsv).toContain('"con ""comillas""";"con\nsalto"');
  });

  it('builds a valid XLSX package with workbook, styles and inline strings', () => {
    const table = buildBomTable(project(), 'es', translator('es'), formatter('es'));
    const bytes = bomTableToXlsx(table, 'Materiales');
    expect(Array.from(bytes.slice(0, 2))).toEqual([0x50, 0x4b]);

    const files = unzipSync(bytes);
    expect(Object.keys(files).sort()).toEqual([
      '[Content_Types].xml',
      '_rels/.rels',
      'xl/_rels/workbook.xml.rels',
      'xl/styles.xml',
      'xl/workbook.xml',
      'xl/worksheets/sheet1.xml',
    ]);
    const workbook = strFromU8(files['xl/workbook.xml']!);
    expect(workbook).toContain('name="Materiales"');
    expect(strFromU8(files['xl/styles.xml']!)).toContain('cellXfs');
    expect(strFromU8(files['[Content_Types].xml']!)).toContain(
      'spreadsheetml.sheet.main+xml',
    );

    const sheet = strFromU8(files['xl/worksheets/sheet1.xml']!);
    expect(sheet).toContain('C1 · Alumbrado');
    expect(sheet).toContain('10 A · curva C · 1,5 mm² · 2P');
    expect(sheet).not.toContain('2PP');
    expect(sheet).toContain('<v>2</v>');
    expect(sheet).toContain('Total de módulos');
    expect(sheet).toContain('26 / 36');
    expect(sheet).toContain('state="frozen"');
    expect(sheet).toContain('t="inlineStr"');
  });

  it('escapes XML characters and sanitizes the worksheet name', () => {
    const tricky: BomTable = {
      headers: ['Tipo & "más"', '<dato>'],
      rows: [['a < b', 'c > d']],
      totals: ['', ''],
    };
    const bytes = bomTableToXlsx(tricky, 'Materiales:[*]/\\?');
    const files = unzipSync(bytes);
    expect(strFromU8(files['xl/workbook.xml']!)).toContain('name="Materiales"');
    const sheet = strFromU8(files['xl/worksheets/sheet1.xml']!);
    expect(sheet).toContain('Tipo &amp; &quot;más&quot;');
    expect(sheet).toContain('&lt;dato&gt;');
    expect(sheet).toContain('a &lt; b');
    expect(sheet).toContain('c &gt; d');
    expect(() => unzipSync(bytes)).not.toThrow();
  });

  it('downloads CSV and XLSX through browser object URLs', () => {
    const created: Blob[] = [];
    const originalCreate = URL.createObjectURL;
    const originalRevoke = URL.revokeObjectURL;
    const originalClick = HTMLAnchorElement.prototype.click;
    URL.createObjectURL = (blob: Blob) => {
      created.push(blob);
      return 'blob:test';
    };
    URL.revokeObjectURL = () => undefined;
    HTMLAnchorElement.prototype.click = function click() {};
    try {
      const table = buildBomTable(project(), 'es', translator('es'), formatter('es'));
      downloadBomCsv(table, 'Vivienda · Grado elevado');
      downloadBomXlsx(table, 'Materiales', 'Vivienda · Grado elevado');
      expect(created).toHaveLength(2);
      expect(created[0]?.type).toContain('text/csv');
      expect(created[1]?.type).toContain('spreadsheetml.sheet');
    } finally {
      URL.createObjectURL = originalCreate;
      URL.revokeObjectURL = originalRevoke;
      HTMLAnchorElement.prototype.click = originalClick;
    }
  });
});

describe('budget exports', () => {
  it('builds a localised budget table with totals and exports CSV/XLSX', () => {
    const item = createProjectFromTemplate('elevated-solar', new Date('2026-04-01T09:00:00.000Z'));
    const table = buildBudgetTable(
      item,
      'es',
      translator('es'),
      formatter('es'),
    );
    expect(table.headers).toEqual(['Concepto', 'Cantidad', 'Unidad', 'Precio unitario', 'Importe']);
    expect(table.rows.length).toBeGreaterThan(25);
    expect(table.rows.some((row) => row[0]?.includes('Módulo FV'))).toBe(true);
    expect(table.rows.some((row) => row[0]?.includes('Mano de obra'))).toBe(true);
    expect(table.totals[3]).toBe('Total con IVA');
    expect(table.totals[4]).toMatch(/\d/);

    const csv = bomTableToCsv(table);
    expect(csv.charCodeAt(0)).toBe(0xfeff);
    expect(csv).toContain('Concepto;Cantidad;Unidad;Precio unitario;Importe');
    expect(csv).toContain('Total con IVA');
    expect(csv).toContain('Mano de obra');

    const xlsx = bomTableToXlsx(table, 'Presupuesto');
    expect(Array.from(xlsx.subarray(0, 2))).toEqual([0x50, 0x4b]);
    const files = unzipSync(xlsx);
    const sheet = strFromU8(files['xl/worksheets/sheet1.xml']!);
    expect(sheet).toContain('Total con IVA');
    expect(strFromU8(files['xl/workbook.xml']!)).toContain('name="Presupuesto"');

    const english = buildBudgetTable(
      item,
      'en',
      translator('en'),
      formatter('en'),
    );
    expect(english.headers[0]).toBe('Concept');
    expect(english.totals[3]).toBe('Total incl. VAT');
  });
});

describe('QR generation', () => {
  it('produces a crisp SVG data URL and reports oversized payloads', () => {
    const result = createQrDataUrl('https://alexis900.github.io/cuadrolab/#project=abc');
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.dataUrl.startsWith('data:image/svg+xml;charset=utf-8,')).toBe(true);
      expect(result.modules).toBeGreaterThan(20);
      expect(decodeURIComponent(result.dataUrl)).toContain('<svg');
    }
    expect(createQrDataUrl('x'.repeat(4000))).toEqual({ ok: false, reason: 'tooLarge' });
  });
});
