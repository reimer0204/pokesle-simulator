<script setup lang="ts">
import Field from '@/data/field';
import Berry from '@/data/berry';
import config from '@/models/config';
import { budgets, meals, mean, type Row } from '@/models/simulation/strength';
import { memberStats, stats } from '@/models/simulation/strength-report';
import { useStrengthAnalysis } from '@/models/simulation/use-strength-analysis';
import GrowthRanking from './growth-ranking.vue';

const {
  input,
  field,
  ex,
  precision,
  limit,
  selected,
  groups,
  count,
  box,
  result,
  running,
  status,
  progress,
  start,
  stop,
} = useStrengthAnalysis();
const options = (names: string[]) => names.map((label) => ({ value: label, label }));
const tabs = options(['総合', '重点分析', '育成候補', '個体別', '編成一覧']);
const showGrowth = ref(false);
const tab = ref('総合');
watch(tab, (value) => {
  if (value === '育成候補') showGrowth.value = true;
});
const types = computed(() => meals.filter((m) => selected.value.includes(m)));
const rows = computed(() =>
  (result.value?.baseline ?? [])
    .slice()
    .sort((a, b) => a.score - b.score || a.id.localeCompare(b.id)),
);
const overall = computed(() => stats(rows.value));
const byMeal = computed(() =>
  types.value.map((type) => stats(rows.value.filter((r) => r.meal === type))),
);
const berryStats = computed(() =>
  Berry.list
    .map((berry) => {
      const list = rows.value.filter((r) => r.berries.includes(berry.name));
      const matched = list.map(
        (r) => r.members.filter((i) => members.value[i].berry === berry.name).length,
      );
      return {
        ...stats(list),
        berry,
        match: mean(matched),
        zero: matched.filter((n) => !n).length,
        values: types.value.map((type) =>
          mean(list.filter((r) => r.meal === type).map((r) => r.score)),
        ),
      };
    })
    .filter((b) => b.count)
    .sort((a, b) => a.average - b.average),
);
const members = computed(() => memberStats(rows.value, box, types.value));
const sort = ref('採用率');
const memberRanking = computed(() => {
  function value(p: (typeof members.value)[number]) {
    if (sort.value === '候補率') return p.near;
    if (sort.value === '一致時') return p.match / (p.chances || 1);
    if (sort.value === '不一致時') return (p.wins - p.match) / (rows.value.length - p.chances || 1);
    if (sort.value === '下位20%') return p.weak;
    return p.wins;
  }
  return [...members.value].sort((a, b) => value(b) - value(a));
});
const focus = computed(
  () =>
    result.value?.focus.map((group) => {
      const list = result.value!.detailed.filter((r) => r.id === group.id);
      return {
        ...group,
        values: types.value.map((type) =>
          mean(list.filter((r) => r.meal === type).map((r) => r.score)),
        ),
        average: mean(list.map((r) => r.score)),
      };
    }) ?? [],
);
const format = new Intl.NumberFormat('ja-JP', { maximumFractionDigits: 0 }).format;
const percent = (n: number, total: number) => (total ? ((n / total) * 100).toFixed(1) + '%' : '–');
function heat(score: number) {
  const ratio = score / (overall.value.average || 1) - 1;
  const color = ratio < 0 ? 'danger' : 'mint';
  return {
    background:
      'color-mix(in srgb, var(--color-' +
      color +
      ') ' +
      Math.min(55, Math.abs(ratio) * 180) +
      '%, var(--color-surface))',
  };
}
const berryFilter = ref('');
const mealFilter = ref('');
const memberFilter = ref(-1);
const groupFilter = ref('');
const weakOnly = ref(false);
const page = ref(0);
const filtered = computed(() => {
  if (groupFilter.value) return result.value!.detailed.filter((r) => r.id === groupFilter.value);
  return rows.value.filter(
    (r, i) =>
      (!berryFilter.value || r.berries.includes(berryFilter.value)) &&
      (!mealFilter.value || r.meal === mealFilter.value) &&
      (memberFilter.value < 0 || r.members.includes(memberFilter.value)) &&
      (!weakOnly.value || i < Math.ceil(rows.value.length / 5)),
  );
});
watch(filtered, () => (page.value = 0));
watch(result, () => {
  showGrowth.value = false;
  tab.value = '総合';
  reset();
});
function reset() {
  berryFilter.value = '';
  mealFilter.value = '';
  memberFilter.value = -1;
  groupFilter.value = '';
  weakOnly.value = false;
}
function showTeams(berry = '', meal = '', index = -1, group = '') {
  reset();
  berryFilter.value = berry;
  mealFilter.value = meal;
  memberFilter.value = index;
  groupFilter.value = group;
  tab.value = '編成一覧';
}
function name(i: number) {
  return '#' + (i + 1) + ' ' + box[i].name + ' Lv' + box[i].lv;
}
function recipeText(row: Row) {
  return Object.entries(row.recipes)
    .map(([recipe, n]) => recipe + ' ×' + n)
    .join('、');
}
const weights = config.teamSimulation.scoreWeights;
</script>

<template>
  <div class="analysis">
    <ResultSummaryCard title="戦力分析" :summary="box.length + '匹'">
      <div class="panel">
        <div class="controls">
          <InputSelect v-model="field" aria-label="分析フィールド" :disabled="running">
            <option v-for="f in Field.list" :key="f.name" :value="f.name">{{ f.name }}</option>
          </InputSelect>
          <InputToggle
            v-if="Field.map[field].ex"
            v-model="ex"
            aria-label="EXボーナス"
            :disabled="running"
            :options="[
              { label: 'EXきのみ', value: 1 },
              { label: 'EX食材', value: 2 },
              { label: 'EXスキル', value: 3 },
            ]"
          />
          <InputCheckbox
            v-for="m in meals"
            :key="m"
            :model-value="selected.includes(m)"
            :disabled="running"
            @update:model-value="
              selected = selected.includes(m) ? selected.filter((x) => x !== m) : [...selected, m]
            "
            >{{ m }}</InputCheckbox
          >
        </div>
        <div class="controls">
          <InputToggle
            v-model="precision"
            :options="options(Object.keys(budgets))"
            :disabled="running"
            aria-label="分析精度"
          />
          <label
            >重点分析
            <InputSelect v-model.number="limit" :disabled="running">
              <option v-for="n in [10, 30, 50]" :key="n" :value="n">{{ n }}組まで</option>
            </InputSelect>
          </label>
          <b>全{{ format(groups.length) }}組・{{ format(count) }}条件</b>
          <FormButton v-if="running" @click="stop">中止</FormButton>
          <FormButton v-else class="execute" :disabled="box.length < 5 || !count" @click="start">{{
            result ? '再分析' : '分析開始'
          }}</FormButton>
        </div>
        <div>
          現在のボックス全員を対象に1週間を試算します。育成仮定・固定・除外・イベント・持ち込み食材は使用しません。
        </div>
        <div>
          チーム編成の配点　エナジー {{ format(weights.energy * 100) }}% ／ 料理
          {{ format(weights.cooking * 100) }}% ／ ゆめのかけら {{ format(weights.shard * 100) }}% ／ アメ
          {{ weights.candy }}
        </div>
        <div v-if="Field.map[field].ex">
          先頭のきのみで補正が変わるため、同じ3種類でも先頭ごとに別条件として計算します。
        </div>
        <b v-if="box.length < 5">ボックスにポケモンを5匹以上登録してください。</b>
        <b v-else-if="!count">料理を1種類以上選択してください。</b>
        <div role="status" v-if="status">
          {{ status }}
          <template v-if="running"
            ><progress :value="progress" max="1" /> {{ format(progress * 100) }}%</template
          >
        </div>
      </div>
    </ResultSummaryCard>
    <template v-if="result && !running">
      <div class="controls totals">
        <span
          >平均スコア <b>{{ format(overall.average) }}</b></span
        >
        <span
          >下位20%平均 <b>{{ format(overall.low) }}</b></span
        >
        <span
          >最低 <b>{{ format(overall.min) }}</b></span
        >
        <span
          >最高 <b>{{ format(overall.max) }}</b></span
        >
        <span
          >採用 {{ members.filter((p) => p.wins).length }}匹 ／ 候補
          {{ members.filter((p) => p.near).length }}匹</span
        >
      </div>
      <InputToggle v-model="tab" :options="tabs" wrap aria-label="分析結果" />
      <GrowthRanking
        v-if="showGrowth"
        v-show="tab === '育成候補'"
        :analysis="result"
        :options="input.options"
        :box="box"
      />
      <p v-if="tab !== '育成候補'">
        全体集計は全条件を同じ探索量で比較した概算です。重点分析の追加探索結果は別に表示します。
      </p>
      <template v-if="tab === '総合'">
        <h3>きのみ別の平均スコア</h3>
        <p>全体平均より低いほど赤、高いほど緑。数値を押すと該当する編成を確認できます。</p>
        <div class="scroll">
          <DesignTable>
            <thead>
              <tr>
                <th>きのみ</th>
                <th v-for="m in types" :key="m">{{ m }}</th>
                <th>平均</th>
                <th>最低</th>
                <th>一致採用数</th>
                <th>一致0匹率</th>
                <th>条件数</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="b in berryStats" :key="b.berry.name">
                <td><img :src="b.berry.img" :alt="b.berry.name" />{{ b.berry.type }}</td>
                <td v-for="(v, i) in [...b.values, b.average]" :key="i" :style="heat(v)">
                  <FormButton class="link" @click="showTeams(b.berry.name, types[i])">{{
                    format(v)
                  }}</FormButton>
                </td>
                <td>{{ format(b.min) }}</td>
                <td>{{ b.match.toFixed(2) }}匹</td>
                <td>{{ percent(b.zero, b.count) }}</td>
                <td>{{ b.count }}</td>
              </tr>
            </tbody>
          </DesignTable>
        </div>
        <h3>料理別の平均とエナジー内訳</h3>
        <div class="scroll">
          <DesignTable>
            <thead>
              <tr>
                <th>料理</th>
                <th>スコア</th>
                <th>下位20%平均</th>
                <th>FB込</th>
                <th>きのみ</th>
                <th>料理</th>
                <th>スキル</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="(s, i) in byMeal" :key="i">
                <td>{{ types[i] }}</td>
                <td
                  v-for="(v, j) in [s.average, s.low, s.energy, s.berry, s.cooking, s.skill]"
                  :key="j"
                >
                  {{ format(v) }}
                </td>
              </tr>
            </tbody>
          </DesignTable>
        </div>
        <h3>スコア分布（低い順）</h3>
        <div class="chart" aria-label="スコア分布。赤は下位20%">
          <div
            v-for="i in Math.min(rows.length, 100)"
            :key="i"
            :class="{ weak: i <= Math.ceil(Math.min(rows.length, 100) / 5) }"
            :style="{
              height:
                (rows[Math.ceil((i * rows.length) / Math.min(rows.length, 100)) - 1].score /
                  (overall.max || 1)) *
                  100 +
                '%',
            }"
          ></div>
        </div>
      </template>
      <template v-if="tab === '重点分析'">
        <p>
          苦手な条件を中心に、似た組み合わせの重複を抑えて選出しました。各数値は先頭のきのみ別に再探索した結果の平均です。
        </p>
        <div class="scroll">
          <DesignTable>
            <thead>
              <tr>
                <th>順位</th>
                <th>きのみ</th>
                <th>選出理由</th>
                <th v-for="m in types" :key="m">{{ m }}</th>
                <th>平均</th>
                <th>詳細</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="(g, i) in focus" :key="g.id">
                <td>{{ i + 1 }}</td>
                <td>
                  <img
                    v-for="b in g.berries"
                    :key="b"
                    :src="Berry.map[b].img"
                    :title="b"
                    :alt="b"
                  />
                </td>
                <td>{{ g.reason }}</td>
                <td v-for="(v, j) in [...g.values, g.average]" :key="j" :style="heat(v)">
                  {{ format(v) }}
                </td>
                <td><FormButton @click="showTeams('', '', -1, g.id)">編成を見る</FormButton></td>
              </tr>
            </tbody>
          </DesignTable>
        </div>
      </template>
      <template v-if="tab === '個体別'">
        <div class="controls">
          並び順
          <InputSelect v-model="sort" aria-label="並び順"
            ><option v-for="v in ['採用率', '候補率', '一致時', '不一致時', '下位20%']" :key="v">
              {{ v }}
            </option></InputSelect
          >
        </div>
        <p>候補率は、探索した最高スコアの99%以上の編成に含まれた条件の割合です。</p>
        <div class="scroll">
          <DesignTable>
            <thead>
              <tr>
                <th>ポケモン</th>
                <th>採用数</th>
                <th>採用率</th>
                <th>候補率</th>
                <th>一致時</th>
                <th>不一致時</th>
                <th>下位20%</th>
                <th v-for="m in types" :key="m">{{ m }}</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="p in memberRanking" :key="p.index">
                <td>
                  <FormButton class="link" @click="showTeams('', '', p.index)">{{
                    name(p.index)
                  }}</FormButton>
                </td>
                <td>{{ p.wins }}</td>
                <td>{{ percent(p.wins, rows.length) }}</td>
                <td>{{ percent(p.near, rows.length) }}</td>
                <td>{{ percent(p.match, p.chances) }}</td>
                <td>{{ percent(p.wins - p.match, rows.length - p.chances) }}</td>
                <td>{{ percent(p.weak, p.lowCount) }}</td>
                <td v-for="(n, i) in p.meals" :key="i">{{ percent(n, byMeal[i].count) }}</td>
              </tr>
            </tbody>
          </DesignTable>
        </div>
      </template>
      <template v-if="tab === '編成一覧'">
        <div class="controls">
          <template v-if="groupFilter"
            ><b>重点分析　{{ groupFilter }}</b
            ><FormButton @click="tab = '重点分析'">重点分析に戻る</FormButton></template
          >
          <template v-else>
            <InputSelect v-model="berryFilter" aria-label="きのみ"
              ><option value="">全きのみ</option>
              <option v-for="b in berryStats" :key="b.berry.name" :value="b.berry.name">
                {{ b.berry.name }}（{{ b.berry.type }}）
              </option></InputSelect
            >
            <InputSelect v-model="mealFilter" aria-label="料理"
              ><option value="">全料理</option>
              <option v-for="m in types" :key="m">{{ m }}</option></InputSelect
            >
            <InputSelect v-model.number="memberFilter" aria-label="ポケモン"
              ><option :value="-1">全個体</option>
              <option v-for="p in members" :key="p.index" :value="p.index">
                {{ name(p.index) }}
              </option></InputSelect
            >
            <InputCheckbox v-model="weakOnly">下位20%</InputCheckbox>
          </template>
          <FormButton @click="reset">全件表示</FormButton>
          <span>{{ filtered.length }}件</span>
          <template v-if="filtered.length > 30"
            ><FormButton :disabled="!page" @click="page--">前へ</FormButton>{{ page + 1 }} /
            {{ Math.ceil(filtered.length / 30)
            }}<FormButton :disabled="(page + 1) * 30 >= filtered.length" @click="page++"
              >次へ</FormButton
            ></template
          >
        </div>
        <div class="scroll">
          <DesignTable>
            <thead>
              <tr>
                <th>きのみ（先頭順）</th>
                <th>料理</th>
                <th>スコア</th>
                <th>編成・内訳</th>
              </tr>
            </thead>
            <tbody>
              <tr
                v-for="r in filtered.slice(page * 30, page * 30 + 30)"
                :key="r.berries.join('/') + r.meal"
              >
                <td>
                  <img
                    v-for="b in r.berries"
                    :key="b"
                    :src="Berry.map[b].img"
                    :title="b"
                    :alt="b"
                  />
                </td>
                <td>{{ r.meal }}</td>
                <td>{{ format(r.score) }}</td>
                <td class="details">
                  <details>
                    <summary>{{ r.members.map((i) => box[i].name).join('・') }}</summary>
                    <div>{{ r.members.map(name).join(' ／ ') }}</div>
                    <div>
                      きのみ {{ format(r.berry) }} ／ 料理 {{ format(r.cooking) }} ／ 残り食材
                      {{ format(r.remain) }} ／ スキル {{ format(r.skill) }} ／ FB込
                      {{ format(r.energy) }}
                    </div>
                    <div>{{ recipeText(r) }}</div>
                  </details>
                </td>
              </tr>
            </tbody>
          </DesignTable>
        </div>
      </template>
    </template>
  </div>
</template>

<style scoped lang="scss">
.analysis {
  flex: 1 1 0;
  min-height: 0;
  overflow: auto;
  padding: 0 5px 20px;
}
.panel,
.totals {
  padding: 10px;
}
.panel {
  display: grid;
  gap: 8px;
}
.controls {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 10px;
}
.totals b {
  color: var(--color-primary-strong);
  font-size: 1.15em;
}
.scroll {
  overflow: auto;
  max-height: 60vh;
  margin-top: 8px;
}
table {
  width: 100%;
  white-space: nowrap;
  text-align: right;
}
thead {
  position: sticky;
  top: 0;
  z-index: 1;
}
td:first-child,
.details {
  text-align: left;
}
img {
  width: 24px;
  vertical-align: middle;
}
.analysis .link {
  background: transparent;
  color: var(--color-primary-strong);
  padding: 2px;
  border: 0;
  box-shadow: none;
  text-decoration: underline;
}
.details {
  white-space: normal;
  min-width: 260px;
}
summary {
  cursor: pointer;
  color: var(--color-primary-strong);
}
h3,
p {
  margin: 10px 0;
}
.chart {
  display: flex;
  height: 120px;
  align-items: flex-end;
  gap: 1px;
}
.chart div {
  flex: 1;
  background: var(--color-execute);
}
.chart .weak {
  background: var(--color-danger);
}
</style>
