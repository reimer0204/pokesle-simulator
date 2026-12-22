<script setup lang="ts">
import { mdiShareVariant } from '@mdi/js';
import type { SimulatedPokemon } from '@/type';
import { searchPresets, searchTeams, useFullSearch } from '../models/simulation/team-search';
import { calculateCandidateScore, teamShardRate } from '../models/simulation/team-score';
import { getFieldSetting, getResearchShardRate, getResearchSleepScore } from '../models/field-setting';
import BaseAlert from '../components/alert/base-alert.vue';
import CommonSetting from '../components/common-setting.vue';
import EditPokemonPopup from '../components/pokemon-edit-popup.vue';
import { useFoodBagReader } from '../models/ocr/use-food-bag-reader';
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
const cookingMode = computed({
  // 旧モード2もカンストした料理を除外していた。
  get: () => (config.simulation.mode === 2 ? 1 : config.simulation.mode),
  set: (value: number) => {
    config.simulation.mode = value;
  },
});
const scoreFields = [
  { key: 'energy', label: 'エナジー', percent: true },
  { key: 'cooking', label: '料理', percent: true },
  { key: 'shard', label: 'ゆめかけ', percent: true },
  { key: 'candy', label: 'アメ', percent: false },
] as const;
const scoreHelp =
  'きのみとスキルには「エナジー」、料理と残り食材には「料理」の割合を掛けます。FB適用後にアメの獲得数×単価を加えた値がスコア(エナジー)です。\n「ゆめかけ」は0%でスコア(エナジー)のみ、100%でかけら合計のみを評価します。50%では両者を半分ずつ評価します。\nかけら合計は、曜日・睡眠スコア・フィールド効率・イベント倍率・ランク上限時のEXP変換を反映したリサーチ報酬を基にエナジー換算します。報酬率が0のときは1個1点です。';
const shardRows = [
  ['energyShard', 'リサーチ'],
  ['researchExp', 'リサーチEXP変換'],
  ['shardBonus', 'ゆめのかけらボーナス'],
  ['researchExpBonus', 'リサーチEXPボーナス'],
  ['skillShard', 'スキル'],
] as const;

function setScoreWeight(key: typeof scoreFields[number]['key'], value: number | null) {
  config.teamSimulation.scoreWeights[key] = key === 'shard'
    ? Math.min(1, Math.max(0, value ?? 0))
    : value ?? 0;
}

function normalizeShardInput(event: Event) {
  const input = event.target as HTMLInputElement;
  if (input.value === '' || input.validity.rangeOverflow || input.validity.rangeUnderflow) {
    input.value = String(Number((config.teamSimulation.scoreWeights.shard * 100).toFixed(6)));
  }
}

function formatScore(value: number, digits = 0) {
  return value.toLocaleString('ja-JP', { maximumFractionDigits: digits });
}
const foodBagImageInput = ref<{ click: () => void } | null>(null);
const { foodBagBusy, readFoodBagImage, captureFoodBagFromPhone } = useFoodBagReader(simulation);

const loadedPokemonBoxList = ref(PokemonBox.list);

function resetFoodQuantities() {
  for (const food of Food.list) config.foodDefaultNum[food.name] = 0;
}

function selectFoodBagImage() {
  foodBagImageInput.value?.click();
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
  research?: {
    dailyEnergy: number;
    sleepScore: number;
    efficiency: number;
    eventRate: number;
    rankMax: boolean;
  };
};

function bonusFormula(result: SimulationResult['teamList'][number], key: 'shardBonus' | 'researchExpBonus') {
  const { day, research } = simulationResult.value;
  const exp = key === 'researchExpBonus';
  const bonus = exp ? `9% × ${result.researchExpBonusCount}` : `6% × ${result.shardBonusCount}`;
  // 以前の保存結果には当日分の報酬と対象数だけが残っている。
  if (!research) {
    return `${formatScore(exp ? result.todayResearchExp : result.todayShard, 2)} × ${bonus}`;
  }
  if (exp && !research.rankMax) return 'ランク上限未到達のためEXP変換なし';
  const energy = formatScore(result.energy);
  const base = day == null
    ? `${energy} × 4`
    : `(${formatScore(research.dailyEnergy)} × ${day} ＋ ${energy})`;
  const rate = exp ? '÷ 2' : `× ${formatScore(research.eventRate, 6)}`;
  return `${base} × ${formatScore(research.sleepScore, 4)} ÷ ${formatScore(research.efficiency)} ${rate} × ${bonus}`;
}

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
    research: {
      dailyEnergy: customConfig.teamSimulation.dailyEnergy ?? 0,
      sleepScore: getResearchSleepScore(customConfig),
      efficiency: getFieldSetting(customConfig).shardEfficiency,
      eventRate: customConfig.simulation.eventBonus.research?.shard ?? 1,
      rankMax: customConfig.simulation.researchRankMax,
    },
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

async function automaticSearch(
  customConfig: typeof config,
  fixed: SimulatedPokemon[],
  candidates: SimulatedPokemon[],
  pickup: number,
  progress: { set: (value: number) => void; setName: (name: string) => void },
) {
  const settings = customConfig.teamSimulation;
  const recipes = Cooking.evaluateLvList(customConfig)
    .filter(
      (c) =>
        c.enable &&
        c.foodNum > 0 &&
        (!customConfig.simulation.cookingType || c.type === customConfig.simulation.cookingType),
    )
    .sort((a, b) => b.fixEnergy - a.fixEnergy);
  const initial = {
    type: 'simulate',
    search: true,
    pickup,
    config: customConfig,
    fixedPokemonList: fixed,
    targetPokemonList: JSON.parse(JSON.stringify(candidates)),
    boxPokemonList: JSON.parse(JSON.stringify(loadedPokemonBoxList.value)),
  };
  let initialized = false;
  async function runBatch(indices: Uint32Array, finish: boolean) {
    const count = indices.length / pickup;
    const results = await teamMultiWorker.call(null, (i: number, threads: number) => ({
      ...(initialized ? { type: 'searchBatch' } : initial),
      finish,
      indices: indices.slice(
        Math.floor((count * i) / threads) * pickup,
        Math.floor((count * (i + 1)) / threads) * pickup,
      ),
    }));
    initialized = true;
    return results;
  }
  progress.setName(
    useFullSearch(candidates.length, pickup, settings)
      ? '全候補を総当たりしています'
      : '自動探索しています',
  );
  const winners = await searchTeams(
    {
      settings,
      candidates,
      fixed,
      recipes,
      stock: customConfig.foodDefaultNum,
      potSize: customConfig.simulation.potSize,
      campTicket: customConfig.simulation.campTicket,
    },
    async (indices) => {
      const scores = new Float64Array(indices.length / pickup);
      let offset = 0;
      for (const batch of await runBatch(indices, false)) {
        scores.set(batch, offset);
        offset += batch.length;
      }
      return scores;
    },
    (value) => progress.set(value * 0.98),
  );

  if (!initialized) return [];
  // 同じ個体の固定パターンも含め、表示に必要な上位だけ詳細を作り直す。
  if (settings.refineCooking) progress.setName('上位編成の料理を再検討しています');
  const results: SimulationResult['teamList'][] = await runBatch(
    Uint32Array.from(winners.flat()),
    true,
  );
  progress.set(1);
  return results
    .flat()
    .sort((a, b) => b.score - a.score)
    .slice(0, settings.resultNum);
}

async function simulation() {
  asyncWatcher.run(async (progressCounter) => {
    let [stepA, stepC] = progressCounter.split(1, 8);

    const customConfig = config.clone();
    const weights = customConfig.teamSimulation.scoreWeights;
    customConfig.teamSimulation.resultNum = Math.max(
      1,
      customConfig.teamSimulation.resultNum ?? 10,
    );
    customConfig.simulation.shardWeight = 0;

    if (config.foodUnlimited) {
      customConfig.foodDefaultNum = Object.fromEntries(Food.list.map((food) => [food.name, 9999]));
    }

    if (targetDay.value != -1) {
      customConfig.teamSimulation.day = targetDay.value;
      customConfig.teamSimulation.timeLength =
        targetHour.value != 24 ? targetHour.value / 24 : null;
    }
    customConfig.teamSimulation.initialCookingChange = initialCookingChange.value / 100;
    customConfig.teamSimulation.initialCookingPowerUp = initialCookingPowerUp.value;

    const pokemonList: SimulatedPokemon[] = await pokemonAboutScoreSimulation(customConfig, stepA);
    const fieldBonus = getFieldSetting(customConfig).bonus;
    const rate = teamShardRate(
      customConfig.teamSimulation.day, getResearchShardRate(customConfig),
      customConfig.simulation.eventBonus.research?.shard ?? 1, customConfig.simulation.researchRankMax,
    );
    // 候補選定時は食材の概算値を料理分として評価し、編成後に実際の料理で再計算する。
    for (const pokemon of pokemonList) {
      pokemon.tmpScore = calculateCandidateScore(
        weights,
        pokemon.bEpD + pokemon.skillEnergyPerDay,
        pokemon.fEpD,
        fieldBonus,
        pokemon.shard,
        pokemon.skillCandy,
        rate,
      );
      pokemon.score = calculateCandidateScore(
        weights,
        pokemon.bEpD + pokemon.skillEnergyPerDay + pokemon.supportEnergyPerDay,
        pokemon.fEpD,
        fieldBonus,
        pokemon.shard + pokemon.supportShardPerDay,
        pokemon.skillCandy,
        rate,
      );
    }

    // 固定のポケモンと推論対象を選ぶ
    const fixedPokemonList: SimulatedPokemon[] = JSON.parse(JSON.stringify(pokemonList.filter((x) => x.box?.fix == 1)));
    let filteredTargetPokemonList = pokemonList.filter((x) => x.box?.fix == null);

    const pickup = 5 - new Set(fixedPokemonList.map((x) => x.box!.index)).size;

    if (pickup < 0 || filteredTargetPokemonList.length < pickup) {
      setSimulationResult([], customConfig);
      return;
    }

    let targetPokemonList: SimulatedPokemon[] = [];
    if (customConfig.teamSimulation.searchMode !== 'legacy') {
      if (pickup > 0) {
        targetPokemonList = filteredTargetPokemonList.toSorted((a, b) => b.score - a.score);
        const teams = await automaticSearch(customConfig, fixedPokemonList, targetPokemonList, pickup, stepC);
        setSimulationResult(teams, customConfig);
        return;
      }
      stepC.setName('全候補を総当たりしています');
    } else {
      // スコアの高い上位のみをピックアップ
      let sortedPokemonList;

      if (weights.energy || !weights.cooking) {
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

      sortedPokemonList = filteredTargetPokemonList.toSorted((a, b) => (b.tmpScore ?? 0) - (a.tmpScore ?? 0));
      targetPokemonList.push(
        ...sortedPokemonList.slice(0, customConfig.teamSimulation.maxRankNotSupport),
      );
      filteredTargetPokemonList = sortedPokemonList.slice(
        customConfig.teamSimulation.maxRankNotSupport,
      );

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

    }

    const targetNum = targetPokemonList.length;
    targetPokemonList = JSON.parse(JSON.stringify(targetPokemonList));

    // 組み合わせをワーカースレッドごとに分割
    let combinationWorkerParameterList = new Array(customConfig.workerNum).fill(0).map((x) => ({
      sum: 0,
      topList: [] as number[],
    }));
    for (let i = 0; i <= (pickup === 0 ? 0 : targetNum - pickup); i++) {
      let combinationSize = 1;
      for (let j = 1; j <= pickup - 1; j++) {
        combinationSize *= targetNum - i - j;
        combinationSize /= j;
      }

      let min = combinationWorkerParameterList[0];
      for (let combinationWorkerParameter of combinationWorkerParameterList) {
        if (combinationWorkerParameter.sum < min.sum) {
          min = combinationWorkerParameter;
        }
      }
      min.sum += combinationSize;
      min.topList.push(i);
    }
    targetPokemonList.sort((a, b) => b.score - a.score);

    let bestResult: { score: number }[] = [];
    const workerResultList = Array.from(
      { length: customConfig.workerNum },
      () => [] as typeof bestResult,
    );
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
          const last = bestResult.at(-1);
          if (last && bestResult.length === customConfig.teamSimulation.resultNum) {
            for (let worker of workerList) {
              worker.postMessage({
                type: 'border',
                border: last.score,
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
      <CommonSetting hide-shard-weight />
    </div>

    <div class="flex-row-start-start flex-wrap gap-5px mt-5px">
      <SettingButton title="シミュレーション設定">
        <template #label>
          <div class="inline-flex-row-center">シミュレーション設定</div>
        </template>

        <SettingTable>
          <tr>
            <th colspan="2">探索方法</th>
            <td>
              <InputToggle
                v-model="config.teamSimulation.searchMode"
                aria-label="探索方法"
                wrap
                :options="[
                  { value: 'auto', label: '自動探索' },
                  { value: 'legacy', label: '候補内総当たり（従来方式）' },
                ]"
              />
            </td>
          </tr>
          <tr v-if="config.teamSimulation.searchMode !== 'legacy'">
            <th colspan="2">探索精度</th>
            <td>
              <InputToggle
                v-model="config.teamSimulation.searchPrecision"
                aria-label="探索精度"
                wrap
                :options="Object.entries(searchPresets).map(([value, { label }]) => ({ value, label }))"
              />
              <div class="w-250px flex-column gap-5px mt-5px">
                <small>
                  組み合わせが少ない場合は全件を調べます。多い場合はメンバーを入れ替えて探索するため、最適な編成を見逃すことがあります。標準以上では2匹同時の入れ替えも試します。
                </small>
                <InputCheckbox v-model="config.teamSimulation.refineCooking">
                  上位編成の料理を再検討
                </InputCheckbox>
                <small v-if="config.teamSimulation.refineCooking">
                  上位100組（表示件数が多い場合はその件数）で、複数の献立を比較します。
                </small>
              </div>
            </td>
          </tr>
          <template v-else>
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
          </template>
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
            <th>余った食材の評価</th>
            <td>
              <div class="flex-row-start-center flex-wrap gap-5px">
                <InputRadio v-model="config.simulation.remainFoodMode" :value="0"
                  >隙間に詰める</InputRadio
                >
                <InputRadio v-model="config.simulation.remainFoodMode" :value="1"
                  >割合で換算</InputRadio
                >
                <div>
                  <InputNumber
                    v-model="config.simulation.remainFoodRate"
                    percent
                    class="w-50px"
                    aria-label="余った食材の評価率"
                  />
                  %
                </div>
              </div>
            </td>
          </tr>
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
        </SettingTable>
      </SettingButton>
    </div>

    <div class="simulation-content flex-column-start-start w-100 mt-5px gap-5px">
      <SettingList class="align-self-stretch">
        <div>
          <label>
            日給エナジー（概算）
            <HelpButton
              title="日給エナジー（概算）"
              markdown="前日までの累計を日給×経過日数（月曜0日～日曜6日）で見積もり、サブスキルのリサーチEXPボーナス、ゆめのかけらボーナス計算に使います。"
            />
          </label>
          <div>
            <InputNumber
              v-model="config.teamSimulation.dailyEnergy"
              aria-label="日給エナジー（概算）"
              min="0"
              :disabled="targetDay == -1"
            />
          </div>
        </div>

        <div>
          <label>曜日・時間</label>
          <div class="flex-row-start-center gap-5px">
            <InputSelect v-model.number="targetDay">
              <option value="-1">1週間</option>
              <option v-for="(weekday, day) in weekdayList" :key="day" :value="day">
                {{ weekday }}
              </option>
            </InputSelect>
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
              h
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
              食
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
          <label>料理設定</label>
          <InputToggle
            v-model="cookingMode"
            aria-label="料理設定"
            :options="[
              { value: 0, label: '全て' },
              { value: 1, label: 'カンスト除外' },
            ]"
          />
        </div>
        <div>
          <label>スコア計算 <HelpButton title="スコア計算" :markdown="scoreHelp" /></label>
          <div class="score-fields">
            <label
              v-for="field in scoreFields"
              :key="field.key"
              class="score-field flex-row-start-center gap-3px"
            >
              <span>{{ field.label }}</span>
              <InputNumber
                :model-value="config.teamSimulation.scoreWeights[field.key]"
                @update:model-value="setScoreWeight(field.key, $event)"
                :percent="field.percent"
                :max="field.key === 'shard' ? 100 : undefined"
                @change="field.key === 'shard' && normalizeShardInput($event)"
                class="w-40px"
                min="0"
                step="any"
                :aria-label="'スコア計算 ' + field.label"
              />
              <span v-if="field.percent">%</span>
            </label>
          </div>
        </div>
      </SettingList>

      <SettingList class="align-self-stretch">
        <div class="flex-110 w-100 flex-column-start-stretch">
          <label>所持食材</label>
          <div>
            <div class="default-food-list">
              <div v-for="food in Food.list" :key="food.name" class="flex-row-start-center gap-3px">
                <label :for="'food-stock-' + food.name" :title="food.name">
                  <img :src="food.img" :alt="food.name" width="24" height="24" />
                </label>
                <InputNumber
                  :id="'food-stock-' + food.name"
                  class="w-40px"
                  :disabled="config.foodUnlimited"
                  :model-value="config.foodUnlimited ? 9999 : config.foodDefaultNum[food.name]"
                  @update:model-value="config.foodDefaultNum[food.name] = $event ?? 0"
                />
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
                  :markdown="
                    result.energyScore == null
                      ? '旧方式で計算した結果です。再実行すると現在のスコア設定を適用します。'
                      : scoreHelp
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
                          (config.teamSimulation.result.detail ? 14 : 11) +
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
                        {{ Math.round(result.skillShard + result.bonusShard).toLocaleString() }}
                      </td>
                    </tr>
                    <tr>
                      <th>アメ</th>
                      <td v-for="pokemon in result.pokemonList" class="text-align-right">
                        {{ pokemon.skillCandy?.toFixed(2) ?? '–' }}
                      </td>
                      <td class="text-align-right">{{ result.skillCandy?.toFixed(2) ?? '–' }}</td>
                    </tr>
                    <tr>
                      <th rowspan="6">エナジー</th>
                      <th>きのみエナジー</th>
                      <td :colspan="result.pokemonList.length + 1" class="text-align-right">
                        {{
                          result.berryEnergy == null
                            ? '–'
                            : Math.round(result.berryEnergy).toLocaleString()
                        }}
                      </td>
                    </tr>
                    <tr>
                      <th>料理</th>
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
                      <th>残り食材</th>
                      <td :colspan="result.pokemonList.length + 1" class="text-align-right">
                        {{
                          result.remainFoodEnergy == null
                            ? '–'
                            : Math.round(result.remainFoodEnergy).toLocaleString()
                        }}
                      </td>
                    </tr>
                    <tr>
                      <th>スキルエナジー</th>
                      <td :colspan="result.pokemonList.length + 1" class="text-align-right">
                        {{
                          result.skillEnergy == null
                            ? '–'
                            : Math.round(result.skillEnergy).toLocaleString()
                        }}
                      </td>
                    </tr>
                    <tr>
                      <th>合計</th>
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
                    <template v-if="result.energyScore != null">
                      <tr>
                        <th colspan="2">アメ</th>
                        <td :colspan="result.pokemonList.length" class="text-align-right">
                          {{ result.skillCandy.toFixed(2) }} × {{ formatScore(result.candyWeight, 6) }}
                        </td>
                        <td class="text-align-right">{{ formatScore(result.candyScore) }}</td>
                      </tr>
                      <tr>
                        <th colspan="2">スコア(エナジー)</th>
                        <td :colspan="result.pokemonList.length + 1" class="text-align-right">
                          {{ formatScore(result.energyScore) }}
                        </td>
                      </tr>
                      <tr v-for="([key, label], index) in shardRows" :key="key">
                        <th v-if="index === 0" :rowspan="shardRows.length">ゆめかけ</th>
                        <th>{{ label }}</th>
                        <td :colspan="result.pokemonList.length" class="text-align-right">
                          <template v-if="key === 'shardBonus' || key === 'researchExpBonus'">
                            {{ bonusFormula(result, key) }} ＝
                          </template>
                          {{ formatScore(result[key]) }}
                        </td>
                        <td v-if="index === 0" :rowspan="shardRows.length" class="text-align-right">
                          {{ formatScore(result.totalShards) }}
                        </td>
                      </tr>
                      <tr>
                        <th colspan="2">スコア</th>
                        <td :colspan="result.pokemonList.length" class="text-align-right">
                          <div>
                            <span title="FB込みエナジー ÷（リサーチ ＋ リサーチEXP変換）">換算倍率</span> ＝
                            <template v-if="result.energyShard + result.researchExp > 0">
                              {{ formatScore(result.energy) }} ÷ ({{ formatScore(result.energyShard, 2) }} ＋
                              {{ formatScore(result.researchExp, 2) }}) ＝
                            </template>
                            {{ formatScore(result.shardToEnergy, 6) }}
                          </div>
                          {{ formatScore(result.energyScore) }} × {{ formatScore((1 - result.shardWeight) * 100, 6) }}%
                          ＋ ({{ formatScore(result.totalShards) }} × {{ formatScore(result.shardToEnergy, 6) }})
                          × {{ formatScore(result.shardWeight * 100, 6) }}%
                        </td>
                        <td class="text-align-right">{{ formatScore(result.score) }}</td>
                      </tr>
                    </template>
                    <template v-else>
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
                        <th colspan="2">アメ</th>
                        <td :colspan="result.pokemonList.length + 1" class="text-align-right">
                          {{ result.skillCandy?.toFixed(2) ?? '–' }}
                        </td>
                      </tr>
                      <tr>
                        <th colspan="2">スコア（旧方式）</th>
                        <td :colspan="result.pokemonList.length + 1" class="text-align-right">
                          {{ Math.round(result.score).toLocaleString() }}
                        </td>
                      </tr>

                    </template>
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
.score-fields {
  display: grid;
  grid-template-columns: repeat(4, max-content);
  gap: 3px 10px;
  @media (max-width: 600px) {
    grid-template-columns: repeat(2, max-content);
  }

  .score-field {
    font-size: inherit;
    justify-content: space-between;
  }
}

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
    gap: 3px 10px;
    align-items: center;

    img {
      display: block;
      object-fit: contain;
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
