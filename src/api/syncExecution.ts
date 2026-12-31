import { apiGet } from './client';
import { serial, sqlite } from './androidSales';
import { readSalesSettings, salesOfflineScope, saveSalesSettings, snapshotKey } from './salesOffline';
import { collectExecutionReports } from './executionPack';
import type { Report } from '../domain/planTypes';

type ExecutionCheckpoint = { version: string; territories: string[]; savedAt: number };

export async function syncExecution(scope: string, signal: AbortSignal, version: string,
  currentVersion: () => Promise<string | undefined>, manual: boolean) {
  const assertCurrent = () => {
    if (signal.aborted || salesOfflineScope() !== scope) throw new DOMException('Скасовано', 'AbortError');
  };
  assertCurrent();
  const checkpoint = readSalesSettings<ExecutionCheckpoint>('execution-checkpoint');
  if (!manual && checkpoint?.version === version &&
      checkpoint.savedAt >= (readSalesSettings<number>('go-local-change') ?? 0) &&
      Date.now() - checkpoint.savedAt < 7 * 86400000) return checkpoint.territories;

  const { reports, territories } = await collectExecutionReports(path => {
    assertCurrent();
    return apiGet<Report>(path, {
      authenticated: true, networkOnly: true,
      signal: AbortSignal.any([signal, AbortSignal.timeout(60_000)]),
    });
  });
  assertCurrent();
  if (await currentVersion() !== version) throw Error('Під час синхронізації змінилися продажі');
  const savedAt = Date.now();
  const entries = Array.from(reports, ([path, data]) => ({
    scope, key: snapshotKey(scope, path), data, savedAt,
    bytes: new Blob([JSON.stringify(data)]).size,
  }));
  await serial(async () => {
    assertCurrent();
    await sqlite.save(entries);
  });
  assertCurrent();
  saveSalesSettings('execution-checkpoint', { version, territories, savedAt });
  window.dispatchEvent(new Event('go:execution-updated'));
  return territories;
}
