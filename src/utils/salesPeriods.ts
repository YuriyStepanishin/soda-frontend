export type SalesDateRange = { dateFrom: string; dateTo: string };
export type SalesPeriodGrouping = 'date' | 'week' | 'month';
export type SalesPeriodPreset = 'month' | 'lastMonth' | 'year';

const kyivDate = new Intl.DateTimeFormat('uk-UA', { timeZone: 'Europe/Kyiv', year: 'numeric', month: '2-digit', day: '2-digit' });
const isoDate = (date: Date) => date.toISOString().slice(0, 10);

export function salesPeriod(preset: SalesPeriodPreset, now = new Date()): SalesDateRange {
  const parts = Object.fromEntries(kyivDate.formatToParts(now).map(({ type, value }) => [type, value]));
  const today = `${parts.year}-${parts.month}-${parts.day}`;
  const year = Number(parts.year);
  const month = Number(parts.month) - 1;

  if (preset === 'lastMonth') return {
    dateFrom: isoDate(new Date(Date.UTC(year, month - 1, 1))),
    dateTo: isoDate(new Date(Date.UTC(year, month, 0))),
  };
  return {
    dateFrom: preset === 'year' ? `${parts.year}-01-01` : `${parts.year}-${parts.month}-01`,
    dateTo: today,
  };
}

export function previousYearDate(date: string) {
  const [year, month, day] = date.split('-').map(Number);
  const lastDay = new Date(Date.UTC(year - 1, month, 0)).getUTCDate();
  return isoDate(new Date(Date.UTC(year - 1, month - 1, Math.min(day, lastDay))));
}

export function comparisonBucket(grouping: SalesPeriodGrouping, value: string, dateFrom: string) {
  if (grouping !== 'week') return `${Number(value.slice(0, 4)) - Number(dateFrom.slice(0, 4))}-${value.slice(5)}`;
  const start = new Date(dateFrom + 'T00:00:00Z');
  start.setUTCDate(start.getUTCDate() - (start.getUTCDay() + 6) % 7);
  return String((Date.parse(value) - start.getTime()) / (7 * 86_400_000));
}
