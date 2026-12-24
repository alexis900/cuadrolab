import { buildBudget } from '../domain/budget';
import type { Project } from '../domain/types';
import type { Locale } from '../i18n';
import { downloadBlob, slugify } from './download';
import {
  bomTableToCsv,
  bomTableToXlsx,
  type BomTable,
  type NumberFormatter,
  type Translator,
} from './exportBom';

export function buildBudgetTable(
  project: Project,
  _locale: Locale,
  t: Translator,
  formatNumber: NumberFormatter,
): BomTable {
  const budget = buildBudget(project);
  const money = (value: number) =>
    formatNumber(value, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const headers = [
    t('budget.table.concept'),
    t('budget.table.qty'),
    t('budget.table.unit'),
    t('budget.table.unitPrice'),
    t('budget.table.total'),
  ];
  const rows = budget.lines.map((line) => [
    t(line.conceptKey, line.params),
    formatNumber(line.quantity),
    t(`budget.unit.${line.unit}`),
    money(line.unitPriceEur),
    money(line.totalEur),
  ]);
  rows.push(
    [t('budget.materials'), '', '', '', money(budget.materialsSubtotalEur)],
    [t('budget.labor'), '', '', '', money(budget.laborSubtotalEur)],
    [t('budget.subtotal'), '', '', '', money(budget.subtotalEur)],
    [
      t('budget.margin', { percent: formatNumber(budget.marginPercent) }),
      '',
      '',
      '',
      money(budget.marginEur),
    ],
    [t('budget.base'), '', '', '', money(budget.baseEur)],
    [
      t('budget.vat', { percent: formatNumber(budget.vatPercent) }),
      '',
      '',
      '',
      money(budget.vatEur),
    ],
  );
  const totals = ['', '', '', t('budget.total'), money(budget.totalEur)];
  return { headers, rows, totals };
}

export function downloadBudgetCsv(table: BomTable, projectName: string): void {
  const csv = bomTableToCsv(table);
  downloadBlob(
    new Blob([csv], { type: 'text/csv;charset=utf-8' }),
    `cuadrolab-presupuesto-${slugify(projectName)}.csv`,
  );
}

export function downloadBudgetXlsx(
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
    `cuadrolab-presupuesto-${slugify(projectName)}.xlsx`,
  );
}
