import type { SimulatedPokemon } from '@/type';

type MintDisplayPokemon = Pick<SimulatedPokemon, 'box' | 'evaluateResult' | 'hitCheckList'>;
const metricKeys = ['energy', 'specialty'] as const;

// 同一個体が進化先・いつ育等で複数行になっても、各レベル・分野の最良値を比較する。
export function getMintImprovedBoxIndexSet(pokemonList: readonly MintDisplayPokemon[]) {
  const beforeMap = new Map<number, Map<string, number>>();
  const afterMap = new Map<number, Map<string, number>>();
  for (const pokemon of pokemonList) {
    const index = pokemon.box?.index;
    if (index == null) continue;
    const map = pokemon.box?.useMint ? afterMap : beforeMap;
    const scores = map.get(index) ?? new Map<string, number>();
    map.set(index, scores);
    for (const [lv, afterList] of Object.entries(pokemon.evaluateResult ?? {})) {
      for (const [name, result] of Object.entries(afterList)) {
        // bestはまっしろミント表示で上書きされるため、各進化先の元のscoreを参照する。
        if (name === 'best') continue;
        for (const metric of metricKeys) {
          const score = result[metric]?.score;
          if (typeof score !== 'number' || !Number.isFinite(score)) continue;
          const key = `${lv}:${metric}`;
          scores.set(key, Math.max(scores.get(key) ?? -Infinity, score));
        }
      }
    }
  }
  const improved = new Set<number>();
  for (const [index, scores] of afterMap) {
    const before = beforeMap.get(index);
    if (!before) continue;
    for (const [key, score] of scores) {
      const original = before.get(key);
      if (original != null && score > original) {
        improved.add(index);
        break;
      }
    }
  }
  return improved;
}

export function filterMintPokemonList<T extends MintDisplayPokemon>(
  pokemonList: T[],
  mode: number,
  improved: ReadonlySet<number>,
) {
  if (mode === 2) return pokemonList;
  return pokemonList.filter((pokemon) => {
    if (!pokemon.box?.useMint) return true;
    if (mode === 0 || !improved.has(pokemon.box.index)) return false;
    return mode !== 1 || !!pokemon.hitCheckList?.length;
  });
}
