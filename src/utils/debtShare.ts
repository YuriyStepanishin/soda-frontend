const percent = new Intl.NumberFormat('uk-UA', {
  style: 'percent',
  minimumFractionDigits: 1,
  maximumFractionDigits: 1,
});

/** Display the share of gross debt in the same selected scope. */
export function formatDebtShare(amount: number, debt: number): string {
  if (!Number.isFinite(debt) || debt <= 0 || !Number.isFinite(amount) || amount < 0) return '—';
  return percent.format(amount / debt).replace(/\s/g, '');
}
