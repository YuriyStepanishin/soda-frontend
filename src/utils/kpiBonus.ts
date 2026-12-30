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

/** A full-plan percentage reward is zero until the exact target is reached. */
export function earnedTurnoverBonus(
  revenue: number | null | undefined,
  rate: number | null | undefined,
  achievement: number | null,
  requiresFullPlan = false,
): number | null {
  if (rate == null || revenue == null) return null;
  if (requiresFullPlan) {
    if (achievement == null) return null;
    if (achievement < 1) return 0;
  }
  return revenue * rate / 100;
}
