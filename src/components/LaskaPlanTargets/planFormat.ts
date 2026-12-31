import type { Metric } from '../../domain/planTypes';

export const planUnits: Record<Metric, string> = {
  grn: 'грн',
  kg: 'кг',
  pcs: 'шт',
  tt: 'ТТ',
  tt_from_x: 'ТТ',
  tt_from_kg: 'ТТ',
  tt_from_pcs: 'ТТ',
  tt_from_sku: 'ТТ',
  total_sku: 'SKU',
};

const format = new Intl.NumberFormat('uk-UA', { maximumFractionDigits: 2 });
const money = new Intl.NumberFormat('uk-UA', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
export const formatQuantity = (value?: number | null) => value == null ? '—' : format.format(value);
export const formatMoney = (value?: number | null) => value == null ? '—' : money.format(value);
