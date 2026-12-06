<script setup lang="ts">
import { Line } from 'vue-chartjs';
import {
  Chart as ChartJS,
  CategoryScale,
  LinearScale,
  PointElement,
  LineElement,
  Tooltip,
  Legend,
} from 'chart.js';
import Pokemon from '@/data/pokemon';
import Nature from '@/data/nature';
import SubSkill from '@/data/sub-skill';
import config from '@/models/config';
import MultiWorker from '@/models/multi-worker';
import { AsyncWatcher } from '@/models/async-watcher';
import PokemonStatusImageReader from '@/models/ocr/pokemon-status-image-reader';
import EvaluateTable from '@/models/simulation/evaluate-table';
import Popup from '@/models/popup/popup';
import PokemonListSimulator from '@/models/pokemon-box/pokemon-box-worker?worker';
import EvaluateSetting from '@/components/evaluate-setting.vue';
import FoodIconSelect from '@/components/form/food-icon-select.vue';
import FoodIconSelectList from '@/components/form/food-icon-select-list.vue';
import SubSkillSelect from '@/components/form/sub-skill-select.vue';
import NatureSelect from '@/components/form/nature-select.vue';
import PokemonEditPopup from '@/components/pokemon-edit-popup.vue';
import PokemonSelectPopup from '@/components/pokemon-select-popup.vue';
import BaseAlert from '@/components/alert/base-alert.vue';
import SettingButton from '@/components/design/setting-button.vue';
import { Cooking, Food } from '@/data/food_and_cooking';

ChartJS.register(CategoryScale, LinearScale, PointElement, LineElement, Tooltip, Legend);

const activeTab = ref('pokemon');
const lvList = [30, 50, 60, 70, 80];
const tmpEvaluateLevelList = {
  10: false,
  25: false,
  30: true,
  50: true,
  60: true,
  70: true,
  80: true,
};
const pokemon = reactive({
  name: Pokemon.list[0].name,
  lv: 1,
  skillLv: 1,
  foodList: [null, null, null] as (string | null)[],
  subSkillList: [null, null, null, null, null] as (string | null)[],
  nature: Nature.list.find((x) => x.name === 'がんばりや')?.name ?? Nature.list[0].name,
  shiny: false,
  fix: null,
  index: -1,
});
const basePokemon = computed(() => Pokemon.map[pokemon.name]);
const canEvaluateMint = computed(() => !!Nature.map[pokemon.nature]?.good);
const foodSelectList = computed(() =>
  [0, 1, 2].map(
    (index) =>
      basePokemon.value?.foodList
        .filter((food) => food?.name && food.numList[index])
        .map((food) => food.name) ?? [],
  ),
);
const result = ref<any>(null);
const screenshotInput = ref<{ click: () => void } | null>(null);
const screenshotError = ref<string | null>(null);
const isScreenshotDragging = ref(false);
const asyncWatcher = AsyncWatcher.init();
const worker = new MultiWorker(PokemonListSimulator, 1);
const imageReader = new PokemonStatusImageReader();
function isHeaderDragEvent(event: DragEvent) {
  return event.target instanceof Element && event.target.closest('header') != null;
}

function onDocumentDragEnter(event: DragEvent) {
  if (isHeaderDragEvent(event)) return;
  event.preventDefault();
  isScreenshotDragging.value = true;
}

function onDocumentDragOver(event: DragEvent) {
  if (isHeaderDragEvent(event)) return;
  event.preventDefault();
}

function onDocumentDragLeave(event: DragEvent) {
  if (!event.relatedTarget) isScreenshotDragging.value = false;
}

function onDocumentDrop(event: DragEvent) {
  event.preventDefault();
  if (isHeaderDragEvent(event)) {
    isScreenshotDragging.value = false;
    return;
  }
  importDroppedScreenshot(event);
}

onMounted(() => {
  // 子コンポーネントでイベント処理があっても、main内のどの位置でも取り込めるようキャプチャ段階で受け取る。
  document.addEventListener('dragenter', onDocumentDragEnter, true);
  document.addEventListener('dragover', onDocumentDragOver, true);
  document.addEventListener('dragleave', onDocumentDragLeave, true);
  document.addEventListener('drop', onDocumentDrop, true);
});
onBeforeUnmount(() => {
  document.removeEventListener('dragenter', onDocumentDragEnter, true);
  document.removeEventListener('dragover', onDocumentDragOver, true);
  document.removeEventListener('dragleave', onDocumentDragLeave, true);
  document.removeEventListener('drop', onDocumentDrop, true);
  worker.close();
  imageReader.terminate();
});

watch(
  () => pokemon.name,
  () => {
    pokemon.foodList = foodSelectList.value.map((list) => list[0] ?? null);
  },
);
pokemon.foodList = foodSelectList.value.map((list) => list[0] ?? null);

async function importScreenshotFile(file: Blob) {
  screenshotError.value = null;
  try {
    await asyncWatcher.run(async (progressCounter) => {
      progressCounter.setName('スクリーンショットを解析しています');
      const imported = await imageReader.read(file, (status, progress) => {
        progressCounter.setName(status);
        progressCounter.set(progress);
      });
      if (!imported.pokemonName || !Pokemon.map[imported.pokemonName]) {
        throw new Error('ポケモンの種族を特定できませんでした。');
      }

      pokemon.name = imported.pokemonName;
      pokemon.shiny = imported.name === '色違い';
      await nextTick();
      pokemon.foodList = foodSelectList.value.map((foodList, index) => {
        const food = imported.foodList[index];
        return food != null && foodList.includes(food) ? food : (foodList[0] ?? null);
      });
      pokemon.subSkillList = Array.from({ length: 5 }, (_, index) =>
        imported.subSkillList[index] && SubSkill.map[imported.subSkillList[index]]
          ? imported.subSkillList[index]
          : null,
      );
      if (imported.nature && Nature.map[imported.nature]) pokemon.nature = imported.nature;
    });
    return true;
  } catch (exception) {
    screenshotError.value =
      exception instanceof Error ? exception.message : 'スクリーンショットの解析に失敗しました。';
    return false;
  }
}

async function importAndEvaluateScreenshotFile(file: Blob) {
  if (await importScreenshotFile(file)) await evaluate();
}

async function importScreenshot(event: Event) {
  const input = event.target as HTMLInputElement;
  const file = Array.from(input.files ?? []).find((file) => file.type.startsWith('image/'));
  input.value = '';
  if (!file) return;

  await importAndEvaluateScreenshotFile(file);
}

async function importClipboardScreenshot() {
  if (!navigator.clipboard?.read) {
    screenshotError.value = 'このブラウザはクリップボードからの画像読み込みに対応していません。';
    return;
  }

  try {
    const clipboardItem = (await navigator.clipboard.read()).find((item) =>
      item.types.some((type) => type.startsWith('image/')),
    );
    const imageType = clipboardItem?.types.find((type) => type.startsWith('image/'));
    if (!clipboardItem || !imageType) {
      screenshotError.value = 'クリップボードに画像がありません。';
      return;
    }
    await importAndEvaluateScreenshotFile(await clipboardItem.getType(imageType));
  } catch {
    screenshotError.value =
      'クリップボードの読み取りが許可されていないか、画像を取得できませんでした。';
  }
}

function getDroppedImageUrl(dataTransfer: DataTransfer) {
  const uriList = dataTransfer.getData('text/uri-list');
  const url = uriList.split(/\r?\n/).find((line) => line && !line.startsWith('#'));
  if (url) return url;

  const html = dataTransfer.getData('text/html');
  if (!html) return null;
  return new DOMParser().parseFromString(html, 'text/html').querySelector('img')?.src ?? null;
}

async function importDroppedScreenshot(event: DragEvent) {
  isScreenshotDragging.value = false;
  const dataTransfer = event.dataTransfer;
  if (!dataTransfer) return;

  const file = Array.from(dataTransfer.files).find((item) => item.type.startsWith('image/'));
  if (file) {
    await importAndEvaluateScreenshotFile(file);
    return;
  }

  const imageUrl = getDroppedImageUrl(dataTransfer);
  if (!imageUrl) return;

  try {
    const response = await fetch(imageUrl);
    if (!response.ok) throw new Error('ドロップした画像を読み込めませんでした。');
    const image = await response.blob();
    if (!image.type.startsWith('image/')) throw new Error('画像ファイルをドロップしてください。');
    await importAndEvaluateScreenshotFile(image);
  } catch (exception) {
    screenshotError.value =
      exception instanceof Error ? exception.message : 'ドロップした画像を読み込めませんでした。';
  }
}

async function evaluate(withMint = false) {
  result.value = null;
  await asyncWatcher.run(async (progressCounter) => {
    // 簡易診断表は食材・サブスキル・性格の全組み合わせを列挙するため、
    // 個体評価の進化先数だけではなく、実際の反復回数で全体進捗を配分する。
    const evolutionNum = Math.max(basePokemon.value?.afterList.length ?? 0, 1);
    const tableWorkWeight = EvaluateTable.getTemporarySimulationWorkWeight(pokemon.name);
    const pokemonWorkWeight = evolutionNum * lvList.length;
    const [tableProgress, pokemonProgress] = progressCounter.split(
      tableWorkWeight,
      pokemonWorkWeight,
    );
    const evaluateConfig = config.clone();
    // 簡易診断は設定画面の選択状態にかかわらず、常にグラフの5レベルを計算する。
    evaluateConfig.tmpEvaluate.levelList = tmpEvaluateLevelList;
    const table = await EvaluateTable.simulateTemporary(
      evaluateConfig,
      pokemon.name,
      tableProgress,
    );
    evaluateConfig.selectEvaluate = {
      ...evaluateConfig.tmpEvaluate,
      specialPokemonFoodList: evaluateConfig.selectEvaluate.specialPokemonFoodList,
    };
    evaluateConfig.sleepTime = evaluateConfig.tmpEvaluate.sleepTime;
    evaluateConfig.checkFreq = evaluateConfig.tmpEvaluate.checkFreq;
    evaluateConfig.workerNum = evaluateConfig.tmpEvaluate.workerNum;
    evaluateConfig.pureMint = withMint;
    evaluateConfig.pureMintNature = 'がんばりや';
    const [workerSetupProgress, pokemonSimulationProgress] = pokemonProgress.split(1, 4);
    workerSetupProgress.setName('評価の準備をしています…');
    await worker.call(workerSetupProgress, () => ({ type: 'config', config: evaluateConfig }));
    pokemonSimulationProgress.setName('選択したポケモンを評価しています…');
    const [[simulatedPokemon]] = await worker.call(pokemonSimulationProgress, () => ({
      type: 'basic',
      pokemonList: [JSON.parse(JSON.stringify(pokemon))],
      evaluateTable: table,
    }));
    result.value = simulatedPokemon;
    mintChartDisplay.value = 'both';
  });
}

function addToPokemonBox() {
  Popup.show(PokemonEditPopup, { initialPokemon: JSON.parse(JSON.stringify(pokemon)) });
}

async function selectPokemon() {
  const name = await Popup.show(PokemonSelectPopup, { selectedName: pokemon.name });
  if (name) pokemon.name = name;
}

const chartSeries = [
  { key: 'energy', label: '総合厳選度', color: '#bf6575' },
  { key: 'berry', label: 'きのみ厳選度', color: '#6cbd7f', specialty: 'きのみ' },
  { key: 'food', label: '食材厳選度', color: '#df8650', specialty: '食材' },
  { key: 'skill', label: 'スキル厳選度', color: '#3d73c9', specialty: 'スキル' },
];
const mintChartDisplay = ref<'both' | 'before' | 'after'>('both');
const evolutionNameList = computed(() =>
  Object.keys(result.value?.evaluateResult?.[lvList[0]] ?? {}).filter((name) => name !== 'best'),
);
const hasMintResult = computed(
  () =>
    result.value?.evaluateResult?.[lvList[0]]?.[evolutionNameList.value[0]]?.energy?.pureMint !=
    null,
);

function createChartData(evolutionName: string) {
  const specialty = Pokemon.map[evolutionName]?.specialty;
  return {
    labels: lvList.map((lv) => `Lv${lv}`),
    datasets: chartSeries.flatMap(({ key, label, color, specialty: seriesSpecialty }) => {
      const createDataset = (isMint: boolean) => ({
        label: isMint ? `${label}（ミント後）` : label,
        data: lvList.map((lv) =>
          Number((getEvaluateRate(evolutionName, lv, key, isMint) * 100).toFixed(1)),
        ),
        // 進化先のとくい以外は補助情報として薄く表示する。
        borderColor:
          seriesSpecialty != null && seriesSpecialty !== specialty ? `${color}66` : color,
        backgroundColor:
          seriesSpecialty != null && seriesSpecialty !== specialty ? `${color}66` : color,
        borderDash: isMint ? [6, 3] : undefined,
        tension: 0.2,
      });
      return [
        ...(mintChartDisplay.value !== 'after' ? [createDataset(false)] : []),
        ...(hasMintResult.value && mintChartDisplay.value !== 'before'
          ? [createDataset(true)]
          : []),
      ];
    }),
  };
}

function getEvaluateRate(evolutionName: string, lv: number, key: string, isMint = false) {
  const evaluate = result.value?.evaluateResult?.[lv]?.[evolutionName]?.[key];
  return isMint ? (evaluate?.pureMint?.rate ?? 0) : (evaluate?.rate ?? 0);
}

function formatEvaluateRate(evolutionName: string, lv: number, key: string, isMint = false) {
  return `${(getEvaluateRate(evolutionName, lv, key, isMint) * 100).toFixed(1)}%`;
}

function formatDifference(
  before: number | undefined,
  after: number | undefined,
  digits: number,
  suffix = '',
) {
  if (before == null || after == null) return '';
  const difference = after - before;
  return `${difference > 0 ? '+' : ''}${difference.toFixed(digits)}${suffix}`;
}

function differenceClass(before: number | undefined, after: number | undefined) {
  if (before == null || after == null || after === before) return '';
  return after > before ? 'positive-difference' : 'negative-difference';
}

const foodNameList = computed(() =>
  Array.from(new Set(pokemon.foodList.filter((food): food is string => food != null))),
);

function getDiagnosticValue(
  evolutionName: string,
  lv: number,
  key: 'berryEnergy' | 'skillActivationNum',
  isMint = false,
) {
  const diagnostic = result.value?.evaluateResult?.[lv]?.[evolutionName]?.diagnostic;
  return isMint ? diagnostic?.pureMint?.[key] : diagnostic?.[key];
}

function getFoodDiagnosticValue(
  evolutionName: string,
  lv: number,
  foodName: string,
  isMint = false,
) {
  const diagnostic = result.value?.evaluateResult?.[lv]?.[evolutionName]?.diagnostic;
  return isMint ? diagnostic?.pureMint?.foodNumMap?.[foodName] : diagnostic?.foodNumMap?.[foodName];
}

function formatDiagnosticValue(value: number | undefined, digits: number) {
  return value == null ? '－' : value.toFixed(digits);
}

function formatFoodRequirementRate(value: number | undefined, foodName: string) {
  if (value == null) return '';
  const requiredNum = Math.max(
    ...Cooking.list.map(
      (cooking) => cooking.foodList.find((food) => food.name === foodName)?.num ?? 0,
    ),
  );
  return requiredNum ? `${((value / requiredNum) * 100).toFixed(0)}%` : '';
}

const selectDisplayMode = computed({
  get: () => config.pokemonEdit.selectDisplayMode,
  set: (value) => (config.pokemonEdit.selectDisplayMode = value),
});

const chartOptions = {
  responsive: true,
  maintainAspectRatio: false,
  scales: { y: { min: 0, max: 100, ticks: { callback: (value) => `${value}%` } } },
};
</script>

<template>
  <AsyncWatcherArea
    class="page"
    :class="{ 'screenshot-dragging': isScreenshotDragging }"
    :asyncWatcher="asyncWatcher"
  >
    <BaseAlert>
      入力したポケモンが、全サブスキル・せいかくの組合せのうちどの程度上位に位置するかを評価します。<br />
      複数の個体の厳選度を比較したい場合は、「基準生成」ページで評価テーブルの生成を行った後、ボックスに対象ポケモンを追加してください。
    </BaseAlert>
    <TabList>
      <a :class="{ active: activeTab === 'pokemon' }" @click="activeTab = 'pokemon'">ポケモン</a>
      <a :class="{ active: activeTab === 'setting' }" @click="activeTab = 'setting'">設定</a>
    </TabList>

    <template v-if="activeTab === 'pokemon'">
      <div class="form">
        <div class="pokemon-tab-header">
          <div class="screenshot-button-list">
            <FormButton @click="screenshotInput?.click()" class="from-screenshot"
              >スクショのファイルから入力</FormButton
            >
            <FormButton @click="importClipboardScreenshot" class="from-screenshot"
              >コピーしたスクショから入力</FormButton
            >
          </div>
          <small class="screenshot-drop-hint">※画像のドラッグ＆ドロップでも入力できます。</small>
          <InputFile
            ref="screenshotInput"
            class="screenshot-input"
            accept="image/*"
            @change="importScreenshot"
          />
        </div>
        <SettingSectionTitle type="field">ポケモン</SettingSectionTitle>
        <div>
          <SettingButton class="pokemon-select-button" @click="selectPokemon">
            <template #label>{{ pokemon.name }}</template>
          </SettingButton>
        </div>
        <SettingSectionTitle type="field">食材</SettingSectionTitle>
        <FoodIconSelectList class="food-inputs">
          <FoodIconSelect
            v-for="(list, index) in foodSelectList"
            v-model="pokemon.foodList[index]"
            :food-list="list"
            :food-num-list="list.map((food) => basePokemon.foodNumListMap[food][index])"
          />
        </FoodIconSelectList>
        <SettingSectionTitle type="field">サブスキル</SettingSectionTitle>
        <SubSkillSelect v-model="pokemon.subSkillList" showCandidate />
        <SettingSectionTitle type="field">せいかく</SettingSectionTitle>
        <NatureSelect v-model="pokemon.nature" />
      </div>
      <p v-if="screenshotError" class="screenshot-error">{{ screenshotError }}</p>
      <div class="evaluate-button-list">
        <FormButton class="execute flex-110" @click="evaluate()">通常評価</FormButton>
        <FormButton class="execute flex-110" :disabled="!canEvaluateMint" @click="evaluate(true)">
          ミント評価
        </FormButton>
      </div>

      <section v-if="result" class="result">
        <div class="flex-row gap-10px mb-5px">
          厳選度表示：
          <InputRadio v-model="selectDisplayMode" value="graph">グラフ</InputRadio>
          <InputRadio v-model="selectDisplayMode" value="table">表</InputRadio>
        </div>
        <div v-if="selectDisplayMode === 'graph' && hasMintResult" class="flex-row gap-10px mb-5px">
          ミント表示：
          <InputRadio v-model="mintChartDisplay" value="both">両方</InputRadio>
          <InputRadio v-model="mintChartDisplay" value="before">ミント前</InputRadio>
          <InputRadio v-model="mintChartDisplay" value="after">ミント後</InputRadio>
        </div>
        <div class="evolution-chart-list mt-10px">
          <section
            v-for="evolutionName in evolutionNameList"
            :key="evolutionName"
            class="evolution-chart"
          >
            <h3>{{ evolutionName }}</h3>
            <h4>厳選度</h4>
            <div v-if="selectDisplayMode === 'graph'" class="chart">
              <Line :data="createChartData(evolutionName)" :options="chartOptions" />
            </div>
            <template v-else>
              <div class="evaluate-rate-table-scroll">
                <DesignTable class="evaluate-rate-table">
                  <thead>
                    <tr>
                      <th></th>
                      <th v-for="lv in lvList" :key="lv">Lv{{ lv }}</th>
                    </tr>
                  </thead>
                  <tbody>
                    <template v-for="{ key, label } in chartSeries" :key="key">
                      <tr>
                        <td>{{ label }}</td>
                        <td v-for="lv in lvList" :key="lv">
                          {{ formatEvaluateRate(evolutionName, lv, key) }}
                        </td>
                      </tr>
                      <tr v-if="hasMintResult" class="mint-result-row">
                        <td>ミント後</td>
                        <td v-for="lv in lvList" :key="lv">
                          <div>{{ formatEvaluateRate(evolutionName, lv, key, true) }}</div>
                          <small
                            :class="
                              differenceClass(
                                getEvaluateRate(evolutionName, lv, key),
                                getEvaluateRate(evolutionName, lv, key, true),
                              )
                            "
                          >
                            {{
                              formatDifference(
                                getEvaluateRate(evolutionName, lv, key) * 100,
                                getEvaluateRate(evolutionName, lv, key, true) * 100,
                                1,
                                '%',
                              )
                            }}
                          </small>
                        </td>
                      </tr>
                    </template>
                  </tbody>
                </DesignTable>
              </div>
            </template>
            <p class="supplement-note">
              厳選度は、全サブスキル・全せいかくの組合せのうち、どの程度優れているかを示す値です。100%が理論値です。
            </p>

            <h4>実際の値</h4>
            <div class="evaluate-rate-table-scroll">
              <DesignTable class="evaluate-rate-table diagnostic-table">
                <thead>
                  <tr>
                    <th></th>
                    <th v-for="lv in lvList" :key="lv">Lv{{ lv }}</th>
                  </tr>
                </thead>
                <tbody>
                  <tr>
                    <td>きのみエナジー</td>
                    <td v-for="lv in lvList" :key="lv">
                      {{
                        formatDiagnosticValue(
                          getDiagnosticValue(evolutionName, lv, 'berryEnergy'),
                          1,
                        )
                      }}
                    </td>
                  </tr>
                  <tr v-if="hasMintResult" class="mint-result-row">
                    <td>ミント後</td>
                    <td v-for="lv in lvList" :key="lv">
                      <div>
                        {{
                          formatDiagnosticValue(
                            getDiagnosticValue(evolutionName, lv, 'berryEnergy', true),
                            1,
                          )
                        }}
                      </div>
                      <small
                        :class="
                          differenceClass(
                            getDiagnosticValue(evolutionName, lv, 'berryEnergy'),
                            getDiagnosticValue(evolutionName, lv, 'berryEnergy', true),
                          )
                        "
                      >
                        {{
                          formatDifference(
                            getDiagnosticValue(evolutionName, lv, 'berryEnergy'),
                            getDiagnosticValue(evolutionName, lv, 'berryEnergy', true),
                            1,
                          )
                        }}
                      </small>
                    </td>
                  </tr>
                  <template v-for="foodName in foodNameList" :key="foodName">
                    <tr>
                      <td>
                        <div class="flex-row-start-center">
                          <img :src="Food.map[foodName].img" class="w-20px" />{{ foodName }}
                        </div>
                      </td>
                      <td v-for="lv in lvList" :key="lv">
                        {{
                          formatDiagnosticValue(
                            getFoodDiagnosticValue(evolutionName, lv, foodName),
                            1,
                          )
                        }}
                        <small class="food-requirement-rate">
                          {{
                            formatFoodRequirementRate(
                              getFoodDiagnosticValue(evolutionName, lv, foodName),
                              foodName,
                            )
                          }}
                        </small>
                      </td>
                    </tr>
                    <tr v-if="hasMintResult" class="mint-result-row">
                      <td>ミント後</td>
                      <td v-for="lv in lvList" :key="lv">
                        <div>
                          {{
                            formatDiagnosticValue(
                              getFoodDiagnosticValue(evolutionName, lv, foodName, true),
                              1,
                            )
                          }}
                        </div>
                        <small class="food-requirement-rate">
                          {{
                            formatFoodRequirementRate(
                              getFoodDiagnosticValue(evolutionName, lv, foodName, true),
                              foodName,
                            )
                          }}
                        </small>
                        <small
                          :class="
                            differenceClass(
                              getFoodDiagnosticValue(evolutionName, lv, foodName),
                              getFoodDiagnosticValue(evolutionName, lv, foodName, true),
                            )
                          "
                        >
                          {{
                            formatDifference(
                              getFoodDiagnosticValue(evolutionName, lv, foodName),
                              getFoodDiagnosticValue(evolutionName, lv, foodName, true),
                              1,
                            )
                          }}
                        </small>
                      </td>
                    </tr>
                  </template>
                  <tr>
                    <td>スキル発動回数</td>
                    <td v-for="lv in lvList" :key="lv">
                      {{
                        formatDiagnosticValue(
                          getDiagnosticValue(evolutionName, lv, 'skillActivationNum'),
                          2,
                        )
                      }}
                    </td>
                  </tr>
                  <tr v-if="hasMintResult" class="mint-result-row">
                    <td>ミント後</td>
                    <td v-for="lv in lvList" :key="lv">
                      <div>
                        {{
                          formatDiagnosticValue(
                            getDiagnosticValue(evolutionName, lv, 'skillActivationNum', true),
                            2,
                          )
                        }}
                      </div>
                      <small
                        :class="
                          differenceClass(
                            getDiagnosticValue(evolutionName, lv, 'skillActivationNum'),
                            getDiagnosticValue(evolutionName, lv, 'skillActivationNum', true),
                          )
                        "
                      >
                        {{
                          formatDifference(
                            getDiagnosticValue(evolutionName, lv, 'skillActivationNum'),
                            getDiagnosticValue(evolutionName, lv, 'skillActivationNum', true),
                            2,
                          )
                        }}
                      </small>
                    </td>
                  </tr>
                </tbody>
              </DesignTable>
            </div>
            <p class="supplement-note">
              食材の下に表示されている数値は、現環境の必要最大数に対する割合です。300%＝3食分です。
            </p>
          </section>
        </div>
        <FormButton class="execute box-add-button mt-5px" @click="addToPokemonBox"
          >ボックスに追加</FormButton
        >
      </section>
    </template>
    <EvaluateSetting
      v-else
      :setting-config="config.tmpEvaluate"
      :evaluate-config="config.tmpEvaluate"
      is-tmp-evaluate
    >
      <template #append>
        <ToggleArea open>
          <template #headerText>簡易診断用の基準値</template>
          <SettingList>
            <div>
              <label>ヒーラー評価基準</label>
              <div>
                <InputNumber class="w-100px" v-model="config.tmpEvaluate.scoreForHealerEvaluate" />
              </div>
              <small>げんきオールなどの評価に使う、他のポケモンの1日エナジーです。</small>
            </div>
            <div>
              <label>サポート評価基準</label>
              <div>
                <InputNumber class="w-100px" v-model="config.tmpEvaluate.scoreForSupportEvaluate" />
              </div>
              <small
                >おてつだいサポートなどの評価に使う、他のポケモンの1回のおてつだい価値です。</small
              >
            </div>
          </SettingList>
        </ToggleArea>
      </template>
    </EvaluateSetting>
  </AsyncWatcherArea>
</template>

<style lang="scss" scoped>
.page {
  display: flex;
  flex-direction: column;
  gap: 12px;
  max-width: 760px;
  margin-right: auto;
  position: relative;
}
.screenshot-dragging {
  outline: 2px dashed var(--color-primary);
  outline-offset: 4px;
}
.tab-list a {
  cursor: pointer;
}
.pokemon-tab-header {
  display: flex;
  flex-direction: column;
  gap: 5px;
  align-items: flex-end;
  justify-content: flex-end;
  position: absolute;
  top: 0;
  right: 12px;
}
.screenshot-button-list {
  display: flex;
  gap: 5px;
}
.screenshot-input {
  display: none;
}
.screenshot-error {
  color: var(--color-danger);
  font-weight: bold;
}
.screenshot-drop-hint {
  margin: 0;
  color: var(--color-muted);
}
.form {
  display: grid;
  grid-template-columns: max-content minmax(240px, 1fr);
  gap: 10px;
  align-items: center;
  max-width: 760px;
  position: relative;
}
.pokemon-select-button {
  justify-self: start;
  text-align: left;
}
.result {
  min-height: 360px;
}
.evaluate-button-list {
  display: flex;
  gap: 5px;
}
.evolution-chart-list {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(360px, 1fr));
  gap: 16px;
}
.evolution-chart {
  min-width: 0;
}
.evolution-chart h3 {
  margin-bottom: 4px;
  font-size: 16px;
}
.evolution-chart h4 {
  margin: 10px 0 4px;
  color: var(--color-muted);
  font-size: 14px;
}
.chart {
  height: 280px;
}
.evaluate-rate-table-scroll {
  max-width: 100%;
  margin-top: 8px;
  overflow-x: auto;
}
.evaluate-rate-table {
  min-width: 300px;

  th,
  td {
    white-space: nowrap;
  }

  td:not(:first-child) {
    text-align: right;
  }
}
.mint-result-row {
  background: var(--color-mint-soft);

  small {
    display: block;
    font-size: 0.8em;
    line-height: 1.1;
  }
}
.mint-result-row td:first-child {
  font-size: 0.8em;
  text-align: right;
}
.food-requirement-rate {
  display: block;
  color: var(--color-muted);
  font-size: 0.8em;
  line-height: 1.1;
}
.positive-difference {
  color: var(--color-danger);
}
.negative-difference {
  color: var(--color-execute);
}
.diagnostic-table-title {
  margin: 12px 0 0;
  font-size: 14px;
}
@media (max-width: 600px) {
  .page {
    height: auto;
    min-height: 100%;
    overflow: visible;
  }

  .form {
    grid-template-columns: 1fr;
  }
  .food-inputs {
    justify-content: flex-start;
  }
  .evolution-chart-list {
    grid-template-columns: minmax(0, 1fr);
  }
  .chart {
    height: 260px;
  }
}
</style>
