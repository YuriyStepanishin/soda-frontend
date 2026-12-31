export type ServerRevision = {
  success: boolean;
  revision: number;
  offline?: Record<string, string | number>;
};

export function sectionVersions(response: ServerRevision, day: string) {
  const versions = response.offline;
  const required = ['sales', 'products', 'routes', 'plans', 'debt', 'equipment', 'price'];
  if (!response.success || !Number.isSafeInteger(response.revision) || !versions ||
      required.some(key => versions[key] == null || versions[key] === '')) return;

  const { sales, products, routes, plans, debt, equipment, price } = versions;
  const salesVersion = [response.revision, sales, products, routes].join('|');
  return {
    execution: [salesVersion, plans, debt, day.slice(0, 7)].join('|'),
    calendar: [salesVersion, debt, plans, equipment, day].join('|'),
    debt: String(debt),
    equipment: String(equipment),
    price: String(price),
    routes: String(routes),
    products: String(products),
  };
}

export type SectionVersions = NonNullable<ReturnType<typeof sectionVersions>>;

export function canReuseSection(previous: string | undefined, next: string, savedAt: number,
  localChange: number, now: number) {
  return previous === next && savedAt > 0 && savedAt >= localChange &&
    savedAt <= now && now - savedAt < 7 * 86400000;
}
