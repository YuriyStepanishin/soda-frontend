import test from 'node:test';
import assert from 'node:assert/strict';
import { buildExecutionRows } from '../src/components/LaskaPlanTargets/executionRows.ts';
import { executionPath, outletExecutionPath } from '../src/api/planTargets.ts';

test('URLs preserve the default key and escape territory names', () => {
  const base = '/api/laska/plan-targets/execution?';
  assert.equal(executionPath(), base + 'key=');
  assert.equal(outletExecutionPath('A & B'), base + 'outlets=1&key=A%20%26%20B');
});

test('volume and coverage share one row and retain separate progress', () => {
  const volume = { id: '1', scope: 'A', metric: 'kg', target: 10, actual: 8, bonus: 100 };
  const coverage = { ...volume, id: '2', metric: 'tt', actual: 5, bonus: null };
  const rows = buildExecutionRows([volume, coverage]);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].coverage, 0.5);
  assert.equal(rows[0].earned, 40);
});

test('percentage bonuses preserve missing revenue and zero sales', () => {
  const fact = { metric: 'kg', bonusMode: 'percent', bonus: 1.6 };
  const rows = buildExecutionRows([null, 0, 1000].map(revenue => ({ ...fact, revenue })));
  assert.deepEqual(rows.map(row => row.earned), [null, 0, 16]);
});
