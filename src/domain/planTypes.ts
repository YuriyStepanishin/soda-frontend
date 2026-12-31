export type Metric =
  | 'grn'
  | 'kg'
  | 'pcs'
  | 'tt'
  | 'tt_from_x'
  | 'tt_from_kg'
  | 'tt_from_pcs'
  | 'tt_from_sku'
  | 'total_sku';
export type Plan = {
  id: string;
  label: string;
  scope: string;
  bonusMode: 'kpi' | 'percent';
  bonus: number | null;
  metric: Metric;
  threshold: number;
  brand: string;
  displayOrder: number;
  agentPlans: Record<string, number>;
};
export type Agent = {
  code: string | null;
  title: string | null;
  name: string;
  department: string;
};
export type Fact = Pick<Plan, 'id' | 'label' | 'metric' | 'scope' | 'bonusMode'> & {
  target: number;
  actual: number | null;
  bonus?: number | null;
  revenue?: number | null;
};
export type Report = {
  options: Agent[];
  selected: string;
  facts: Fact[];
  latest: string | null;
  turnover: number | null;
  rate: number | null;
  financial: boolean;
};
