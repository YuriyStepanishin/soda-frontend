import { Capacitor } from '@capacitor/core';
import { CapacitorSQLite, SQLiteConnection } from '@capacitor-community/sqlite';
import type { OfflineEntry } from '../utils/offlineReadCache';

export const android = Capacitor.getPlatform() === 'android';

async function openCache() {
  const manager = new SQLiteConnection(CapacitorSQLite);
  const name = 'soda_sales_v1';
  const valid = (await manager.checkConnectionsConsistency()).result;
  const db = valid && (await manager.isConnection(name, false)).result
    ? await manager.retrieveConnection(name, false)
    : await manager.createConnection(name, false, 'no-encryption', 1, false);
  if (!(await db.isDBOpen()).result) await db.open();
  await db.execute(`CREATE TABLE IF NOT EXISTS sales (
    id TEXT PRIMARY KEY, scope TEXT NOT NULL, stamp INTEGER NOT NULL,
    bytes INTEGER NOT NULL, payload TEXT NOT NULL);
    CREATE INDEX IF NOT EXISTS by_scope ON sales(scope);
    CREATE INDEX IF NOT EXISTS by_stamp ON sales(stamp);`);
  return db;
}
let connection: ReturnType<typeof openCache> | undefined;
function database() {
  return connection ??= openCache().catch(error => { connection = undefined; throw error; });
}

type Meta = Omit<OfflineEntry, 'data'>;
export const sqlite = {
  async get(key: string): Promise<OfflineEntry | undefined> {
    const db = await database();
    const row = (await db.query('SELECT scope,stamp,bytes,payload FROM sales WHERE id=?', [key])).values?.[0];
    if (!row) return;
    return { key, scope: row.scope, savedAt: row.stamp, bytes: row.bytes, data: JSON.parse(row.payload) };
  },
  async newest(keys: string[]): Promise<OfflineEntry | undefined> {
    if (!keys.length) return;
    const db = await database();
    const row = (await db.query('SELECT id,scope,stamp,bytes,payload FROM sales WHERE id IN (' + keys.map(()=>'?').join(',') + ') ORDER BY stamp DESC LIMIT 1', keys)).values?.[0];
    if (!row) return;
    return {key:row.id,scope:row.scope,savedAt:row.stamp,bytes:row.bytes,data:JSON.parse(row.payload)};
  },
  async save(rows: OfflineEntry[]) {
    if (!rows.length) return;
    const db = await database();
    await db.executeSet(rows.map(r => ({
      statement: 'INSERT OR REPLACE INTO sales(id,scope,stamp,bytes,payload) VALUES (?,?,?,?,?)',
      values: [r.key, r.scope, r.savedAt, r.bytes, JSON.stringify(r.data)]
    })), true);
  },
  async each(visit: (row: Meta) => void, scope?: string) {
    const db = await database();
    const sql = 'SELECT id AS key,scope,stamp AS savedAt,bytes FROM sales' +
      (scope === undefined ? '' : ' WHERE scope=?') + ' ORDER BY stamp';
    (await db.query(sql, scope === undefined ? [] : [scope])).values?.forEach(visit);
  },
  async remove(field?: 'id' | 'scope' | 'stamp', value?: string | number) {
    const db = await database();
    if (!field) await db.run('DELETE FROM sales');
    else await db.run('DELETE FROM sales WHERE ' + field + (field === 'stamp' ? '<?' : '=?'), [value]);
  }
};
// Queue complete operations, including logout, so stale writes cannot follow a clear.
let tail = Promise.resolve();
export function serial(work: () => Promise<void>) {
  const next = tail.then(work);
  tail = next.catch(() => {});
  return next;
}
