import type { SimulatedPokemon } from '../../type';

// 通常発動を基準に毎回計算し直し、追加発動スキル同士の連鎖を期待値で近似する。
export function calcAdditionalSkillPerDay(
  pokemonList: SimulatedPokemon[],
  baseSkillPerDayMap: Map<SimulatedPokemon, number>,
  skillRate: Record<string, number>,
): Map<SimulatedPokemon, number> {
  const sources = pokemonList.flatMap((executor) =>
    executor.skillWeightList.flatMap(({ skill, weight, skillLv }) => {
      const level = Math.min(skillLv ?? executor.fixedSkillLv, skill.effect.length) - 1;
      const trials = skill.reactivateTrials?.[level];
      return trials ? [{ executor, trials, weight: weight * (skillRate[skill.name] ?? 1) }] : [];
    }),
  );
  let totalSkillPerDayMap = new Map(baseSkillPerDayMap);
  for (let iteration = 0; iteration < 10 && sources.length; iteration++) {
    const nextTotalSkillPerDayMap = new Map(baseSkillPerDayMap);
    for (const { executor, trials, weight } of sources) {
      for (const target of pokemonList) {
        if (executor == target) continue;
        const targetSelectRate = 1 / (pokemonList.length - 1);
        const reactivateRate = 1 - (1 - target.skillRate) ** trials;
        nextTotalSkillPerDayMap.set(
          target,
          (nextTotalSkillPerDayMap.get(target) ?? 0) +
            (totalSkillPerDayMap.get(executor) ?? 0) * weight * targetSelectRate * reactivateRate,
        );
      }
    }
    const difference = Math.max(
      ...pokemonList.map((pokemon) =>
        Math.abs(
          (nextTotalSkillPerDayMap.get(pokemon) ?? 0) - (totalSkillPerDayMap.get(pokemon) ?? 0),
        ),
      ),
    );
    totalSkillPerDayMap = nextTotalSkillPerDayMap;
    if (difference < 1e-6) break;
  }
  return new Map(
    pokemonList.map((pokemon) => [
      pokemon,
      (totalSkillPerDayMap.get(pokemon) ?? 0) - (baseSkillPerDayMap.get(pokemon) ?? 0),
    ]),
  );
}
