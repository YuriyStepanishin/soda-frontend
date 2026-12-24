export type Metric = 'amount' | 'weight' | 'quantity' | 'stores';
export type Sale = { id: string; label: string } & Record<Metric, number>;

export function classify(rows: Sale[], metric: Metric) {
  const values = rows.map(({ id, label, ...metrics }) => {
    const value = Math.round(Number(metrics[metric]) * 100);
    if (!Number.isSafeInteger(value)) throw new Error('Некоректний показник');
    return { id, label, value };
  });
  const positive = values.filter(row => row.value > 0)
    .sort((a,b) => b.value - a.value || a.label.localeCompare(b.label, 'uk'));
  const total = positive.reduce((sum,row) => sum + row.value, 0);
  const net = values.reduce((sum,row) => sum + row.value, 0);
  const groups = ['A','B','C'].map(letter => ({ letter, count: 0, value: 0 }));
  let cumulative = 0;
  const ranked = positive.map(row => {
    const group = groups[cumulative * 100 < total * 80 ? 0 : cumulative * 100 < total * 95 ? 1 : 2];
    group.count++;
    group.value += row.value;
    cumulative += row.value;
    return { ...row, letter: group.letter, cumulative };
  });
  return { ranked, groups, total, net, excluded: values.length - positive.length };
}
