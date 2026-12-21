import type { EvaluateResult, EvaluateResultKey } from '@/type';

type Metric = Exclude<EvaluateResultKey, 'foodNumList'>;
type Average = { score: number; pureMint?: { score: number } };
export type EvaluationAverage = {
  byName: Record<string, Average>;
  best?: { name: string; score: number };
};

export function averageScore(scores: number[], geometric: boolean) {
  return geometric
    ? Math.pow(scores.reduce((product, score) => product * score, 1), 1 / scores.length)
    : scores.reduce((sum, score) => sum + score, 0) / scores.length;
}

// 進化先をレベルごとに切り替えず、同じ進化先の厳選度を集計してから比較する。
export function evaluationAverage(
  result: EvaluateResult | undefined,
  levels: number[],
  metric: Metric,
  geometric: boolean,
): EvaluationAverage {
  const summary: EvaluationAverage = { byName: {} };
  if (!result) return summary;

  for (const name of Object.keys(result.max ?? {})) {
    if (name === 'best') continue;
    const scores: number[] = [];
    const mintScores: number[] = [];
    for (const lv of levels) {
      const item = result[lv]?.[name]?.[metric];
      if (!Number.isFinite(item?.score)) continue;
      scores.push(item.score);
      if (item.pureMint && Number.isFinite(item.pureMint.score)) mintScores.push(item.pureMint.score);
    }
    if (!scores.length) continue;
    const average: Average = { score: averageScore(scores, geometric) };
    if (mintScores.length === scores.length) average.pureMint = { score: averageScore(mintScores, geometric) };
    summary.byName[name] = average;
    const score = average.pureMint?.score ?? average.score;
    if (!summary.best || score > summary.best.score) summary.best = { name, score };
  }
  return summary;
}
