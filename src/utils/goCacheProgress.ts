export type CachePhase = 'check' | 'pack' | 'prepare' | 'history' | 'verify';

export type CacheProgress = {
  status: 'busy' | 'done' | 'partial';
  percent: number;
  label: string;
  completed?: number;
  total?: number;
};

/** Logical stages, not estimated download time/bytes. The active stage
 * advances only by actual completed units; 100 is reserved for verification. */
export function cacheProgressPercent(phase: CachePhase, withPack: boolean, completed=0, total=0): number {
  const phases: CachePhase[]=withPack
    ? ['check','pack','prepare','history','verify']
    : ['check','prepare','history','verify'];
  const fraction=total>0 ? Math.max(0,Math.min(1,completed/total)) : 0;
  return Math.max(0,Math.min(99,Math.floor(100*(Math.max(0,phases.indexOf(phase))+fraction)/phases.length)));
}
