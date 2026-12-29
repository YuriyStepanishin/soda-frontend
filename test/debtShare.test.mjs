import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { formatDebtShare } from '../src/utils/debtShare.ts';

test('14+ and 21+ shares use gross debt, not balance or the 14+ subset', () => {
  assert.equal(formatDebtShare(4628426.53, 14791937.77), '31,3%');
  assert.equal(formatDebtShare(2830123.36, 14791937.77), '19,1%');
  assert.equal(formatDebtShare(0, 1000), '0,0%');
  assert.equal(formatDebtShare(1000, 1000), '100,0%');
});
test('unavailable or zero debt never produces NaN or Infinity', () => {
  assert.equal(formatDebtShare(0, 0), '—');
  assert.equal(formatDebtShare(20, -100), '—');
  assert.equal(formatDebtShare(NaN, 100), '—');
  assert.equal(formatDebtShare(100, Infinity), '—');
});
test('both receivable cards display the scoped gross-debt share', () => {
  const source = readFileSync(new URL('../src/components/ReceivablesPage/ReceivablesPage.tsx', import.meta.url), 'utf8');
  assert.match(source, /data\.totals\.overdue, 'overdue'/);
  assert.match(source, /data\.totals\.penalty, 'penalty'/);
  assert.match(source, /formatDebtShare\(Number\(value\), data\.totals\.debt\)/);
});
