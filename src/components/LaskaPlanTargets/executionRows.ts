import { earnedKpiBonus, remainingKpiBonus } from '../../utils/kpiBonus.ts';
import type { Fact } from '../../domain/planTypes';

const completionRatio = (fact?: Fact) => !fact || fact.target <= 0 || fact.actual == null ? null : fact.actual / fact.target;
export const remainingTarget = (fact?: Fact) => !fact || fact.actual == null ? null : Math.max(0, fact.target - fact.actual);

export function buildExecutionRows(facts: Fact[]) {
  const used = new Set<string>();
  const paired = new Map<string, Fact>();
  for (const fact of facts) {
    if (!fact.scope || fact.metric.startsWith('tt')) continue;
    const scope = fact.scope;
    const matches = facts.filter(a => a.scope === scope && a.metric === 'tt' && !used.has(a.id));
    if (matches.length === 1 && !matches[0].bonus) {
      used.add(matches[0].id);
      paired.set(fact.id, matches[0]);
    }
  }
  return facts.filter(fact => !used.has(fact.id)).map(fact => {
    const isDumplingTask = fact.scope === 'LIMO · 4 види вареників' && fact.metric === 'tt';
    const coverageFact = isDumplingTask ? fact : paired.get(fact.id);
    const progress = completionRatio(fact);
    const coverage = completionRatio(coverageFact);
    const percentMode = fact.bonusMode === 'percent';
    const remainingBonus = !isDumplingTask && !percentMode && coverageFact
      ? remainingKpiBonus(fact.bonus, progress, coverageFact.target, remainingTarget(coverageFact)) : null;
    const earned = percentMode
      ? fact.revenue == null || fact.bonus == null ? null : fact.revenue * fact.bonus / 100
      : earnedKpiBonus(fact.bonus, progress, coverageFact ? coverage : 1);
    return { fact, isDumplingTask, coverageFact, progress, coverage, remainingBonus, earned };
  });
}
