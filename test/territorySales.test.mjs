import assert from 'node:assert/strict';
import test from 'node:test';
import {
  collectTerritoryStores, sumTerritory, territoryBins, territoryRouteOptions,
} from '../src/components/TerritorySalesPage/territorySales.ts';

const row = {
  code: '001', name: 'Найновіша назва', locality: 'Ярмолинці',
  year: 2026, day: 'ПН', seasonal: false, week: 45, active: true, uah: 300, kg: 2,
};

test('one code stays one store and counts once in each year across days and weeks', () => {
  const rows = [
    row, { ...row, week: 46, day: 'ЧТ' },
    { ...row, year: 2025, uah: 200, kg: 3 },
    { ...row, year: 2024, active: false, uah: -30, kg: -1 },
    { ...row, code: '002', active: false, uah: -20, kg: -1 },
  ];
  assert.equal(collectTerritoryStores(rows).length, 2);
  assert.equal(collectTerritoryStores(rows)[0].name, row.name);
  assert.deepEqual(sumTerritory(rows, 'uah'), [
    { value: 580, activeStores: 1 },
    { value: 200, activeStores: 1 },
    { value: -30, activeStores: 0 },
  ]);
  assert.deepEqual(sumTerritory(rows, 'kg', 46, 46), [
    { value: 2, activeStores: 1 },
    { value: 0, activeStores: 0 },
    { value: 0, activeStores: 0 },
  ]);
});

test('comparison periods use completed ISO weeks and never cross into the prior ISO year', () => {
  assert.deepEqual(territoryBins('13', 48), [[36, 39], [40, 43], [44, 48]]);
  assert.deepEqual(territoryBins('4', 2), [[1, 1], [2, 2]]);
  assert.deepEqual(territoryBins('ytd', 3), [[1, 3]]);
  assert.deepEqual(territoryBins('13', 0), []);
});

test('equal route numbers are distinct choices labeled with the owning department', () => {
  const departments = ['Областний відділ', "Кам'янець-Подільський філія"];
  const routes = [{ id: 'ПТТ-04', name: 'ПТТ-04', departments }];
  const options = territoryRouteOptions(routes, '');
  assert.deepEqual(options.map(option => option.name),
    ['ПТТ-04 (Обласний)', 'ПТТ-04 (Кам’янець-Подільський)']);
  assert.notEqual(options[0].id, options[1].id);
  assert.deepEqual(territoryRouteOptions(routes, departments[1]), [options[1]]);
});
