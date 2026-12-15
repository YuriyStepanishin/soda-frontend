export const territoryYears = [2026, 2025, 2024] as const;

export type Period = '4' | '13' | 'ytd';
export type Metric = 'kg' | 'uah';

export type SalesBucket = {
  code: string;
  year: number;
  week: number;
  seasonal: boolean;
  uah: number;
  kg: number;
  active: boolean;
};

export type TerritoryRow = SalesBucket & { name: string; locality: string | null };
export type GroupRow = SalesBucket & { group_name: string };
export type Totals = { value: number; activeStores: number };
export type TerritoryStore = { name: string; code: string; locality: string; rows: TerritoryRow[] };

export function sumTerritory(rows: readonly SalesBucket[], metric: Metric, from = 1, to = 52): Totals[] {
  const byYear = new Map(territoryYears.map(year => [Number(year), { value: 0, active: new Set<string>() }]));
  for (const row of rows) {
    if (row.week < from || row.week > to) continue;
    const total = byYear.get(row.year);
    if (!total) continue;
    total.value += row[metric];
    if (row.active) total.active.add(row.code);
  }
  return territoryYears.map(year => {
    const total = byYear.get(year)!;
    return { value: total.value, activeStores: total.active.size };
  });
}

export function collectTerritoryStores(rows: TerritoryRow[]): TerritoryStore[] {
  const stores = new Map<string, TerritoryStore>();
  for (const row of rows) {
    const existing = stores.get(row.code);
    if (existing) existing.rows.push(row);
    else stores.set(row.code, { code: row.code, name: row.name, locality: row.locality || 'Без населеного пункту', rows: [row] });
  }
  return [...stores.values()];
}

export function territoryBins(period: Period, last: number) {
  const first = period === 'ytd' ? 1 : Math.max(1, last - Number(period) + 1);
  const width = period === '4' ? 1 : period === '13' ? 4 : 13;
  const bins: [number, number][] = [];
  for (let start = first; start <= last; start += width) {
    let end = Math.min(last, start + width - 1);
    if (period === '13' && last - end === 1 && end - start === 3) end = last;
    bins.push([start, end]);
    if (end === last) break;
  }
  return bins;
}

export type ActivityTrend = 'new' | 'lost' | null;

export function matchesActivity(totals: readonly Totals[], trend: ActivityTrend) {
  if (!trend) return true;
  const current = (totals[0]?.activeStores ?? 0) > 0;
  const previous = (totals[1]?.activeStores ?? 0) > 0;
  return trend === 'new' ? current && !previous : !current && previous;
}

type TerritoryRouteOption = { id: string; name: string; departments: readonly string[] };

export const territoryRouteOptionId = (route: string, department: string) =>
  JSON.stringify([route, department]);

const departmentLabels: Record<string, string> = {
  'Областний відділ': 'Обласний',
  'Шепетіівка філія': 'Шепетівка',
  "Кам'янець-Подільський філія": 'Кам’янець-Подільський',
  'Чемирівці філія': 'Чемирівці',
};

export function territoryRouteOptions(routes: readonly TerritoryRouteOption[], selectedDepartment: string) {
  return routes.flatMap(route =>
    [...new Set(route.departments)].filter(department => department
      && (!selectedDepartment || selectedDepartment === department)).map(department => ({
        id: territoryRouteOptionId(route.id, department),
        route: route.id,
        department,
        departments: [department],
        name: `${route.name} (${departmentLabels[department] ?? department})`,
      })),
  );
}
