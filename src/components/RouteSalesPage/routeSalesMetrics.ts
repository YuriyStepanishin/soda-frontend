export type WeeklySales = { weeks: number[] };

export const money = (value: number) =>
  value.toLocaleString('uk-UA', { maximumFractionDigits: 2 });

export const difference = (value: number) => (value > 0 ? '+' : '') + money(value);

export const avg = ({ weeks }: WeeklySales) =>
  weeks.slice(0, 10).reduce((sum, value) => sum + value, 0) / 10;

export const active = ({ weeks }: WeeklySales) =>
  weeks.slice(0, 10).filter(value => value > 0).length;
