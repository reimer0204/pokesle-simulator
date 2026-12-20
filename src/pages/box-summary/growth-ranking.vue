<script setup lang="ts">
import { useGrowth, type GrowthProps } from '@/models/simulation/use-growth';
import config from '@/models/config';
import Exp from '@/data/exp';
const props = defineProps<GrowthProps>();
const {
  busy,
  progress,
  message,
  stop,
  prepare,
  compare,
  limit,
  threshold,
  checklist,
  evolve,
  individual,
  levels,
  candidates,
  rated,
  targets,
  selected,
  applyFilter,
  plans,
  ranking,
  sort,
  attainable,
  results,
} = useGrowth(props);
onMounted(prepare);
const num = new Intl.NumberFormat('ja-JP', { maximumFractionDigits: 0 }).format;
const pct = (v: number) => (v * 100).toFixed(2) + '%';
const signed = (v: number) => (v > 0 ? '+' : '') + pct(v);
const toggle = (arr: number[], n: number) =>
  arr.includes(n) ? arr.filter((v) => v !== n) : [...arr, n];
const sorts = [
  '育成価値',
  '平均改善率',
  '弱点改善率',
  '育成後採用率',
  '新規採用率',
  'アメ100個あたり',
  'かけら10万個あたり',
];
</script>

<template>
  <section class="growth">
    <p>
      1匹ずつ仮想育成し、全{{
        num(analysis.baseline.length)
      }}条件でチームの変化を比較します。ボックスや所持アメは変更しません。
    </p>
    <div v-if="candidates.length" class="settings">
      <div class="controls">
        <label
          >現在Lv
          <InputNumber v-model="limit" :disabled="busy" min="1" :max="Exp.list.length + 1" />
          未満</label
        >
        <template v-if="rated">
          <label
            >厳選度
            <InputNumber v-model="threshold" :disabled="busy" min="0" max="100" /> %以上</label
          >
          <InputCheckbox v-model="checklist" :disabled="busy"
            >チェックリスト該当も含める</InputCheckbox
          >
        </template>
        <FormButton :disabled="busy" @click="applyFilter">条件で選び直す</FormButton>
      </div>
      <div v-if="!rated">
        厳選基準がないため、現在Lvの条件だけで選んでいます。下の一覧から個別に変更できます。
      </div>
      <div v-else>厳選度は総合・とくいのうち高い方の最大値を使用します。</div>
      <details>
        <summary>対象を個別に選ぶ（{{ selected.length }} / {{ targets.length }}匹）</summary>
        <div class="controls">
          <FormButton :disabled="busy" @click="selected = targets.map((c) => c.p.index)"
            >全選択</FormButton
          >
          <FormButton :disabled="busy" @click="selected = []">全解除</FormButton>
        </div>
        <div class="choices">
          <InputCheckbox
            v-for="c in targets"
            :key="c.p.index"
            :disabled="busy"
            :model-value="selected.includes(c.p.index)"
            @update:model-value="selected = toggle(selected, c.p.index)"
          >
            #{{ c.p.index + 1 }} {{ c.p.name }} Lv{{ c.p.lv }}
            {{ c.rating != null ? pct(c.rating) : '' }} {{ c.hit ? '（該当）' : '' }}
          </InputCheckbox>
        </div>
      </details>
      <div class="controls">
        育成先
        <InputCheckbox
          v-for="lv in [30, 50, 60]"
          :key="lv"
          :disabled="busy"
          :model-value="levels.includes(lv)"
          @update:model-value="levels = toggle(levels, lv)"
          >Lv{{ lv }}</InputCheckbox
        >
        <InputCheckbox v-model="individual" :disabled="busy">ボックスの目標Lv</InputCheckbox>
        <InputCheckbox v-model="evolve" :disabled="busy">進化を仮定</InputCheckbox>
      </div>
      <div v-if="evolve">
        指定Lvで進化できる分岐を個別に比較します。進化用の道具と睡眠条件は満たすものとします。
      </div>
      <div class="controls">
        <b>{{ selected.length }}匹・{{ plans.length }}通り</b>
        <FormButton v-if="!busy" class="execute" :disabled="!plans.length" @click="compare"
          >育成候補を比較</FormButton
        >
        <span v-if="!plans.length">育成対象と現在Lvより高い育成先を選んでください。</span>
      </div>
    </div>
    <div class="controls" role="status">
      {{ message }}
      <template v-if="busy">
        <progress v-if="candidates.length" :value="progress" max="1"></progress>
        <FormButton @click="stop">中止</FormButton>
      </template>
      <FormButton v-else-if="!candidates.length" @click="prepare">候補を読み込む</FormButton>
    </div>
    <template v-if="results.length">
      <div class="controls">
        <label
          >並び順
          <InputSelect v-model="sort"
            ><option v-for="key in sorts" :key="key">{{ key }}</option></InputSelect
          ></label
        >
        <InputCheckbox v-model="attainable">所持アメで到達可能な候補のみ</InputCheckbox>
        {{ ranking.length }}件
      </div>
      <p>
        育成価値は平均改善率40%と下位20%の改善率60%を合成した値です。採用率は同じ仲間で育成前も再評価した比較用の数値です。
      </p>
      <p>
        全量ブースト時（EXP×{{ config.candy.boostMultiply }}、かけら×{{
          config.candy.boostShard
        }}）の費用を表示します。不足数には進化分を含みます。
      </p>
      <div class="scroll">
        <DesignTable>
          <thead>
            <tr>
              <th>個体・育成先</th>
              <th>育成価値</th>
              <th>採用率（前 → 後）</th>
              <th>平均改善率</th>
              <th>弱点改善率</th>
              <th>新規採用率</th>
              <th>ブーストアメ</th>
              <th>ゆめのかけら</th>
              <th>通常アメ</th>
              <th>進化アメ</th>
              <th>所持</th>
              <th>不足</th>
              <th>アメ100個あたり</th>
              <th>かけら10万個あたり</th>
              <th>最も伸びた条件（先頭順）</th>
            </tr>
          </thead>
          <tbody>
            <tr
              v-for="{ p, plan, report: r, cost, efficiency, shardEfficiency } in ranking"
              :key="[p.index, plan.name, plan.lv].join('/')"
            >
              <td>
                #{{ p.index + 1 }} {{ p.name }} Lv{{ p.lv }} →
                {{ p.name !== plan.name ? plan.name : '' }} Lv{{ plan.lv }}
              </td>
              <td>
                <b>{{ signed(r.value) }}</b>
              </td>
              <td>{{ pct(r.usage) }} → {{ pct(r.trainedUsage) }}</td>
              <td>{{ signed(r.average) }}</td>
              <td>{{ signed(r.weak) }}</td>
              <td>{{ pct(r.added) }}</td>
              <td>{{ num(cost.boost) }}</td>
              <td>{{ num(cost.shard) }}</td>
              <td>{{ num(cost.normal) }}</td>
              <td>{{ num(cost.evolutionCandy) }}</td>
              <td>{{ num(cost.held) }}</td>
              <td :class="{ short: cost.shortage > 0 }">{{ num(cost.shortage) }}</td>
              <td>{{ signed(efficiency) }}</td>
              <td>{{ signed(shardEfficiency) }}</td>
              <td>{{ r.best }}</td>
            </tr>
          </tbody>
        </DesignTable>
      </div>
    </template>
  </section>
</template>

<style scoped lang="scss">
.growth {
  display: grid;
  gap: 10px;
  grid-template-columns: minmax(0, 1fr);
  margin-top: 10px;
}
p {
  margin: 0;
}
.settings {
  display: grid;
  gap: 10px;
  padding: 10px;
  border: 1px solid var(--color-line);
  border-radius: 6px;
  background: var(--color-surface);
}
.controls {
  display: flex;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
}
input {
  width: 5em;
}
summary {
  cursor: pointer;
  color: var(--color-primary-strong);
  font-weight: bold;
}
details .controls {
  margin: 8px 0;
}
.choices {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(min(260px, 100%), 1fr));
  gap: 6px;
  max-height: 35vh;
  overflow: auto;
}
.scroll {
  overflow: auto;
  max-height: 60vh;
}
table {
  white-space: nowrap;
  text-align: right;
  width: 100%;
}
thead {
  position: sticky;
  top: 0;
  z-index: 2;
}
td:first-child,
th:first-child {
  position: sticky;
  left: 0;
  text-align: left;
  max-width: 42vw;
  white-space: normal;
  z-index: 1;
}
td:first-child {
  background: var(--color-surface);
}
.short {
  color: var(--color-danger-strong);
  font-weight: bold;
}
</style>
