export interface TeamScoreWeights {
  energy: number;
  cooking: number;
  shard: number;
  candy: number;
}

export function calculateTeamScore(
  weights: TeamScoreWeights,
  nonCookingEnergy: number,
  cookingEnergy: number,
  fieldBonus: number,
  extraShards: number,
  skillCandy: number,
  remainFoodEnergy = 0,
) {
  const cookingScore = (cookingEnergy + remainFoodEnergy) * weights.cooking;
  return (
    ((nonCookingEnergy * weights.energy + cookingScore) * (100 + fieldBonus)) / 100 +
    extraShards * weights.shard +
    skillCandy * weights.candy
  );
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
  const base = energy * (day == null ? 4 : 7 - day) * shardPerEnergy;
  const today = day == null ? base : (dailyEnergy * day + energy) * shardPerEnergy;
  const todayShard = today * eventRate;
  const todayResearchExp = rankMax ? today * 0.5 : 0;
  return {
    base,
    energyShard: base * eventRate,
    researchExp: rankMax ? base * 0.5 : 0,
    todayShard,
    todayResearchExp,
    bonusShard:
      todayShard * shardBonusCount * 0.06 + todayResearchExp * researchExpBonusCount * 0.09,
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
