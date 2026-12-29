// Keep displayed achievement uncapped; only the financial multiplier is limited.
const capKpiRatio = (ratio: number) => Math.min(1, ratio);

export function earnedKpiBonus(
  rate: number | null | undefined,
  achievement: number | null,
  coverage: number | null = 1,
): number | null {
  if (rate == null || achievement == null || coverage == null) return null;
  return rate * capKpiRatio(achievement) * capKpiRatio(coverage);
}

export function remainingKpiBonus(
  rate: number | null | undefined,
  achievement: number | null,
  plannedOutlets: number,
  remainingOutlets: number | null,
): number | null {
  if (rate == null || achievement == null || plannedOutlets <= 0 || remainingOutlets == null) return null;
  return rate * capKpiRatio(achievement) / plannedOutlets * remainingOutlets;
}
