import test from 'node:test';
import assert from 'node:assert/strict';
import { refreshExecutionReports } from '../src/api/executionPack.ts';

test('cache every permitted selection once, including the first and a name-only agent', async () => {
  const requests = [];
  const options = [{ code: '05' }, { code: '05' }, { name: 'A & B' }];
  await refreshExecutionReports(async path => {
    requests.push(path.split('?')[1]);
    return { options };
  });
  assert.deepEqual(requests, [
    'key=', 'key=05', 'key=A%20%26%20B', 'outlets=1&key=05', 'outlets=1&key=A%20%26%20B',
  ]);
});

test('a failed write must not mark the pack complete', async () => {
  await assert.rejects(refreshExecutionReports(async path => {
    if (path.includes('outlets')) throw Error('storage failed');
    return { options: [{ code: '05' }] };
  }), /storage failed/);
});
