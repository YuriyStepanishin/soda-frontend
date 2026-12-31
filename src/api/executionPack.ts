import { executionPath, outletExecutionPath, territoryKey } from './planTargets.ts';
import type { Report } from '../domain/planTypes';

type RefreshSnapshot = <T>(path: string) => Promise<T>;

export function executionTerritories(report: Report) {
  return [...new Set(report.options.map(territoryKey).filter(Boolean))];
}

export async function refreshOutletReports(refresh: RefreshSnapshot, territories: string[]) {
  for (const territory of territories) {
    await refresh(outletExecutionPath(territory));
  }
}

export async function collectExecutionReports(fetchReport: (path: string) => Promise<Report>) {
  const first = await fetchReport(executionPath());
  const territories = executionTerritories(first);
  const reports = new Map([[executionPath(), first]]);
  if (first.selected && territories.includes(first.selected)) {
    reports.set(executionPath(first.selected), first);
  }
  const remaining = territories.filter(key => key !== first.selected);
  for (let index = 0; index < remaining.length; index += 2) {
    await Promise.all(remaining.slice(index, index + 2).map(async territory => {
      const path = executionPath(territory);
      const report = await fetchReport(path);
      if (report.selected !== territory) throw Error('Змінилася доступна територія');
      reports.set(path, report);
    }));
  }
  for (const report of reports.values()) {
    if (!Array.isArray(report.facts) || !Array.isArray(report.options)) {
      throw Error('Неповні дані виконання');
    }
  }
  return { reports, territories };
}
