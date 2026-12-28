export type Outlet = {
  store_code: string;
  name: string;
  days: string | null;
  vals: Record<string,[number,number]>;
};

export function needs(point: Outlet, category: string) {
  const [history, actual] = point.vals[category] ?? [0,0];
  const gap = Math.max(0,history/5 - Math.max(0,actual));
  const amount = category === 'Пресерви' ? Math.ceil(gap) : Math.round(gap*100)/100;
  return {history,actual,amount};
}

export function tasksFor(point: Outlet, categories: string[]) {
  const rows = categories.map(category => ({ category, ...needs(point, category) }))
    .filter(row => row.amount > 0 || row.actual > 0)
    .sort((a,b) => Number(b.amount > 0) - Number(a.amount > 0));
  return { rows, count: rows.filter(row => row.amount > 0).length };
}
