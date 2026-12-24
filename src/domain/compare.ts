import { buildBudget, type BudgetLine } from './budget';
import { analyzeProject } from './compliance';
import { analyzeSolar } from './solar';
import type { Analysis, CheckStatus, Project } from './types';

export interface ProjectMetrics {
  circuits: number;
  totalPower: number;
  demandCurrent: number;
  usedModules: number;
  deviceCount: number;
  rebtStatus: CheckStatus;
  score: number;
  checksPassed: number;
  checksTotal: number;
  solarEnabled: boolean;
  solarKwp: number;
  solarProductionKwh: number;
  solarSavingsEur: number;
  batteryEnabled: boolean;
  budgetTotalEur: number;
}

export interface CheckChange {
  id: string;
  a: CheckStatus;
  b: CheckStatus;
}

export interface BudgetLineChange {
  conceptKey: string;
  params: Record<string, string | number>;
  quantityA: number;
  quantityB: number;
  totalA: number;
  totalB: number;
}

export interface SolarChange {
  key:
    | 'enabled'
    | 'installedKwp'
    | 'annualProductionKwh'
    | 'selfConsumedKwh'
    | 'annualSavingsEur'
    | 'batteryEnabled'
    | 'paybackYears';
  a: number | boolean | null;
  b: number | boolean | null;
}

export interface ProjectComparison {
  a: ProjectMetrics;
  b: ProjectMetrics;
  checks: {
    changed: CheckChange[];
    added: string[];
    removed: string[];
  };
  budget: {
    deltaEur: number;
    changedLines: BudgetLineChange[];
  };
  solar: {
    changed: SolarChange[];
  };
}

export function projectMetrics(project: Project): ProjectMetrics {
  const analysis: Analysis = analyzeProject(project);
  const solar = project.solar.enabled ? analyzeSolar(project.solar) : null;
  const budget = buildBudget(project);
  return {
    circuits: analysis.summary.circuitCount,
    totalPower: analysis.summary.totalPower,
    demandCurrent: analysis.summary.demandCurrent,
    usedModules: analysis.summary.usedModules,
    deviceCount: project.devices.length,
    rebtStatus: analysis.status,
    score: analysis.score,
    checksPassed: analysis.counts.pass,
    checksTotal: analysis.counts.total,
    solarEnabled: project.solar.enabled,
    solarKwp: solar?.installedKwp ?? 0,
    solarProductionKwh: solar?.annualProductionKwh ?? 0,
    solarSavingsEur: solar?.annualSavingsEur ?? 0,
    batteryEnabled: project.solar.enabled && project.solar.batteryEnabled,
    budgetTotalEur: budget.totalEur,
  };
}

function lineKey(line: BudgetLine): string {
  return `${line.conceptKey}|${JSON.stringify(line.params)}`;
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

/** Compares two project states (current project, a snapshot or another project). */
export function compareProjects(a: Project, b: Project): ProjectComparison {
  const analysisA = analyzeProject(a);
  const analysisB = analyzeProject(b);
  const checksA = new Map(analysisA.checks.map((check) => [check.id, check.status]));
  const checksB = new Map(analysisB.checks.map((check) => [check.id, check.status]));
  const changed: CheckChange[] = [];
  const added: string[] = [];
  const removed: string[] = [];
  for (const [id, statusA] of checksA) {
    const statusB = checksB.get(id);
    if (statusB === undefined) removed.push(id);
    else if (statusA !== statusB) changed.push({ id, a: statusA, b: statusB });
  }
  for (const id of checksB.keys()) {
    if (!checksA.has(id)) added.push(id);
  }

  const budgetA = buildBudget(a);
  const budgetB = buildBudget(b);
  const linesA = new Map(budgetA.lines.map((line) => [lineKey(line), line]));
  const linesB = new Map(budgetB.lines.map((line) => [lineKey(line), line]));
  const changedLines: BudgetLineChange[] = [];
  for (const [key, lineA] of linesA) {
    const lineB = linesB.get(key);
    const quantityA = lineA.quantity;
    const quantityB = lineB?.quantity ?? 0;
    const totalA = lineA.totalEur;
    const totalB = lineB?.totalEur ?? 0;
    if (quantityA !== quantityB || totalA !== totalB) {
      changedLines.push({
        conceptKey: lineA.conceptKey,
        params: lineA.params,
        quantityA,
        quantityB,
        totalA,
        totalB,
      });
    }
  }
  for (const [key, lineB] of linesB) {
    if (linesA.has(key)) continue;
    changedLines.push({
      conceptKey: lineB.conceptKey,
      params: lineB.params,
      quantityA: 0,
      quantityB: lineB.quantity,
      totalA: 0,
      totalB: lineB.totalEur,
    });
  }

  const solarA = a.solar.enabled ? analyzeSolar(a.solar) : null;
  const solarB = b.solar.enabled ? analyzeSolar(b.solar) : null;
  const solarChanged: SolarChange[] = [];
  const compareSolar = (
    key: SolarChange['key'],
    valueA: number | boolean | null,
    valueB: number | boolean | null,
  ) => {
    if (valueA !== valueB) solarChanged.push({ key, a: valueA, b: valueB });
  };
  compareSolar('enabled', a.solar.enabled, b.solar.enabled);
  compareSolar('installedKwp', round2(solarA?.installedKwp ?? 0), round2(solarB?.installedKwp ?? 0));
  compareSolar(
    'annualProductionKwh',
    Math.round(solarA?.annualProductionKwh ?? 0),
    Math.round(solarB?.annualProductionKwh ?? 0),
  );
  compareSolar(
    'selfConsumedKwh',
    Math.round(solarA?.selfConsumedKwh ?? 0),
    Math.round(solarB?.selfConsumedKwh ?? 0),
  );
  compareSolar(
    'annualSavingsEur',
    round2(solarA?.annualSavingsEur ?? 0),
    round2(solarB?.annualSavingsEur ?? 0),
  );
  compareSolar(
    'batteryEnabled',
    a.solar.enabled && a.solar.batteryEnabled,
    b.solar.enabled && b.solar.batteryEnabled,
  );
  compareSolar(
    'paybackYears',
    solarA?.paybackYears !== null && solarA !== null ? round2(solarA.paybackYears) : null,
    solarB?.paybackYears !== null && solarB !== null ? round2(solarB.paybackYears) : null,
  );

  return {
    a: projectMetrics(a),
    b: projectMetrics(b),
    checks: { changed, added, removed },
    budget: {
      deltaEur: round2(budgetB.totalEur - budgetA.totalEur),
      changedLines,
    },
    solar: { changed: solarChanged },
  };
}
