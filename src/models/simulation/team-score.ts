export interface TeamScoreWeights {
  energy: number;
  cooking: number;
  shard: number;
  candy: number;
}

function dayMultiplier(day: number | null | undefined) {
  return day == null ? 4 : 7 - day;
}

// 全候補共通の換算率。編成で変わるサブスキルとスキルは分母に含めない。
export function teamShardRate(
  day: number | null | undefined,
  shardPerEnergy: number,
  eventRate: number,
  rankMax: boolean,
) {
  return dayMultiplier(day) * shardPerEnergy * (eventRate + (rankMax ? 0.5 : 0));
}

export function calculateTeamScore(
  weights: TeamScoreWeights,
  nonCookingEnergy: number,
  cookingEnergy: number,
  fieldBonus: number,
  totalShards: number,
  skillCandy: number,
  rate: number,
  remainFoodEnergy = 0,
) {
  const cookingScore = (cookingEnergy + remainFoodEnergy) * weights.cooking;
  const candyScore = skillCandy * weights.candy;
  const energyScore =
    ((nonCookingEnergy * weights.energy + cookingScore) * (100 + fieldBonus)) / 100 +
    candyScore;
  // リサーチ報酬がゼロでも、スキルで得たかけらは比較できるようにする。
  const shardToEnergy = rate > 0 ? 1 / rate : 1;
  const score = energyScore * (1 - weights.shard) + totalShards * shardToEnergy * weights.shard;
  return { score, energyScore, candyScore, totalShards, shardToEnergy };
}

export function calculateCandidateScore(
  weights: TeamScoreWeights,
  nonCookingEnergy: number,
  cookingEnergy: number,
  fieldBonus: number,
  extraShards: number,
  skillCandy: number,
  rate: number,
) {
  const energy = (nonCookingEnergy + cookingEnergy) * (1 + fieldBonus / 100);
  return calculateTeamScore(
    weights, nonCookingEnergy, cookingEnergy, fieldBonus, energy * rate + extraShards, skillCandy, rate,
  ).score;
}

export function calculateTeamResearch(
  energy: number,
  day: number | null | undefined,
  dailyEnergy: number,
  shardPerEnergy: number,
  eventRate: number,
  rankMax: boolean,
  shardBonusCount: number,
  researchExpBonusCount: number,
) {
  // 期間中のリサーチ報酬と、今回の編成でボーナスが付く日の報酬を分ける。
  const base = energy * dayMultiplier(day) * shardPerEnergy;
  const today = day == null ? base : (dailyEnergy * day + energy) * shardPerEnergy;
  const todayShard = today * eventRate;
  const todayResearchExp = rankMax ? today * 0.5 : 0;
  const shardBonus = todayShard * shardBonusCount * 0.06;
  const researchExpBonus = todayResearchExp * researchExpBonusCount * 0.09;
  return {
    base,
    energyShard: base * eventRate,
    researchExp: rankMax ? base * 0.5 : 0,
    todayShard,
    todayResearchExp,
    shardBonus,
    researchExpBonus,
    bonusShard: shardBonus + researchExpBonus,
  };
}

// 同じWorkerを使う食材構成検討では、従来のリサーチ報酬比による評価を維持する。
export function calculatePreparationScore(
  energy: number,
  research: ReturnType<typeof calculateTeamResearch>,
  skillShard: number,
  shardWeight: number,
) {
  const base = research.base + research.researchExp;
  const extra = research.energyShard - research.base + research.bonusShard + skillShard;
  return base > 0 ? energy * (1 + (extra / base) * (shardWeight / 100)) : energy;
}
