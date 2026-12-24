import { strToU8, zipSync } from 'fflate';
import { deviceModules, getRcds } from '../domain/calc';
import type { Device, Project } from '../domain/types';
import type { Locale, TranslateParams } from '../i18n';
import { mcbName } from '../i18n/display';
import { downloadBlob, slugify } from './download';

export type Translator = (key: string, params?: TranslateParams) => string;
export type NumberFormatter = (value: number, options?: Intl.NumberFormatOptions) => string;

export interface BomTable {
  headers: string[];
  rows: string[][];
  totals: string[];
}

/** Localised description of the main electrical characteristics of a device. */
export function deviceSpecification(
  device: Device,
  t: Translator,
  formatNumber: NumberFormatter,
): string {
  switch (device.type) {
    case 'iga':
      return t('deviceSpec.iga', {
        rating: formatNumber(device.rating),
        poles: device.poles,
        breaking: formatNumber(device.breakingCapacity),
      });
    case 'rcd':
      return t('deviceSpec.rcd', {
        rating: formatNumber(device.rating),
        sensitivity: formatNumber(device.sensitivity),
        type: device.rcdType,
        poles: device.poles,
      });
    case 'mcb':
      return t('deviceSpec.mcb', {
        rating: formatNumber(device.rating),
        curve: device.curve,
        section: formatNumber(device.section),
        poles: device.phaseSystem === 'tri' ? 4 : 2,
      });
    case 'spd':
      return t('deviceSpec.spd', {
        uc: formatNumber(device.uc),
        in: formatNumber(device.in),
        imax: formatNumber(device.imax),
        up: formatNumber(device.up),
      });
    case 'contactor':
      return t('deviceSpec.contactor', {
        rating: formatNumber(device.rating),
        poles: device.poles,
        coil: formatNumber(device.coilVoltage),
      });
  }
}

export function sortedDevices(project: Project): Device[] {
  return [...project.devices].sort((a, b) => a.rail - b.rail || a.slot - b.slot);
}

export function buildBomTable(
  project: Project,
  locale: Locale,
  t: Translator,
  formatNumber: NumberFormatter,
): BomTable {
  const devices = sortedDevices(project);
  const rcdLabels = new Map(getRcds(project).map((rcd) => [rcd.id, rcd.label]));

  const headers = [
    t('export.columns.type'),
    t('export.columns.designation'),
    t('export.columns.specs'),
    t('export.columns.rcd'),
    t('export.columns.modules'),
  ];

  const rows = devices.map((device) => {
    const designation =
      device.type === 'mcb' ? `${device.code} · ${mcbName(device, locale, t)}` : device.label;
    const rcd =
      device.type === 'mcb'
        ? device.rcdId
          ? (rcdLabels.get(device.rcdId) ?? t('field.rcdNone'))
          : t('field.rcdNone')
        : '';
    return [
      t(`deviceTypes.${device.type}`),
      designation,
      deviceSpecification(device, t, formatNumber),
      rcd,
      String(deviceModules(device)),
    ];
  });

  const used = devices.reduce((sum, device) => sum + deviceModules(device), 0);
  const totals = [
    '',
    '',
    '',
    t('export.totalModules'),
    `${used} / ${project.enclosureModules}`,
  ];

  return { headers, rows, totals };
}

function csvCell(value: string): string {
  return /[";\r\n]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value;
}

/** Semicolon-separated CSV with UTF-8 BOM so Excel opens it cleanly. */
export function bomTableToCsv(table: BomTable): string {
  const lines = [table.headers, ...table.rows, table.totals].map((row) =>
    row.map(csvCell).join(';'),
  );
  return `\uFEFF${lines.join('\r\n')}\r\n`;
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function columnName(index: number): string {
  let value = index;
  let name = '';
  while (value > 0) {
    const remainder = (value - 1) % 26;
    name = String.fromCharCode(65 + remainder) + name;
    value = Math.floor((value - 1) / 26);
  }
  return name;
}

function sheetXml(table: BomTable): string {
  const allRows = [table.headers, ...table.rows, table.totals];
  const lastDataRow = allRows.length - 1; // excludes totals row
  const rows = allRows
    .map((row, rowIndex) => {
      const rowNumber = rowIndex + 1;
      const cells = row
        .map((value, columnIndex) => {
          if (value === '') return '';
          const reference = `${columnName(columnIndex + 1)}${rowNumber}`;
          const isHeader = rowIndex === 0;
          const isModules =
            rowIndex > 0 &&
            rowIndex < lastDataRow &&
            columnIndex === row.length - 1 &&
            /^\d+$/.test(value);
          if (isModules) {
            return `<c r="${reference}"><v>${value}</v></c>`;
          }
          return `<c r="${reference}" t="inlineStr"${isHeader ? ' s="1"' : ''}><is><t xml:space="preserve">${escapeXml(value)}</t></is></c>`;
        })
        .join('');
      return `<row r="${rowNumber}">${cells}</row>`;
    })
    .join('');

  return (
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
    '<sheetViews><sheetView workbookViewId="0">' +
    '<pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/>' +
    '</sheetView></sheetViews>' +
    '<cols>' +
    '<col min="1" max="1" width="14" customWidth="1"/>' +
    '<col min="2" max="2" width="34" customWidth="1"/>' +
    '<col min="3" max="3" width="48" customWidth="1"/>' +
    '<col min="4" max="4" width="16" customWidth="1"/>' +
    '<col min="5" max="5" width="11" customWidth="1"/>' +
    '</cols>' +
    `<sheetData>${rows}</sheetData>` +
    '</worksheet>'
  );
}

const CONTENT_TYPES =
  '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
  '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
  '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
  '<Default Extension="xml" ContentType="application/xml"/>' +
  '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>' +
  '<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>' +
  '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>' +
  '</Types>';

const ROOT_RELS =
  '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
  '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
  '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>' +
  '</Relationships>';

const WORKBOOK_RELS =
  '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
  '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
  '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>' +
  '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>' +
  '</Relationships>';

const STYLES_XML =
  '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
  '<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
  '<fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font></fonts>' +
  '<fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FF12263A"/><bgColor indexed="64"/></patternFill></fill></fills>' +
  '<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>' +
  '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>' +
  '<cellXfs count="2"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1"/></cellXfs>' +
  '<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>' +
  '</styleSheet>';

function workbookXml(sheetName: string): string {
  const safeName = escapeXml(sheetName.replace(/[\\/*?:[\]]/g, '').slice(0, 31) || 'BOM');
  return (
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" ' +
    'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">' +
    `<sheets><sheet name="${safeName}" sheetId="1" r:id="rId1"/></sheets>` +
    '</workbook>'
  );
}

/** Builds a valid, minimal XLSX workbook (single "Materials" sheet) with no runtime deps. */
export function bomTableToXlsx(table: BomTable, sheetName: string): Uint8Array {
  const archive = zipSync(
    {
      '[Content_Types].xml': strToU8(CONTENT_TYPES),
      '_rels/.rels': strToU8(ROOT_RELS),
      'xl/workbook.xml': strToU8(workbookXml(sheetName)),
      'xl/_rels/workbook.xml.rels': strToU8(WORKBOOK_RELS),
      'xl/styles.xml': strToU8(STYLES_XML),
      'xl/worksheets/sheet1.xml': strToU8(sheetXml(table)),
    },
    { level: 6 },
  );
  return archive;
}

export function downloadBomCsv(
  table: BomTable,
  projectName: string,
): void {
  const csv = bomTableToCsv(table);
  downloadBlob(
    new Blob([csv], { type: 'text/csv;charset=utf-8' }),
    `cuadrolab-bom-${slugify(projectName)}.csv`,
  );
}

export function downloadBomXlsx(
  table: BomTable,
  sheetName: string,
  projectName: string,
): void {
  const bytes = bomTableToXlsx(table, sheetName);
  const buffer = new ArrayBuffer(bytes.byteLength);
  new Uint8Array(buffer).set(bytes);
  downloadBlob(
    new Blob([buffer], {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    }),
    `cuadrolab-bom-${slugify(projectName)}.xlsx`,
  );
}
