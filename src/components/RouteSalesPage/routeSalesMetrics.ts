type Series = { weeks: number[] };

export const money = (value: number) => value.toLocaleString('uk-UA', { maximumFractionDigits: 2 });
export const avg = ({ weeks }: Series) => weeks.slice(0, 10).reduce((sum, value) => sum + value, 0) / 10;
export const difference = (value: number) => (value > 0 ? '+' : '') + money(value);
