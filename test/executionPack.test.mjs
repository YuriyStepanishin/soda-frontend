import test from 'node:test';
import assert from 'node:assert/strict';
import { collectExecutionReports, refreshOutletReports } from '../src/api/executionPack.ts';
import { sectionVersions, canReuseSection } from '../src/api/offlineRevision.ts';

const options = [{ code: '05' }, { code: '05' }, { name: 'A & B' }];
const first = { options, selected: '05', facts: [], latest: '2026-12-31' };
const revision = { success: true, revision: 38,
  offline: { sales: 1, plans: 3, routes: 1, products: 1, equipment: 1, price: 1, debt: 1 } };

test('default and explicit selections share one response and support name-only territories', async () => {
  const requests = [];
  const { reports, territories } = await collectExecutionReports(async path => {
    requests.push(path.split('?')[1]);
    return requests.length === 1 ? first : { ...first, selected: 'A & B' };
  });
  assert.equal(reports.size, 3);
  assert.equal([...reports.values()][1], first);
  await refreshOutletReports(async path => requests.push(path.split('?')[1]), territories);
  assert.deepEqual(requests, ['key=', 'key=A%20%26%20B', 'outlets=1&key=05', 'outlets=1&key=A%20%26%20B']);
});

test('server fallback to the default agent is rejected', async () => {
  await assert.rejects(collectExecutionReports(async () => first), /територія/);
});

test('incomplete reports and failed outlet writes propagate to the caller', async () => {
  await assert.rejects(collectExecutionReports(async () => ({ options: [] })), /Неповні/);
  await assert.rejects(refreshOutletReports(async () => { throw Error('storage failed'); }, ['05']), /storage/);
});

test('sales and debt changes leave unchanged dictionaries eligible for reuse', () => {
  const before = sectionVersions(revision, '2026-12-31');
  const after = sectionVersions({ ...revision, revision: 39,
    offline: { ...revision.offline, sales: 2, debt: 2 } }, '2026-12-31');
  assert.deepEqual(Object.keys(after).filter(key => !canReuseSection(before[key], after[key], 10, 0, 20)),
    ['execution', 'calendar', 'debt']);
  assert.equal(canReuseSection('a', 'a', 10, 11, 20), false);
  assert.equal(canReuseSection('a', 'a', 10, 0, 7 * 86400000 + 10), false);
});

test('new month invalidates execution and calendar even before the first import', () => {
  const before = sectionVersions(revision, '2026-12-31');
  const after = sectionVersions(revision, '2027-01-01');
  assert.notEqual(before.execution, after.execution);
  assert.notEqual(before.calendar, after.calendar);
  assert.equal(sectionVersions({ ...revision, offline: {} }, '2026-12-31'), undefined);
});
