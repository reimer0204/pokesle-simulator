import type { Analysis, Row } from './strength';

export type GrowthCondition = Pick<Row, 'berries' | 'meal' | 'teams' | 'without'>;

// 同じ条件を二度数えず、重点分析済みの条件では再探索した編成を起点にする。
export function growthConditions(analysis: Analysis) {
  const key = (r: Row) => r.berries.join('/') + ':' + r.meal;
  const detailed = new Map(analysis.detailed.map((row) => [key(row), row]));
  return analysis.baseline.map((row) => {
    const focus = detailed.get(key(row));
    return {
      berries: row.berries,
      meal: row.meal,
      teams: focus?.teams ?? row.teams.slice(0, 1),
      without: (focus ?? row).without,
    };
  });
}

export function improvement(before: number, after: number) {
  return before > 0 ? (after - before) / before : 0;
}

export function growthReport(batches: Float64Array[], conditions: GrowthCondition[]) {
  const before: number[] = [],
    after: number[] = [];
  let wins = 0,
    trainedWins = 0,
    added = 0,
    total = 0,
    trainedTotal = 0;
  let bestIndex = -1,
    maxGain = 0;
  for (const batch of batches) {
    for (let i = 0; i < batch.length; i += 4) {
      const old = batch[i],
        next = batch[i + 1];
      if (!Number.isFinite(old) || !Number.isFinite(next))
        throw new Error('育成前後の編成を比較できませんでした。');
      if (next - old > maxGain) {
        bestIndex = before.length;
        maxGain = next - old;
      }
      before.push(old);
      after.push(next);
      total += old;
      trainedTotal += next;
      wins += batch[i + 2];
      trainedWins += batch[i + 3];
      if (!batch[i + 2] && batch[i + 3]) added++;
    }
  }
  const n = conditions.length;
  if (!n || n !== before.length) throw new Error('分析条件数が一致しません。');
  const low = (scores: number[]) =>
    scores
      .sort((a, b) => a - b)
      .slice(0, Math.ceil(n / 5))
      .reduce((a, b) => a + b, 0);
  const average = improvement(total, trainedTotal);
  const weak = improvement(low(before), low(after));
  const best = conditions[bestIndex];
  return {
    average,
    weak,
    value: average * 0.4 + weak * 0.6,
    usage: wins / n,
    trainedUsage: trainedWins / n,
    added: added / n,
    maxGain,
    best: best ? best.berries.join('・') + ' / ' + best.meal : '–',
  };
}
