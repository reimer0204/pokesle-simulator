import type { PokemonType } from '@/type';
import Nature from '../../data/nature';

// 補正なしの5性格は通常まとめて計算するが、この2種は固有の性格1種類だけを使う。
export function getEvaluateNatureList(pokemon: PokemonType) {
  if (pokemon.no === 151) return [Nature.map['きまぐれ']];
  if (pokemon.no === 491) return [Nature.map['てれや']];
  return [...Nature.list.filter((nature) => nature.good != null), null];
}

export function getSpecialPokemonSettingName(pokemon: PokemonType) {
  return pokemon.no === 151 ? 'ミュウ' : pokemon.name;
}

// 未設定・旧設定では各枠の先頭を使う。任意枠のnullは詰めずに保持する。
export function getSpecialPokemonFoodList(pokemon: PokemonType, evaluateConfig: any) {
  if (!pokemon.kaihou) return null;
  const selected = evaluateConfig.specialPokemonFoodList?.[getSpecialPokemonSettingName(pokemon)];
  return [0, 1, 2].map((index) => {
    if (index > 0 && selected?.[index] === null) return null;
    const candidates = pokemon.foodList.filter((food) => food.numList[index] != null);
    return candidates.find((food) => food.name === selected?.[index])?.name ?? candidates[0].name;
  });
}

export function getEvaluateFoodIndexList(pokemon: PokemonType, foodList: (string | null)[]) {
  // xは未選択枠。例えば0x7は2枠目を空けた3枠構成を表す。
  return foodList.map((food) =>
    food == null && pokemon.kaihou ? 'x' : pokemon.foodNameList.findIndex((name) => name === food),
  );
}
