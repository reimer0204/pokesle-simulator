<script setup lang="ts">
import { mdiShareVariant } from '@mdi/js';
import { getFieldSetting, getResearchShardToEnergy } from '../models/field-setting';
import BaseAlert from '../components/alert/base-alert.vue';
import CommonSetting from '../components/common-setting.vue';
import EditPokemonPopup from '../components/pokemon-edit-popup.vue';
import FoodBagReadPopup from '../components/food-bag-read-popup.vue';
import { captureAndroidFoodBag } from '../models/ocr/android-food-bag-reader';
import NatureInfo from '../components/status/nature-info.vue';
import AsyncWatcherArea from '../components/util/async-watcher-area.vue';
import SettingList from '../components/util/setting-list.vue';
import { Food, Cooking } from '../data/food_and_cooking';
import { AsyncWatcher } from '../models/async-watcher.js';
import config from '../models/config.ts';
import EvaluateTable from '../models/simulation/evaluate-table.ts';
import MultiWorker from '../models/multi-worker.js';
import PokemonBox from '../models/pokemon-box/pokemon-box';
import PokemonFilter from '../models/pokemon-filter.js';
import Popup from '../models/popup/popup.ts';
import PokemonListSimulator from '../models/pokemon-box/pokemon-box-worker?worker';
import TeamSimulator from '../models/simulation/team-simulator?worker';
import PokemonFilterEditor from '../components/filter/pokemon-filter-editor.vue';
import Berry from '@/data/berry.ts';
import Field from '@/data/field.ts';
import InputCheckbox from '@/components/form/input-checkbox.vue';

const props = defineProps({
  defaultTargetDay: { type: Number },
});

let evaluateTableLoaded = ref(false);
let evaluateTable;
let evaluateTablePromise;
let evaluateTableRequest = 0;
watch(
  () => [config.version.evaluateTable, config.sleepTime, config.checkFreq],
  () => {
    const request = ++evaluateTableRequest;
    evaluateTablePromise = (async () => {
      evaluateTableLoaded.value = false;
      const loaded = await EvaluateTable.load(config);
      if (request !== evaluateTableRequest) return;
      evaluateTable = loaded;
      evaluateTableLoaded.value = true;
    })();
  },
  { immediate: true },
);
const asyncWatcher = AsyncWatcher.init();
const $emit = defineEmits(['close']);

// シミュレーション設定
const weekdayList = ['月曜', '火曜', '水曜', '木曜', '金曜', '土曜', '日曜'];
const targetDay = ref(
  props.defaultTargetDay ??
    (new Date().getHours() < 12 ? (new Date().getDay() + 6) % 7 : new Date().getDay()),
);
const targetHour = ref(24);
const initialCookingChange = ref(0);
const initialCookingPowerUp = ref(0);
const beforeEnergy = ref(0);
const foodBagImageInput = ref<{ click: () => void } | null>(null);
const foodBagBusy = ref(false);
let closeFoodBagPopup: (() => void) | undefined;

const loadedPokemonBoxList = ref(PokemonBox.list);

function resetFoodQuantities() {
  for (const food of Food.list) config.foodDefaultNum[food.name] = 0;
}

function selectFoodBagImage() {
  foodBagImageInput.value?.click();
}

async function readFoodBagImageSource(image: Blob) {
  // OCRライブラリは読み取り時だけ読み込む。
  const { default: FoodBagImageReader } = await import('@/models/ocr/food-bag-image-reader');
  const reader = new FoodBagImageReader();
  try {
    return await reader.read(image);
  } finally {
    await reader.terminate();
  }
}

async function readFoodBag(
  getImage: (
    signal: AbortSignal,
    onStatus: (message: string) => void,
    onFailedFrame: (image: Blob) => void,
  ) => Promise<Blob>,
  message: string,
) {
  if (foodBagBusy.value) return;

  const state = reactive({ message, detail: '', imageUrl: '', error: '' });
  const popup = Popup.show(FoodBagReadPopup, { state });
  const controller = new AbortController();
  foodBagBusy.value = true;
  closeFoodBagPopup = () => {
    if (controller.signal.aborted) return;
    controller.abort();
    popup.popup.close();
  };
  void popup.then(() => {
    controller.abort();
    if (state.imageUrl) URL.revokeObjectURL(state.imageUrl);
    closeFoodBagPopup = undefined;
    foodBagBusy.value = false;
  });

  try {
    const image = await getImage(
      controller.signal,
      (detail) => {
        state.detail = detail;
      },
      (frame) => {
        state.imageUrl = URL.createObjectURL(frame);
      },
    );
    if (controller.signal.aborted) return;
    state.imageUrl = URL.createObjectURL(image);
    state.message = 'スクリーンショットから食材数を取得しています';
    state.detail = '';

    const result = await readFoodBagImageSource(image);
    if (controller.signal.aborted) return;
    if (result.foodList.length === 0) {
      throw new Error('スクリーンショットから食材数を読み取れませんでした。');
    }
    const foodNumMap = new Map(result.foodList.map((food) => [food.name, food.num]));
    for (const food of Food.list) config.foodDefaultNum[food.name] = foodNumMap.get(food.name) ?? 0;
    config.foodUnlimited = false;
    closeFoodBagPopup?.();
    simulation();
  } catch (exception) {
    if (controller.signal.aborted) return;
    console.error(exception);
    state.error =
      (exception instanceof Error ? exception.message : String(exception ?? '')) ||
      '食材バッグのスクショを読み取れませんでした。';
  }
}

async function readFoodBagImage(event: Event) {
  const input = event.target as HTMLInputElement;
  const image = input.files?.[0];
  // 同じ画像を選び直した場合にもchangeが発火するよう、処理開始後に選択内容をクリアする。
  input.value = '';
  if (!image) return;

  await readFoodBag(async () => image, 'スクリーンショットから食材数を取得しています');
}

function captureFoodBagFromPhone() {
  return readFoodBag(captureAndroidFoodBag, 'スマートフォンからスクリーンショットを取得しています');
}

const filterResult = computed(() =>
  PokemonFilter.filter(toRaw(loadedPokemonBoxList.value), config.simulation.filter),
);

const requireText = computed(() => {
  let result = [];
  if (config.teamSimulation.require.dayHelpRate > 0)
    result.push(`日中手伝い効率${config.teamSimulation.require.dayHelpRate}%以上`);
  if (config.teamSimulation.require.nightHelpRate > 0)
    result.push(`夜間手伝い効率${config.teamSimulation.require.nightHelpRate}%以上`);
  if (config.teamSimulation.require.suiminExp > 0)
    result.push(`睡眠EXPボーナス${config.teamSimulation.require.suiminExp}匹以上`);
  if (config.teamSimulation.require.specialtyNum['きのみ'] > 0)
    result.push(`きのみとくい${config.teamSimulation.require.specialtyNum['きのみ']}匹以上`);
  if (config.teamSimulation.require.specialtyNum['食材'] > 0)
    result.push(`食材とくい${config.teamSimulation.require.specialtyNum['食材']}匹以上`);
  if (config.teamSimulation.require.specialtyNum['スキル'] > 0)
    result.push(`スキルとくい${config.teamSimulation.require.specialtyNum['スキル']}匹以上`);
  for (const berry of Berry.typeList) {
    if (config.teamSimulation.require.typeNum[berry.type] > 0) result.push(`${berry.type}1匹以上`);
  }

  if (result.length == 0) return 'なし';
  return result.join(' ');
});

// シミュレーション実施関連
const LAST_SIMULATION_RESULT_KEY = 'team-simulation-last-result-v1';
type SimulationResult = {
  teamList: any[];
  day?: number | null;
  completedAt?: number;
  simulation: Pick<
    typeof config.simulation,
    'fix' | 'fixResourceMode' | 'field' | 'berryList' | 'cookingWeight'
  >;
  fieldBonus: number;
};

function loadLastSimulationResult(): SimulationResult | null {
  try {
    const saved = JSON.parse(localStorage.getItem(LAST_SIMULATION_RESULT_KEY) ?? 'null');
    if (
      Array.isArray(saved?.teamList) &&
      saved.teamList.every(
        (team) => Array.isArray(team?.pokemonList) && Array.isArray(team.cookingList),
      ) &&
      Array.isArray(saved.simulation?.berryList) &&
      Number.isFinite(saved.simulation.cookingWeight) &&
      Number.isFinite(saved.fieldBonus)
    ) {
      return saved;
    }
  } catch {
    // 保存結果が読み込めない場合は初期表示に戻す。
  }
  return null;
}

const lastSimulationResult = loadLastSimulationResult();
const lastSimulationDate = new Date(lastSimulationResult?.completedAt ?? NaN);
const lastSimulationTime = Number.isFinite(lastSimulationDate.getTime())
  ? new Intl.DateTimeFormat('ja-JP', {
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    }).format(lastSimulationDate)
  : null;
const showingLastSimulationResult = ref(lastSimulationResult !== null);
const simulationResult = ref<SimulationResult>(
  lastSimulationResult ?? {
    teamList: [],
    simulation: config.simulation,
    fieldBonus: 0,
  },
);

function setSimulationResult(teamList: SimulationResult['teamList'], customConfig: typeof config) {
  const { fix, fixResourceMode, field, berryList, cookingWeight } = customConfig.simulation;
  const result = {
    teamList,
    day: customConfig.teamSimulation.day ?? null,
    completedAt: Date.now(),
    simulation: { fix, fixResourceMode, field, berryList, cookingWeight },
    fieldBonus: getFieldSetting(customConfig).bonus,
  };
  simulationResult.value = result;
  showingLastSimulationResult.value = false;
  try {
    localStorage.setItem(LAST_SIMULATION_RESULT_KEY, JSON.stringify(result));
  } catch {
    // 保存できなくても今回の結果は表示する。
  }
}

function getCookingCounts(cookingList: { cooking: { name: string } }[]) {
  const counts = new Map<string, number>();
  for (const { cooking } of cookingList) {
    counts.set(cooking.name, (counts.get(cooking.name) ?? 0) + 1);
  }
  return [...counts].sort(([, a], [, b]) => b - a);
}

const shareStatus = shallowRef<{ result: SimulationResult['teamList'][number]; message: string }>();

function getTeamShareText(result: SimulationResult['teamList'][number]) {
  const { day, simulation } = simulationResult.value;
  const period = day === null ? '今週' : (weekdayList[day ?? targetDay.value] ?? '今週');
  const field = Field.map[simulation.field];
  const berryText = field?.berryOptionList?.some((options) => options.length > 1)
    ? `(${simulation.berryList.join('/')})`
    : '';
  const pokemonText = result.pokemonList
    .filter((pokemon) => pokemon.base.name !== 'ナイトキャップピカチュウ')
    .map((pokemon) => `${pokemon.base.name}Lv${pokemon.lv}`)
    .join('/');
  const cookingText = getCookingCounts(result.cookingList)
    .map(([name, count]) => `${name}×${count}`)
    .join('/');
  return [
    `■${period}のチーム`,
    simulation.field + berryText,
    pokemonText,
    cookingText,
    `スコア：${Math.round(result.score).toLocaleString()}`,
    'https://reimer0204.github.io/pokesle-simulator',
    '',
    '#ポケスリ #ポケスリシミュ',
  ].join('\n');
}

function shareTeamOnX(result: SimulationResult['teamList'][number]) {
  const text = encodeURIComponent(getTeamShareText(result));
  window.open(`https://x.com/intent/tweet?text=${text}`, '_blank', 'noopener,noreferrer');
}

async function shareTeam(result: SimulationResult['teamList'][number]) {
  const text = getTeamShareText(result);
  shareStatus.value = undefined;
  try {
    if (navigator.share) {
      await navigator.share({ text });
      return;
    }
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') return;
  }

  try {
    await navigator.clipboard.writeText(text);
    shareStatus.value = { result, message: 'コピーしました' };
  } catch {
    shareStatus.value = { result, message: '共有テキストをコピーできませんでした' };
  }
}

function getHelpSpeedFormula(pokemon, simulationConfig) {
  const subSkillSpeedBonus =
    (pokemon.subSkillNameList.includes('おてつだいスピードS') ? 0.07 : 0) +
    (pokemon.subSkillNameList.includes('おてつだいスピードM') ? 0.14 : 0);
  const helpBonus = Math.max(0, pokemon.speedBonus - subSkillSpeedBonus);
  const field = Field.map[simulationConfig.field] ?? Field.list[0];
  const berryName = pokemon.base?.berry?.name;
  let exSpeedRate = 1;

  if (field.ex && berryName) {
    if (simulationConfig.berryList[0] == berryName) {
      exSpeedRate = field.exBuff?.match?.speed ?? 1;
    } else if (!simulationConfig.berryList.includes(berryName)) {
      exSpeedRate = field.exBuff?.notMatch?.speed ?? 1;
    }
  }

  const resultSpeedRate = (1 - pokemon.speedBonus) * exSpeedRate;
  return {
    subSkillSpeedBonus: Math.round(subSkillSpeedBonus * 100),
    helpBonus: Math.round(helpBonus * 100),
    exSpeedRate: Math.round(exSpeedRate * 100),
    resultSpeedRate: Math.round(resultSpeedRate * 100),
  };
}

const pokemonMultiWorker = new MultiWorker(PokemonListSimulator, config.workerNum);
const teamMultiWorker = new MultiWorker(TeamSimulator, config.workerNum);
onBeforeUnmount(() => {
  closeFoodBagPopup?.();
  pokemonMultiWorker.close();
  teamMultiWorker.close();
});

async function pokemonAboutScoreSimulation(customConfig, progressCounter) {
  await evaluateTablePromise;

  return await PokemonBox.simulation(
    filterResult.value.pokemonList,
    pokemonMultiWorker,
    evaluateTable,
    customConfig,
    progressCounter,
  );
}

async function simulation() {
  asyncWatcher.run(async (progressCounter) => {
    let [stepA, stepC] = progressCounter.split(1, 8);

    let customConfig = JSON.parse(
      JSON.stringify({
        ...config,
        teamSimulation: {
          ...config.teamSimulation,
          beforeEnergy: beforeEnergy.value,
        },
      }),
    );

    if (config.foodUnlimited) {
      customConfig.foodDefaultNum = Object.fromEntries(Food.list.map((food) => [food.name, 9999]));
    }

    if (config.simulation.mode == 2) {
      customConfig.simulation.berryEnergyWeight = 0;
      customConfig.simulation.skillEnergyIgnore = 0;
      customConfig.simulation.shardWeight = 0;
    }

    if (targetDay.value != -1) {
      customConfig.simulation.shardToEnergy = getResearchShardToEnergy(
        customConfig,
        7 - targetDay.value,
      );
      customConfig.teamSimulation.day = targetDay.value;
      customConfig.teamSimulation.timeLength =
        targetHour.value != 24 ? targetHour.value / 24 : null;
    }
    customConfig.teamSimulation.initialCookingChange = initialCookingChange.value / 100;
    customConfig.teamSimulation.initialCookingPowerUp = initialCookingPowerUp.value;

    let pokemonList = await pokemonAboutScoreSimulation(customConfig, stepA);

    // 固定のポケモンと推論対象を選ぶ
    const fixedPokemonList = JSON.parse(JSON.stringify(pokemonList.filter((x) => x.box?.fix == 1)));
    let filteredTargetPokemonList = pokemonList.filter((x) => x.box?.fix == null);

    const pickup = 5 - new Set(fixedPokemonList.map((x) => x.box!.index)).size;

    // スコアの高い上位のみをピックアップ
    let sortedPokemonList;
    let targetPokemonList = [];

    if (config.simulation.mode != 2) {
      sortedPokemonList = filteredTargetPokemonList.toSorted((a, b) => b.bEpD - a.bEpD);
      targetPokemonList.push(
        ...sortedPokemonList.slice(0, customConfig.teamSimulation.maxRankBerry),
      );
      filteredTargetPokemonList = sortedPokemonList.slice(customConfig.teamSimulation.maxRankBerry);

      sortedPokemonList = filteredTargetPokemonList.toSorted((a, b) => b.fEpD - a.fEpD);
      targetPokemonList.push(
        ...sortedPokemonList.slice(0, customConfig.teamSimulation.maxRankFood),
      );
      filteredTargetPokemonList = sortedPokemonList.slice(customConfig.teamSimulation.maxRankFood);
    } else {
      sortedPokemonList = filteredTargetPokemonList.toSorted((a, b) => b.fEpD - a.fEpD);
      targetPokemonList.push(
        ...sortedPokemonList.slice(
          0,
          customConfig.teamSimulation.maxRankFood + customConfig.teamSimulation.maxRankBerry,
        ),
      );
      filteredTargetPokemonList = sortedPokemonList.slice(
        customConfig.teamSimulation.maxRankFood + customConfig.teamSimulation.maxRankBerry,
      );
    }

    sortedPokemonList = filteredTargetPokemonList.toSorted((a, b) => b.score - a.score);
    targetPokemonList.push(...sortedPokemonList.slice(0, customConfig.teamSimulation.maxRankAll));
    filteredTargetPokemonList = sortedPokemonList.slice(customConfig.teamSimulation.maxRankAll);

    sortedPokemonList = filteredTargetPokemonList.toSorted(
      (a, b) => b.energyPerDay - a.energyPerDay,
    );
    targetPokemonList.push(
      ...sortedPokemonList.slice(0, customConfig.teamSimulation.maxRankNotSupport),
    );
    filteredTargetPokemonList = sortedPokemonList.slice(
      customConfig.teamSimulation.maxRankNotSupport,
    );

    let targetNum = targetPokemonList.length;

    // げんき計算のキャッシュを効かせるため、ヒーラー、自身回復、その他の順にソート
    let healerTargetPokemonList = [];
    let selfHealerTargetPokemonList = [];
    let nonHealerTargetPokemonList = [];
    for (let pokemon of targetPokemonList) {
      if (pokemon.otherHeal) {
        healerTargetPokemonList.push(pokemon);
      } else if (pokemon.selfHeal) {
        selfHealerTargetPokemonList.push(pokemon);
      } else {
        nonHealerTargetPokemonList.push(pokemon);
      }
    }
    targetPokemonList = [
      ...healerTargetPokemonList,
      ...selfHealerTargetPokemonList,
      ...nonHealerTargetPokemonList,
    ];

    // タイプ指定があるのに対象ポケモンがターゲットに居なければ追加
    for (let berry of Berry.list) {
      if (
        customConfig.teamSimulation.require.typeNum[berry.type] &&
        !targetPokemonList.some((x) => x.base.type == berry.type)
      ) {
        const top = filteredTargetPokemonList.find((x) => x.base.type == berry.type);
        if (!top) {
          setSimulationResult([], customConfig);
          return;
        }
        targetPokemonList.push(top);
      }
    }

    targetPokemonList = JSON.parse(JSON.stringify(targetPokemonList));

    // 組み合わせをワーカースレッドごとに分割
    let combinationWorkerParameterList = new Array(customConfig.workerNum).fill(0).map((x) => ({
      sum: 0,
      topList: [],
    }));
    for (let i = 0; i <= targetNum - pickup; i++) {
      let combinationSize = 1;
      for (let j = 1; j <= pickup - 1; j++) {
        combinationSize *= targetNum - i - j;
        combinationSize /= j;
      }

      let min = null;
      for (let combinationWorkerParameter of combinationWorkerParameterList) {
        if (min == null || combinationWorkerParameter.sum < min.sum) {
          min = combinationWorkerParameter;
        }
      }
      min.sum += combinationSize;
      min.topList.push(i);
    }
    targetPokemonList.sort((a, b) => b.score - a.score);

    let bestResult = [];
    let workerResultList = new Array(customConfig.workerNum).fill(0).map(() => []);
    await teamMultiWorker.call(
      stepC,
      (i) => {
        return {
          type: 'simulate',
          targetNum,
          pickup,
          pattern: combinationWorkerParameterList[i].sum,
          topList: combinationWorkerParameterList[i].topList,

          fixedPokemonList,
          targetPokemonList,
          boxPokemonList: JSON.parse(JSON.stringify(loadedPokemonBoxList.value)),
          config: customConfig,
        };
      },
      (i, body, workerList) => {
        if (body.bestResult !== undefined) {
          workerResultList[i] = body.bestResult;

          bestResult = workerResultList
            .flat(1)
            .sort((a, b) => b.score - a.score)
            .slice(0, customConfig.teamSimulation.resultNum);
          if (bestResult[0]) {
            for (let worker of workerList) {
              worker.postMessage({
                type: 'border',
                border: bestResult[0].score,
              });
            }
          }
        }

        return body.progress;
      },
    );

    setSimulationResult(bestResult, customConfig);
  });

  gtag('event', 'simulation_team');
}

async function showEditPopup(pokemon) {
  await evaluateTablePromise;
  await Popup.show(EditPokemonPopup, {
    index: pokemon.box.index,
    evaluateTable,
    simulatedPokemonList: null,
  });

  loadedPokemonBoxList.value = PokemonBox.list;
}
</script>

<template>
  <div class="page">
    <div class="flex-row-start-start flex-wrap gap-5px">
      <CommonSetting />
    </div>

    <div class="flex-row-start-start flex-wrap gap-5px mt-5px">
      <SettingButton title="シミュレーション設定">
        <template #label>
          <div class="inline-flex-row-center">シミュレーション設定</div>
        </template>

        <SettingTable>
          <tr>
            <th rowspan="5">対象ポケモン</th>
            <th>きのみスコア</th>
            <td>
              <div>
                上位
                <InputNumber
                  type="number"
                  v-model="config.teamSimulation.maxRankBerry"
                  class="w-50px"
                />
                匹
              </div>
            </td>
          </tr>
          <tr>
            <th>食材スコア</th>
            <td>
              <div>
                上位
                <InputNumber
                  type="number"
                  v-model="config.teamSimulation.maxRankFood"
                  class="w-50px"
                />
                匹
              </div>
            </td>
          </tr>
          <tr>
            <th>総合スコア</th>
            <td>
              <div>
                上位
                <InputNumber
                  type="number"
                  v-model="config.teamSimulation.maxRankAll"
                  class="w-50px"
                />
                匹
              </div>
            </td>
          </tr>
          <tr>
            <th>サポート抜きスコア</th>
            <td>
              <div>
                上位
                <InputNumber
                  type="number"
                  v-model="config.teamSimulation.maxRankNotSupport"
                  class="w-50px"
                />
                匹
              </div>
            </td>
          </tr>
          <tr>
            <td colspan="2">
              <div class="w-250px">
                <small>
                  上記設定は重複しては選ばれず、例えばきのみスコアで選ばれたポケモンは後の3つにはヒットしません。<br />
                  必ず上記設定の合計の数が対象になります。<br />
                  ヒーラーなどは総合スコアが高く出ますが、ヒーラーばかりを対象にしても良い結果にならないので総合スコアの件数は少なめにした方が良い結果になりやすいです。
                </small>
              </div>
            </td>
          </tr>
          <tr>
            <th colspan="2">結果表示</th>
            <td>
              <div>
                上位
                <InputNumber
                  type="number"
                  v-model="config.teamSimulation.resultNum"
                  class="w-50px"
                />
                件
              </div>
            </td>
          </tr>
        </SettingTable>
      </SettingButton>

      <SettingButton title="除外フィルタ">
        <template #label>
          <div class="inline-flex-row-center">
            <template v-if="filterResult.excludeList.length == 0">除外なし</template>
            <template v-else>除外条件：{{ filterResult.excludeList.length }}匹</template>
          </div>
        </template>

        <div class="flex-column-start-start gap-5px">
          <PokemonFilterEditor v-model="config.simulation.filter" />
        </div>
      </SettingButton>

      <SettingButton title="チーム条件">
        <template #label>
          <div class="inline-flex-row-center">
            チーム条件：<span :class="{ caution: requireText != 'なし' }">{{ requireText }}</span>
          </div>
        </template>

        <SettingTable>
          <tr>
            <th>日中手伝い効率</th>
            <td>
              <div>
                <InputNumber
                  type="number"
                  class="w-80px"
                  v-model="config.teamSimulation.require.dayHelpRate"
                  max="222"
                />
                %以上(最大222%)
              </div>
            </td>
          </tr>
          <tr>
            <th>夜間手伝い効率</th>
            <td>
              <div>
                <InputNumber
                  type="number"
                  class="w-80px"
                  v-model="config.teamSimulation.require.nightHelpRate"
                  max="222"
                />
                %以上(最大222%)
              </div>
            </td>
          </tr>
          <tr>
            <th>睡眠EXPボーナス</th>
            <td>
              <div>
                <InputNumber
                  type="number"
                  class="w-80px"
                  v-model="config.teamSimulation.require.suiminExp"
                />
                匹以上
              </div>
            </td>
          </tr>
          <tr>
            <th>きのみとくい</th>
            <td>
              <div>
                <InputNumber
                  type="number"
                  class="w-80px"
                  v-model="config.teamSimulation.require.specialtyNum['きのみ']"
                />
                匹以上
              </div>
            </td>
          </tr>
          <tr>
            <th>食材とくい</th>
            <td>
              <div>
                <InputNumber
                  type="number"
                  class="w-80px"
                  v-model="config.teamSimulation.require.specialtyNum['食材']"
                />
                匹以上
              </div>
            </td>
          </tr>
          <tr>
            <th>スキルとくい</th>
            <td>
              <div>
                <InputNumber
                  type="number"
                  class="w-80px"
                  v-model="config.teamSimulation.require.specialtyNum['スキル']"
                />
                匹以上
              </div>
            </td>
          </tr>
          <tr v-for="berry in Berry.typeList">
            <th :style="{ color: berry.typeColor }">{{ berry.type }}</th>
            <td>
              <InputCheckbox
                :modelValue="config.teamSimulation.require.typeNum[berry.type] == 1"
                @update:modelValue="
                  config.teamSimulation.require.typeNum[berry.type] = $event ? 1 : 0
                "
                >1匹以上編成する</InputCheckbox
              >
            </td>
          </tr>
        </SettingTable>
      </SettingButton>

      <SettingButton title="その他チーム編成設定">
        <template #label>
          <div class="inline-flex-row-center">その他チーム編成設定</div>
        </template>

        <SettingTable>
          <tr>
            <th>エナジー内訳</th>
            <td>
              <InputCheckbox v-model="config.teamSimulation.result.detail"
                >エナジー内訳</InputCheckbox
              >
            </td>
          </tr>
          <tr>
            <th>食材情報</th>
            <td>
              <InputCheckbox v-model="config.teamSimulation.result.food">食材情報</InputCheckbox>
            </td>
          </tr>
          <tr>
            <th>スマホ読取</th>
            <td>
              <InputCheckbox v-model="config.teamSimulation.showFoodBagPhoneCapture"
                >食材数をスマホから読み取るボタンを表示</InputCheckbox
              >
              <small
                >Android端末限定でかつ<a href="android-screenshot-to-clipboard.zip" target="_blank"
                  >最新版の専用exe</a
                >の導入、およびChrome/Edgeが必要です</small
              >
            </td>
          </tr>
        </SettingTable>
      </SettingButton>
    </div>

    <div class="simulation-content flex-column-start-start w-100 mt-5px gap-5px">
      <SettingList class="align-self-stretch">
        <div>
          <label>現在のエナジー</label>
          <div><InputNumber type="number" v-model="beforeEnergy" /></div>
        </div>

        <div>
          <label>曜日</label>
          <div>
            <InputSelect v-model.number="targetDay">
              <option value="-1">1週間</option>
              <option v-for="(weekday, day) in weekdayList" :key="day" :value="day">
                {{ weekday }}
              </option>
            </InputSelect>
          </div>
        </div>

        <div>
          <label>時間</label>
          <div>
            <div>
              <InputNumber
                v-if="targetDay != -1"
                type="number"
                v-model="targetHour"
                class="w-40px"
              />
              <InputNumber
                v-if="targetDay == -1"
                type="number"
                :model-value="168"
                class="w-40px"
                disabled
              />
              時間
            </div>
          </div>
        </div>

        <div>
          <label>料理</label>
          <div>
            <div>
              <InputNumber
                v-if="targetDay != -1"
                type="number"
                v-model="config.teamSimulation.cookingNum"
                class="w-50px"
                showSpinner
              />
              <InputNumber
                v-if="targetDay == -1"
                type="number"
                :model-value="21"
                class="w-50px"
                disabled
                showSpinner
              />
              食分
            </div>
            <div class="w-150px">
              <small> 翌朝の料理分も集めておきたい場合は4にしてください </small>
            </div>
          </div>
        </div>

        <div>
          <label>料理チャンス</label>
          <div>
            <div>
              <InputNumber type="number" v-model="initialCookingChange" class="w-50px" />
              %
            </div>
          </div>
        </div>

        <div>
          <label>料理パワーアップ</label>
          <div>
            <div>
              <InputNumber type="number" v-model="initialCookingPowerUp" class="w-50px" />
            </div>
          </div>
        </div>

        <div>
          <label>余った食材の評価</label>
          <div>
            <div>
              <div class="flex-row-start-start gap-10px">
                <InputRadio v-model="config.simulation.remainFoodMode" :value="0"
                  >隙間に詰める</InputRadio
                >
                <div class="flex-column-start-start gap-5px">
                  <InputRadio v-model="config.simulation.remainFoodMode" :value="1"
                    >以下割合で換算</InputRadio
                  >
                  <div class="ml-16px">
                    <InputNumber
                      v-model="config.simulation.remainFoodRate"
                      type="number"
                      percent
                      class="w-50px"
                    />
                    %
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>

        <div>
          <label>モード</label>
          <div>
            <div class="flex-row gap-10px">
              <InputRadio v-model="config.simulation.mode" :value="0">通常</InputRadio>
              <InputRadio v-model="config.simulation.mode" :value="1"
                >料理育成(カンスト除外のみ)</InputRadio
              >
              <InputRadio v-model="config.simulation.mode" :value="2"
                >料理育成(料理以外無視)</InputRadio
              >
            </div>
            <small> </small>
          </div>
        </div>
      </SettingList>

      <SettingList class="align-self-stretch">
        <div class="flex-110 w-100 flex-column-start-stretch">
          <label>所持食材</label>
          <div>
            <div class="default-food-list">
              <div v-for="food in Food.list" class="flex-row-start-center">
                <label class="w-80px">{{ food.name }}</label>
                <label>：</label>
                <div>
                  <InputNumber
                    v-if="!config.foodUnlimited"
                    type="number"
                    class="w-40px"
                    :model-value="config.foodDefaultNum[food.name]"
                    @update:model-value="config.foodDefaultNum[food.name] = $event ?? 0"
                  />
                  <InputNumber v-else type="number" class="w-40px" :model-value="9999" disabled />
                </div>
              </div>
              <div class="flex-row-start-center flex-wrap gap-5px">
                <FormButton
                  type="button"
                  :disabled="config.foodUnlimited"
                  @click="resetFoodQuantities"
                >
                  すべて0にする
                </FormButton>
                <InputCheckbox v-model="config.foodUnlimited">食材無制限</InputCheckbox>
              </div>
            </div>
          </div>
        </div>
      </SettingList>

      <div class="flex-row-start-center flex-wrap gap-5px">
        <FormButton class="execute" :disabled="foodBagBusy" @click="simulation">
          シミュレーション実行
        </FormButton>
        <InputFile ref="foodBagImageInput" hidden accept="image/*" @change="readFoodBagImage" />
        <FormButton type="button" :disabled="foodBagBusy" @click="selectFoodBagImage">
          食材バッグのスクショから読取
        </FormButton>
        <FormButton
          v-if="config.teamSimulation.showFoodBagPhoneCapture"
          type="button"
          :disabled="foodBagBusy"
          @click="captureFoodBagFromPhone"
        >
          スマホ画面から読取
        </FormButton>
      </div>

      <AsyncWatcherArea
        class="flex-column-start-stretch w-100 simulation-result"
        :asyncWatcher="asyncWatcher"
      >
        <div class="scroll-area flex-column-start-stretch w-100 gap-10px">
          <BaseAlert v-if="showingLastSimulationResult">
            {{
              lastSimulationTime
                ? `現在表示されているのは前回(${lastSimulationTime})の実行結果です。`
                : '現在表示されているのは前回の実行結果です。'
            }}
          </BaseAlert>
          <template v-for="(result, i) in simulationResult.teamList">
            <ToggleArea :open="i == 0" class="w-100">
              <template #headerText>
                {{ i + 1 }}: {{ Math.round(result.score).toLocaleString() }} (最終エナジー:{{
                  Math.round(result.energy).toLocaleString()
                }})
                <HelpButton
                  class="ml-5px"
                  title="スコア"
                  markdown="
                  スコアは「エナジー✕(100% + 追加ゆめのかけら ÷ エナジーによるゆめのかけら ✕ ゆめのかけら評価倍率)」です。
                  追加ゆめのかけらにはリサーチイベントによる増減分を含み、分母にはイベント適用前のリサーチ分とランク上限時のEXP変換分を使います。
                "
                />
                <span class="ml-5px mr-5px flex-row-end-stretch gap-5px flex-10">
                  <FormButton
                    class="share-button flex-row-start-center"
                    type="button"
                    aria-label="Xで共有"
                    title="Xで共有"
                    @click.stop="shareTeamOnX(result)"
                  >
                    <img class="share-icon" src="@/img/x.svg" alt="" />
                  </FormButton>
                  <FormButton
                    class="share-button flex-row-start-center gap-5px"
                    type="button"
                    @click.stop="shareTeam(result)"
                  >
                    <svg class="share-icon" viewBox="0 0 24 24" aria-hidden="true">
                      <path :d="mdiShareVariant" fill="currentColor" />
                    </svg>
                    共有
                  </FormButton>
                </span>
                <span v-if="shareStatus?.result === result" class="ml-5px" role="status">
                  {{ shareStatus.message }}
                </span>
              </template>

              <div class="mobile-result-summary gap-10px">
                <SettingGroup title="編成">
                  <div class="flex-column-start-stretch gap-10px">
                    <template v-for="(pokemon, index) in result.pokemonList" :key="index">
                      <section
                        v-if="pokemon.base.name != 'ナイトキャップピカチュウ'"
                        class="mobile-pokemon"
                      >
                        <div class="flex-row-start-center gap-5px mobile-pokemon-name">
                          <span>{{ index + 1 }}:</span>
                          <NameLabel :pokemon="pokemon" />
                          <template v-if="pokemon.box?.fix == 1">(固定)</template>
                          <svg
                            v-if="!showingLastSimulationResult && pokemon.box?.index"
                            viewBox="0 0 100 100"
                            width="16"
                            @click="showEditPopup(pokemon)"
                            class="flex-00"
                          >
                            <path
                              d="M0,100 L0,80 L60,20 L80,40 L20,100z M65,15 L80,0 L100,20 L85,35z"
                              fill="#888"
                            />
                          </svg>
                        </div>
                        <dl class="mobile-pokemon-info">
                          <dt>Lv</dt>
                          <dd><LvLabel :pokemon="pokemon" /></dd>
                          <template
                            v-if="
                              simulationResult.simulation.fix &&
                              simulationResult.simulation.fixResourceMode != 0
                            "
                          >
                            <dt>使用アメ</dt>
                            <dd>{{ pokemon.useCandy?.toLocaleString() }}</dd>
                            <dt>使用ゆめのかけら</dt>
                            <dd>{{ pokemon.useShard?.toLocaleString() }}</dd>
                          </template>
                          <dt>食材</dt>
                          <dd><FoodList :pokemon="pokemon" /></dd>
                          <dt>サブスキル</dt>
                          <dd><SubSkillLabelList :pokemon="pokemon" /></dd>
                          <dt>せいかく</dt>
                          <dd><NatureInfo :nature="pokemon.nature" /></dd>
                        </dl>
                      </section>
                    </template>
                  </div>
                </SettingGroup>
                <SettingGroup title="作る料理">
                  <div class="flex-column-start-stretch gap-5px">
                    <div
                      v-for="[name, num] in getCookingCounts(result.cookingList)"
                      :key="name"
                      class="mobile-cooking-count"
                    >
                      <span>{{ name }}</span
                      ><span>{{ num }}食</span>
                    </div>
                    <div v-if="result.cookingList.length == 0">なし</div>
                  </div>
                </SettingGroup>
              </div>

              <div class="result-table-scroll">
                <DesignTable>
                  <colgroup>
                    <col class="result-first-header-column" />
                    <col class="result-second-header-column" />
                    <col v-for="pokemon in result.pokemonList" class="result-pokemon-column" />
                    <col />
                  </colgroup>
                  <thead>
                    <tr>
                      <th></th>
                      <th></th>
                      <th v-for="i in result.pokemonList.length">{{ i }}</th>
                      <th>合計</th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr>
                      <th
                        class="vertical"
                        :rowspan="
                          (config.teamSimulation.result.detail ? 13 : 10) +
                          (simulationResult.simulation.fix &&
                          simulationResult.simulation.fixResourceMode != 0
                            ? 2
                            : 0)
                        "
                      >
                        編成
                      </th>
                      <th class="white-space-nowrap">名前</th>
                      <td v-for="pokemon in result.pokemonList">
                        <div class="flex-row-start-center gap-5px">
                          <NameLabel :pokemon="pokemon" />
                          <template v-if="pokemon.box?.fix == 1">(固定)</template>
                          <svg
                            v-if="!showingLastSimulationResult && pokemon.box?.index"
                            viewBox="0 0 100 100"
                            width="16"
                            @click="showEditPopup(pokemon)"
                            class="flex-00"
                          >
                            <path
                              d="M0,100 L0,80 L60,20 L80,40 L20,100z M65,15 L80,0 L100,20 L85,35z"
                              fill="#888"
                            />
                          </svg>
                        </div>
                      </td>
                      <td></td>
                    </tr>
                    <tr>
                      <th>Lv</th>
                      <td v-for="pokemon in result.pokemonList"><LvLabel :pokemon="pokemon" /></td>
                      <td></td>
                    </tr>

                    <template
                      v-if="
                        simulationResult.simulation.fix &&
                        simulationResult.simulation.fixResourceMode != 0
                      "
                    >
                      <tr>
                        <th>使用アメ</th>
                        <td v-for="pokemon in result.pokemonList" class="text-align-right">
                          {{ pokemon.useCandy?.toLocaleString() }}
                        </td>
                        <td></td>
                      </tr>
                      <tr>
                        <th>使用ゆめのかけら</th>
                        <td v-for="pokemon in result.pokemonList" class="text-align-right">
                          {{ pokemon.useShard?.toLocaleString() }}
                        </td>
                        <td></td>
                      </tr>
                    </template>

                    <tr>
                      <th>食材</th>
                      <td v-for="pokemon in result.pokemonList">
                        <FoodList :pokemon="pokemon" />
                      </td>
                      <td></td>
                    </tr>

                    <tr>
                      <th>サブスキル</th>
                      <td v-for="pokemon in result.pokemonList">
                        <SubSkillLabelList class="sub-skill-list" :pokemon="pokemon" />
                      </td>
                      <td></td>
                    </tr>
                    <tr>
                      <th>せいかく</th>
                      <td v-for="pokemon in result.pokemonList">
                        <NatureInfo v-if="pokemon" :nature="pokemon.nature" />
                      </td>
                      <td></td>
                    </tr>
                    <tr v-if="config.teamSimulation.result.detail">
                      <th>おてスピ</th>
                      <td
                        v-for="pokemon in result.pokemonList"
                        class="text-align-right white-space-nowrap"
                      >
                        <template v-if="pokemon.base.name != 'ナイトキャップピカチュウ'">
                          <template
                            v-for="formula in [
                              getHelpSpeedFormula(pokemon, simulationResult.simulation),
                            ]"
                          >
                            <span class="fs-10px">
                              (100%
                              <template v-if="formula.subSkillSpeedBonus">
                                - <ruby>{{ formula.subSkillSpeedBonus }}%<rt>サブスキル</rt></ruby>
                              </template>
                              <template v-if="formula.helpBonus">
                                - <ruby>{{ formula.helpBonus }}%<rt>おてボ</rt></ruby>
                              </template>
                              )
                              <template v-if="formula.exSpeedRate != 100">
                                <br />×
                                <ruby>
                                  <span
                                    :class="{
                                      'help-speed-ex-lower': formula.exSpeedRate < 100,
                                      'help-speed-ex-higher': formula.exSpeedRate > 100,
                                    }"
                                    >{{ formula.exSpeedRate }}%</span
                                  >
                                  <rt>EX</rt>
                                </ruby>
                              </template>
                            </span>
                            <br />= {{ formula.resultSpeedRate }}%
                          </template>
                        </template>
                      </td>
                      <td></td>
                    </tr>
                    <!-- <tr v-if="config.teamSimulation.result.detail">
                    <th>げんき回復</th>
                    <td v-for="pokemon in result.pokemonList" class="text-align-right">
                      <template v-if="pokemon">
                        {{ Math.round(pokemon.healEffect * 100).toLocaleString() }}
                      </template>
                    </td>
                    <td></td>
                  </tr> -->
                    <tr v-if="config.teamSimulation.result.detail">
                      <th>日中手伝い倍率</th>
                      <td v-for="pokemon in result.pokemonList" class="text-align-right">
                        <template v-if="pokemon.dayHelpRate">
                          {{ Math.round(pokemon.dayHelpRate * 100).toLocaleString() }}%
                        </template>
                      </td>
                      <td></td>
                    </tr>
                    <tr v-if="config.teamSimulation.result.detail">
                      <th>夜間手伝い倍率</th>
                      <td v-for="pokemon in result.pokemonList" class="text-align-right">
                        <template v-if="pokemon.nightHelpRate">
                          {{ Math.round(pokemon.nightHelpRate * 100).toLocaleString() }}%
                        </template>
                      </td>
                      <td></td>
                    </tr>
                    <tr>
                      <th>きのみ</th>
                      <td v-for="pokemon in result.pokemonList" class="text-align-right">
                        {{ Math.round(pokemon.bEpD).toLocaleString() }}
                      </td>
                      <td class="text-align-right">
                        {{
                          Math.round(
                            result.pokemonList.reduce((a, pokemon) => a + pokemon.bEpD, 0),
                          ).toLocaleString()
                        }}
                      </td>
                    </tr>
                    <tr>
                      <th>スキル</th>
                      <td v-for="pokemon in result.pokemonList" class="text-align-right">
                        <template v-if="pokemon.base.skill?.name"
                          >{{ pokemon.base.skill?.name }}(Lv{{ pokemon.fixedSkillLv }})</template
                        >
                      </td>
                      <td class="text-align-right"></td>
                    </tr>
                    <tr>
                      <th>スキル回数</th>
                      <td v-for="pokemon in result.pokemonList" class="text-align-right">
                        <template v-if="pokemon.skillPerDay">
                          {{ pokemon.skillPerDay.toFixed(1) }}
                        </template>
                      </td>
                      <td class="text-align-right"></td>
                    </tr>
                    <tr>
                      <th>スキルエナジー</th>
                      <td v-for="pokemon in result.pokemonList" class="text-align-right">
                        <template v-if="pokemon.skillEnergyPerDay">
                          {{ Math.round(pokemon.skillEnergyPerDay).toLocaleString() }}
                        </template>
                      </td>
                      <td class="text-align-right">
                        {{
                          Math.round(
                            result.pokemonList.reduce(
                              (a, pokemon) => a + pokemon.skillEnergyPerDay,
                              0,
                            ),
                          ).toLocaleString()
                        }}
                      </td>
                    </tr>
                    <tr>
                      <th>ゆめのかけら</th>
                      <td v-for="pokemon in result.pokemonList" class="text-align-right">
                        <template v-if="pokemon.shardBonus">{{
                          Math.round(pokemon.shardBonus).toLocaleString()
                        }}</template>
                      </td>
                      <td class="text-align-right">
                        {{
                          Math.round(
                            result.pokemonList.reduce((a, pokemon) => a + pokemon.shard, 0),
                          ).toLocaleString()
                        }}
                      </td>
                    </tr>
                    <tr>
                      <th colspan="2">料理</th>
                      <td :colspan="result.pokemonList.length">
                        <template v-if="!config.teamSimulation.result.detail">
                          {{
                            getCookingCounts(result.cookingList)
                              .map(([name, num]) => `${name}x${num}`)
                              .join(' / ')
                          }}
                        </template>
                        <template v-else>
                          <div v-for="cooking in result.cookingList">
                            {{ cooking.cooking.name }}
                            鍋{{ cooking.potSize }}
                            (
                            {{ Math.round(cooking.cooking.energy).toLocaleString() }}
                            × {{ Math.round(cooking.cooking.recipeLvBonus * 100) }}%(Lv) ×
                            {{ Math.round(cooking.successPower * 100) }}%(大成功)
                            <template v-if="cooking.addEnergy > 0"
                              >＋
                              {{ Math.round(cooking.addEnergy).toLocaleString() }}(追加)</template
                            >
                            ) ×
                            {{ Math.round(simulationResult.simulation.cookingWeight * 100) }}%(設定)
                            ＝ {{ Math.round(cooking.energy).toLocaleString() }}エナジー
                          </div>
                        </template>
                      </td>
                      <td class="text-align-right">
                        {{
                          Math.round(
                            result.cookingList.reduce((a, x) => a + x.energy, 0),
                          ).toLocaleString()
                        }}
                      </td>
                    </tr>
                    <tr>
                      <th colspan="2">残り食材</th>
                      <td :colspan="result.pokemonList.length + 1" class="text-align-right">
                        {{ result.remainFoodEnergy?.toFixed(1) }}
                      </td>
                    </tr>
                    <tr>
                      <th rowspan="2">エナジー</th>
                      <th>エナジー</th>
                      <td :colspan="result.pokemonList.length + 1" class="text-align-right">
                        {{ Math.round(result.rawEnergy).toLocaleString() }}
                      </td>
                    </tr>
                    <tr>
                      <th>FB込み</th>
                      <td :colspan="result.pokemonList.length + 1" class="text-align-right">
                        {{
                          Math.round(
                            result.rawEnergy * (1 + simulationResult.fieldBonus / 100),
                          ).toLocaleString()
                        }}
                      </td>
                    </tr>
                    <tr>
                      <th rowspan="4">ゆめかけ</th>
                      <th>リサーチ</th>
                      <td :colspan="result.pokemonList.length + 1" class="text-align-right">
                        {{ Math.round(result.energyShard).toLocaleString() }}
                      </td>
                    </tr>
                    <tr>
                      <th>リサーチEXP変換</th>
                      <td :colspan="result.pokemonList.length + 1" class="text-align-right">
                        {{ Math.round(result.researchExp ?? 0).toLocaleString() }}
                      </td>
                    </tr>
                    <tr>
                      <th>ボーナス</th>
                      <td :colspan="result.pokemonList.length + 1" class="text-align-right">
                        {{ Math.round(result.bonusShard).toLocaleString() }}
                      </td>
                    </tr>
                    <tr>
                      <th>スキル</th>
                      <td :colspan="result.pokemonList.length + 1" class="text-align-right">
                        {{ Math.round(result.skillShard).toLocaleString() }}
                      </td>
                    </tr>
                    <tr>
                      <th colspan="2">スコア</th>
                      <td :colspan="result.pokemonList.length + 1" class="text-align-right">
                        {{ Math.round(result.score).toLocaleString() }}
                      </td>
                    </tr>

                    <template v-if="config.teamSimulation.result.food">
                      <tr v-for="(food, i) in Food.list" v-if="config.teamSimulation.result.food">
                        <th class="vertical" :rowspan="Food.list.length" v-if="i == 0">食材</th>
                        <th><img :src="food.img" /></th>
                        <td v-for="pokemon in result.pokemonList" class="text-align-right">
                          <template v-if="pokemon[food.name] ?? 0">{{
                            (pokemon[food.name] ?? 0).toFixed(1)
                          }}</template>
                        </td>
                        <td class="white-space-nowrap">
                          {{ result.defaultFoodNum?.[food.name].toFixed(1) }}
                          <span v-if="result.addFoodNum?.[food.name]" class="plus">
                            + {{ result.addFoodNum?.[food.name].toFixed(1) }}</span
                          >
                          <span v-if="result.useFoodNum?.[food.name]" class="minus">
                            - {{ result.useFoodNum?.[food.name].toFixed(1) }}</span
                          >
                          = {{ result.foodNum?.[food.name].toFixed(1) }}
                        </td>
                      </tr>
                    </template>
                  </tbody>
                </DesignTable>
              </div>
            </ToggleArea>
          </template>
          <BaseAlert v-if="simulationResult.teamList.length == 0">
            シミュレーションの結果がここに表示されます
          </BaseAlert>
        </div>
      </AsyncWatcherArea>
    </div>
  </div>
</template>

<style lang="scss" scoped>
.page {
  display: flex;
  flex-direction: column;
  height: 100%;

  .setting-button {
    img {
      width: 1.2em;
      height: 1.2em;
      line-height: 0;
      margin: 0;
    }

    .caution {
      color: yellow;
    }
  }

  .default-food-list {
    display: flex;
    flex-wrap: wrap;
    gap: 1px 5px;
    // display: grid;
    // grid-template-columns: repeat(auto-fill, 100px 1em 50px);
    align-items: center;

    label {
      text-align: right;
    }

    input {
      margin-right: 10px;
    }
  }

  .simulation-content {
    flex: 1 1 0;
  }

  .simulation-result {
    flex: 1 1 100px;
    border: 1px #ccc solid;
    border-radius: 5px;
    padding: 5px;
    overflow: hidden;

    .scroll-area {
      flex: 1 1 0;
      overflow: auto;
    }

    .toggle-area {
      flex: 0 0 auto;
      min-width: 0;
      max-width: 1100px;
    }

    .share-button {
      font-size: 1rem;
    }

    .share-icon {
      width: 1em;
      height: 1em;
      margin: 0;
    }

    .mobile-result-summary {
      display: none;
    }

    .result-table-scroll {
      max-width: 100%;
      overflow-x: auto;
    }

    .result-table-scroll table {
      --result-first-header-column-width: 60px;
      --result-second-header-column-width: 90px;
      width: max-content;
      min-width: 100%;
      border-collapse: separate;
      border-spacing: 0;

      .result-first-header-column {
        width: var(--result-first-header-column-width);
      }

      .result-second-header-column {
        width: var(--result-second-header-column-width);
      }

      .result-pokemon-column {
        width: 110px;
      }

      thead th:first-child,
      tbody th.vertical,
      tbody th[rowspan] {
        position: sticky;
        left: 0;
        z-index: 2;
        width: var(--result-first-header-column-width);
        min-width: var(--result-first-header-column-width);
        max-width: var(--result-first-header-column-width);
      }

      tbody th[colspan='2'] {
        position: sticky;
        left: 0;
        z-index: 2;
        width: calc(
          var(--result-first-header-column-width) + var(--result-second-header-column-width)
        );
        min-width: calc(
          var(--result-first-header-column-width) + var(--result-second-header-column-width)
        );
        max-width: calc(
          var(--result-first-header-column-width) + var(--result-second-header-column-width)
        );
      }

      thead th:nth-child(2),
      tbody th:not(.vertical):not([rowspan]):not([colspan]) {
        position: sticky;
        left: var(--result-first-header-column-width);
        z-index: 2;
        width: var(--result-second-header-column-width);
        min-width: var(--result-second-header-column-width);
        max-width: var(--result-second-header-column-width);
        white-space: normal;
        overflow-wrap: anywhere;
      }

      th {
        font-weight: bold;
      }
      td {
        border-color: #000;
        border-style: solid;
        border-width: 0 1px 1px 0;
        vertical-align: middle;
        padding: 2px 3px;
      }

      thead tr:first-child > * {
        border-top-width: 1px;
      }

      thead tr:first-child > :first-child,
      tbody th.vertical,
      tbody th[rowspan],
      tbody th[colspan='2'] {
        border-left-width: 1px;
      }

      th {
        font-weight: bold;
        white-space: nowrap;
      }

      img {
        width: 24px;
        line-height: 1;
        vertical-align: middle;
        background-color: #fff;
        border-radius: 5px;
        margin: 0 auto;
      }

      .plus {
        color: #d40063;
      }

      .minus {
        color: #000f9b;
      }

      .number {
        text-align: right;
      }

      .sub-skill-list {
        display: flex;
      }

      .help-speed-ex-lower {
        color: red;
      }

      .help-speed-ex-higher {
        color: blue;
      }
    }
  }
}

@media (max-width: 600px), (max-width: 900px) and (max-height: 500px) {
  .page {
    overflow-y: auto;

    // スマートフォンでは結果領域の高さを固定せず、設定から結果までページ全体で縦スクロールする。
    .simulation-content {
      flex: 0 0 auto;
    }

    .simulation-result {
      flex: 0 0 auto;
      overflow: visible;

      .mobile-result-summary {
        display: flex;
        flex-direction: column;
        margin-bottom: 10px;
        overflow-wrap: anywhere;
      }

      .mobile-pokemon + .mobile-pokemon {
        border-top: 1px solid var(--color-line);
        padding-top: 10px;
      }

      .mobile-pokemon-name {
        flex-wrap: wrap;
        font-weight: bold;
      }

      .mobile-pokemon-info {
        display: grid;
        grid-template-columns: auto minmax(0, 1fr);
        align-items: center;
        gap: 5px 10px;
        margin-top: 5px;

        dt {
          color: var(--color-muted);
        }

        dd {
          min-width: 0;
        }

        .food-list {
          justify-content: flex-start;
        }
      }

      .mobile-cooking-count {
        display: flex;
        justify-content: space-between;
        gap: 10px;

        > :last-child {
          flex-shrink: 0;
        }
      }

      .scroll-area {
        flex: 0 0 auto;
        overflow-x: auto;
        overflow-y: visible;
      }
    }
  }
}
</style>
