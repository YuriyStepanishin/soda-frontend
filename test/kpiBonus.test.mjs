import assert from 'node:assert/strict';
import test from 'node:test';
import { earnedKpiBonus, remainingKpiBonus } from '../src/utils/kpiBonus.ts';

test('KPI payouts do not exceed the maximum rate even if sales and AKB exceed target', () => {
  assert.equal(earnedKpiBonus(1000, 1.2, 1.1), 1000);
  assert.equal(earnedKpiBonus(1000, 1.2), 1000);
  assert.equal(earnedKpiBonus(1000, 1), 1000);
});

test('overachievement on one KPI cannot compensate for underachievement in another', () => {
  assert.equal(earnedKpiBonus(1000, 1.2, 0.8), 800);
  assert.equal(earnedKpiBonus(1000, 0.8, 1.2), 800);
  assert.equal(earnedKpiBonus(1000, 0.5, 0.8), 400);
});

test('remaining-outlet reward uses the same capped achievement multiplier', () => {
  assert.equal(remainingKpiBonus(1000, 1.2, 10, 2), 200);
  assert.equal(remainingKpiBonus(1000, 0.8, 10, 2), 160);
  assert.equal(remainingKpiBonus(1000, 1.2, 10, 0), 0);
});

test('missing facts and zero plans are not treated as paid rewards', () => {
  assert.equal(earnedKpiBonus(1000, null), null);
  assert.equal(earnedKpiBonus(1000, 1.2, null), null);
  assert.equal(earnedKpiBonus(null, 1.2), null);
  assert.equal(remainingKpiBonus(1000, 1.2, 0, 0), null);
});
