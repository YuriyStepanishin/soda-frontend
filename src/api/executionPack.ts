import { executionPath, outletExecutionPath, territoryKey } from './planTargets.ts';
import type { Report } from '../domain/planTypes';

type RefreshSnapshot = <T>(path: string) => Promise<T>;

export async function refreshExecutionReports(refresh: RefreshSnapshot) {
  // The default view and an explicit selection use separate offline keys.
  const { options } = await refresh<Report>(executionPath());
  const territories = new Set(options.map(territoryKey).filter(Boolean));

  // Finish the small summaries before the larger per-outlet reports.
  for (const territory of territories) {
    await refresh(executionPath(territory));
  }
  for (const territory of territories) {
    await refresh(outletExecutionPath(territory));
  }
}
