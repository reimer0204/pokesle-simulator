import { computed, watch } from 'vue';
import { candyColumnKeys, hasCandyColumns, setBoxColumnGroupVisible } from './box-column-settings';
import {
  getSelectedBoxDisplayPreset,
  normalizeMintCalculation,
  type BoxDisplayPresets,
} from './box-display-presets';

// 既存の表示設定・倍率を編集する入口とも、選択中プリセットの値を共有する。
export function useBoxDisplayPresets(config: any) {
  const state = computed<BoxDisplayPresets>(() => config.pokemonList.displayPresets);
  const selected = computed(() => getSelectedBoxDisplayPreset(state.value));
  const settings = computed(() => selected.value.settings);
  let applying = false;
  watch(
    settings,
    (value) => {
      applying = true;
      try {
        config.pokemonList.candy = hasCandyColumns(value.columns);
        config.pokemonList.cleaning.shinyLock = value.shinyLock;
        config.pokemonList.cleaning.mintCalculation = value.mintCalculation;
        config.pokemonList.candyBoostIncludeNormal = value.candyBoostIncludeNormal;
        config.candy.boostMultiply = value.boostMultiply;
        config.candy.boostShard = value.boostShard;
      } finally {
        applying = false;
      }
    },
    { deep: true, immediate: true, flush: 'sync' },
  );
  watch(
    () => [
      config.pokemonList.candy,
      config.pokemonList.cleaning.shinyLock,
      config.pokemonList.cleaning.mintCalculation,
      config.pokemonList.candyBoostIncludeNormal,
      config.candy.boostMultiply,
      config.candy.boostShard,
    ],
    () => {
      if (applying) return;
      if (config.pokemonList.candy !== hasCandyColumns(settings.value.columns)) {
        setBoxColumnGroupVisible(
          settings.value.columns,
          'candy',
          config.pokemonList.candy,
          candyColumnKeys.map((key) => ({ key })),
        );
      }
      Object.assign(settings.value, {
        candy: config.pokemonList.candy,
        shinyLock: config.pokemonList.cleaning.shinyLock,
        mintCalculation: normalizeMintCalculation(config.pokemonList.cleaning.mintCalculation),
        candyBoostIncludeNormal: config.pokemonList.candyBoostIncludeNormal,
        boostMultiply: config.candy.boostMultiply,
        boostShard: config.candy.boostShard,
      });
    },
    { flush: 'sync' },
  );
  return { state, selected, settings };
}
