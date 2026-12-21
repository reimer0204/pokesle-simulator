<script lang="ts" setup>
import type { SimulatedPokemon } from '../../../type.ts';
import config from '@/models/config.ts';
import Popup from '@/models/popup/popup.ts';
import EvaluateTableDetailPopup from '@/components/evaluate-table-detail-popup.vue';
import Pokemon from '@/data/pokemon.ts';
import { computed } from 'vue';
import type { EvaluateResultKey } from '../../../type';
import type { EvaluationAverage } from '@/models/pokemon-box/evaluation-average';

const props = defineProps<{
  pokemon: SimulatedPokemon,
  lv: number | string,
  type?: Exclude<EvaluateResultKey, 'foodNumList'>,
  average?: EvaluationAverage,
  field?: 'score' | 'value',
}>()
const type = computed(() => props.type ?? 'energy')
const score = computed<'score' | 'value'>(() => props.field ?? 'score')
const levelResult = computed(() => props.pokemon.evaluateResult?.[props.lv])
const bestName = computed(() => props.average?.best?.name ?? levelResult.value?.best?.[type.value]?.name)

// 厳選詳細ポップアップを表示
function showSelectDetail(pokemon: SimulatedPokemon, after: string, lv: number) {
  Popup.show(EvaluateTableDetailPopup, {
    name: after,
    lv,
    foodIndexList: pokemon.box!.foodList.map(f => Math.max(pokemon.base.foodList.findIndex(f2 => f2.name == f)), 0),
    subSkillList: pokemon.box!.subSkillList,
    nature: pokemon.nature,
  })
}

// bestは集約値なので除外し、せいかく等で絞られた実際の計算対象を参照する。
const evaluatedAfterList = computed(() => {
  return Object.keys(props.average?.byName ?? levelResult.value ?? {}).filter(after => after !== 'best');
})
const afterList = computed(() => {
  return config.pokemonList.selectDetail
    ? (evaluatedAfterList.value.length ? evaluatedAfterList.value : props.pokemon.base.afterList)
    : [bestName.value];
})
const resultList = computed(() => {
  return afterList.value.map(after => {
    const item = after ? levelResult.value?.[after]?.[type.value] : undefined;
    const average = after ? props.average?.byName[after] : undefined;
    const originalValue = average?.score ?? item?.[score.value];
    const mintValue = average?.pureMint?.score ?? item?.pureMint?.[score.value];
    const value = mintValue ?? originalValue;
    const diff = mintValue != null && originalValue != null ? mintValue - originalValue : undefined;

    const result = formatResult(value);
    const originalResult = diff != null ? formatResult(originalValue) : null;

    return {
      after,
      isBest: afterList.value.length > 1 && bestName.value === after,
      result,
      originalResult,
      diff,
    }
  })
})

function formatResult(value: number | null | undefined) {
  if (value == null) return null;
  if (score.value == 'score') return `${(value * 100).toFixed(1)}%`;
  if (type.value != 'energy') return value.toFixed(1);
  return Math.round(value).toLocaleString();
}

const hasMintDiff = computed(() => resultList.value.some(item => item.diff != null));
const columnWidth = computed(() => config.pokemonList.selectDetail
  ? (hasMintDiff.value ? '150px' : '100px')
  : '6em'
);

const numWidth = computed(() => type.value == 'energy' && score.value == 'value' ? 50 : 50)

</script>

<template>
  <div class="flex-column gap-5px" :style="{ width: columnWidth }">
    <div
      v-for="{ after, isBest, result, originalResult, diff } in resultList"
      :class="{
        'fw-b': isBest,
        'flex-row-end-center': config.pokemonList.selectDetail,
        'flex-column-start-end': !config.pokemonList.selectDetail,
      }"
    >
      <!-- 実際に計算された進化先が複数ある場合だけ名前を表示する。 -->
      <div v-if="evaluatedAfterList.length > 1 && after && Pokemon.map[after]" style="font-size: 70%;">
        <NameLabel :pokemon="{ base: Pokemon.map[after] }" memoHidden />
      </div>
      <!-- パーセント値だけ親の80%指定を打ち消し、通常セルと同じ文字サイズにする。 -->
      <div
        class="text-align-right"
        :style="{ width: `${numWidth}px` }"
      >
        <template v-if="result == null">-</template>
        <div v-else-if="typeof props.lv === 'number' && after" class="link" @click="showSelectDetail(props.pokemon, after, props.lv)">{{ result }}</div>
        <template v-else>{{ result }}</template>
      </div>
      <div
        v-if="diff != null"
        class="diff flex-row-end-center gap-3px"
        :class="{ plus: diff > 0, minus: diff < 0 }"
      >
        <small v-if="originalResult != null" class="original">{{ originalResult }}</small>
        <span>
          <template v-if="score == 'score'"     >{{ `${(diff > 0 ? '+' : '')}${(diff * 100).toFixed(1)}%` }}</template>
          <template v-else-if="type != 'energy'">{{ `${(diff > 0 ? '+' : '')}${diff.toFixed(1)}` }}</template>
          <template v-else                      >{{ `${(diff > 0 ? '+' : '')}` + Math.round(diff).toLocaleString() }}</template>
        </span>
      </div>
    </div>
  </div>
</template>

<style lang="scss" scoped>
.link {
  color: #04C;
  text-decoration: underline;
  // border-bottom: 1px #04C solid;
  cursor: pointer;

  &:hover {
    background-color: #0481;
  }
}

.diff {
  white-space: nowrap;

  .original {
    color: var(--color-muted);
    font-size: 80%;
    font-weight: normal;
  }

  &.plus {
    color: red;
  }
  &.minus {
    color: blue;
  }
}
</style>
