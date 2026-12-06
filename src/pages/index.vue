<script setup lang="ts">
import EditPokemonPopup from '../components/pokemon-edit-popup.vue';
import GoogleSpreadsheetPopup from '../components/google-spreadsheet-popup.vue';
import PokemonBoxTsvPopup from '../components/pokemon-box-tsv-popup.vue';
import SelectTableDetailPopup from '../components/evaluate-table-detail-popup.vue';
import SortableTable from '../components/sortable-table.vue';
import NatureInfo from '../components/status/nature-info.vue';
import AsyncWatcherArea from '../components/util/async-watcher-area.vue';
import Exp from '../data/exp.ts';
import { Food, Cooking } from '../data/food_and_cooking';
import Nature from '../data/nature.ts';
import Pokemon from '../data/pokemon';
import Berry from '../data/berry';
import { AsyncWatcher } from '../models/async-watcher.js';
import config from '../models/config.ts';
import { useConfigDraft } from '../models/config-draft';
import EvaluateTable from '../models/simulation/evaluate-table.ts';
import MultiWorker from '../models/multi-worker.js';
import PokemonBox from '../models/pokemon-box/pokemon-box.js';
import Popup from '../models/popup/popup.ts';
import PokemonListSimulator from '../models/pokemon-box/pokemon-box-worker?worker';
import EvaluateResult from '@/components/page-assist/index/evaluate-result.vue';
import SettingList from '@/components/util/setting-list.vue';
import type { SimulatedPokemon } from '@/type.ts';
import SubSkill from '@/data/sub-skill.ts';
import InputCheckbox from '@/components/form/input-checkbox.vue';
import StarIcon from '@/components/icon/star-icon.vue';
import ResultSummaryCard from '@/components/result-summary-card.vue';

const {
  config: displayConfig,
  begin: beginDisplayEditing,
  commit: finishDisplayEditing,
} = useConfigDraft(config);

type BoxSimulatedPokemon = SimulatedPokemon & {
  boostCandyNum?: number | null;
  boostCandyShard?: number | null;
  bestBoostCandyNum?: number | null;
  bestBoostCandyShard?: number | null;
  bestNormalCandyNum?: number | null;
  bestNormalCandyShard?: number | null;
};
const simulatedPokemonList = ref<BoxSimulatedPokemon[]>([]);
const keyword = ref('');
const asyncWatcher = AsyncWatcher.init();
const mode = ref('normal');
const isCleaningMode = computed(() => ['cleaning_detail', 'candyBoost'].includes(mode.value));
const simulationConfig = computed(() =>
  mode.value == 'candyBoost' ? { ...config.simulation, fix: false } : config.simulation,
);
const mobileLayoutQuery = window.matchMedia(
  '(max-width: 600px), (max-width: 900px) and (max-height: 500px)',
);
const isMobileLayout = ref(mobileLayoutQuery.matches);
function updateMobileLayout(event: MediaQueryListEvent) {
  isMobileLayout.value = event.matches;
}
mobileLayoutQuery.addEventListener('change', updateMobileLayout);
const fixColumn = computed(() => {
  if (isMobileLayout.value && isCleaningMode.value) return 1;
  return config.pokemonList.fixScore ? 10 : 4;
});
const cleaningDetailTab = ref(0);

let multiWorker = new MultiWorker(PokemonListSimulator);
onBeforeUnmount(() => {
  mobileLayoutQuery.removeEventListener('change', updateMobileLayout);
  multiWorker.close();
});

let simulatingCount = 0;
let simulatingPromise: Promise<SimulatedPokemon[]>;
async function createPokemonList(setConfig = false) {
  if (simulatingCount > 1) return;

  simulatingCount++;
  try {
    await simulatingPromise;
  } finally {
  }

  try {
    simulatingPromise = asyncWatcher.run(async (progressCounter) => {
      const startedAt = performance.now();
      const cleaning = isCleaningMode.value;
      const pokemonList = PokemonBox.list.flatMap((box) => [
        box,
        ...(cleaning &&
        config.pokemonList.cleaning.mintCalculation > 0 &&
        Nature.map[box.nature]?.good != null
          ? [{ ...box, nature: 'まじめ', useMint: true }]
          : []),
      ]);
      simulatedPokemonList.value = await PokemonBox.simulation(
        pokemonList,
        multiWorker,
        EvaluateTable.source(config),
        {
          ...config,
          simulation: simulationConfig.value,
          cleaning,
          pureMint: mode.value == 'pureMint',
        },
        progressCounter,
        setConfig,
        true,
        { useEvaluateCache: true },
      );
      processSimulatedPokemonList();
      await nextTick();
      console.info(
        `ボックス一覧の取得開始から計算結果の反映まで: ${(performance.now() - startedAt).toFixed(1)} ms`,
      );
    });
  } finally {
    simulatingCount--;
  }
}

const isShowPokemonList = computed(() => {
  return mode.value != 'cleaning_detail' || cleaningDetailTab.value == 1;
});

const cleaningDetailPokemon: Ref<string | null> = ref(null);
const cleaningDetailSeed: Ref<string | null> = ref(null);
const cleaningDetailSummaryList = computed(() => {
  const lastPokemonList = Pokemon.list.filter((x) => x.isLast);
  const sortedLastPokemonList = lastPokemonList.toSorted((a, b) => {
    return Pokemon.map[a.seed].no - Pokemon.map[b.seed].no || a.no - b.no;
  });
  const allSummary = {
    seed: '',
    no: null,
    name: '全員',
    berry: { name: '' },
    typeName: '',
    specialty: '',
    num: 0,
    checklistHitNum: 0,
    cleaningCandidateNum: 0,
    mintCandidateBoxIndexSet: new Set<number>(),
  };
  const summaryMap = new Map(
    lastPokemonList.map((pokemon) => [
      pokemon.name,
      {
        num: 0,
        checklistHitNum: 0,
        cleaningCandidateNum: 0,
        mintCandidateBoxIndexSet: new Set<number>(),
      },
    ]),
  );
  const originalChecklistHitMap = new Map<number, boolean>();

  for (const simulatedPokemon of simulatedPokemonList.value) {
    if (simulatedPokemon.box?.useMint) continue;

    const boxIndex = simulatedPokemon.box?.index;
    if (boxIndex != null) {
      originalChecklistHitMap.set(
        boxIndex,
        originalChecklistHitMap.get(boxIndex) || !!simulatedPokemon.hitCheckList?.length,
      );
    }
  }

  // 最終進化ポケモンごとにボックス全体を走査せず、シミュレーション結果を1回だけ集計する。
  for (const simulatedPokemon of simulatedPokemonList.value) {
    const boxIndex = simulatedPokemon.box?.index;

    if (simulatedPokemon.box?.useMint) {
      if (
        boxIndex != null &&
        !originalChecklistHitMap.get(boxIndex) &&
        simulatedPokemon.hitCheckList?.length
      ) {
        allSummary.mintCandidateBoxIndexSet.add(boxIndex);
      }
    } else {
      allSummary.num++;
      allSummary.checklistHitNum += Number(!!simulatedPokemon.hitCheckList?.length);
      if (
        !simulatedPokemon.hitCheckList?.length &&
        !(config.pokemonList.cleaning.shinyLock && simulatedPokemon.box?.shiny)
      ) {
        allSummary.cleaningCandidateNum++;
      }
    }

    for (const pokemonName of simulatedPokemon.afterList) {
      const summary = summaryMap.get(pokemonName);
      if (summary == null) continue;

      if (simulatedPokemon.box?.useMint) {
        if (
          boxIndex != null &&
          !originalChecklistHitMap.get(boxIndex) &&
          simulatedPokemon.hitCheckList?.length
        ) {
          summary.mintCandidateBoxIndexSet.add(boxIndex);
        }
      } else {
        summary.num++;
        summary.checklistHitNum += Number(!!simulatedPokemon.hitCheckList?.length);
        if (
          !simulatedPokemon.hitCheckList?.length &&
          !(config.pokemonList.cleaning.shinyLock && simulatedPokemon.box?.shiny)
        ) {
          summary.cleaningCandidateNum++;
        }
      }
    }
  }

  return [
    {
      ...allSummary,
      cleaningCandidateNum:
        allSummary.cleaningCandidateNum - allSummary.mintCandidateBoxIndexSet.size,
      mintCandidateNum: allSummary.mintCandidateBoxIndexSet.size,
    },
    ...sortedLastPokemonList.map((pokemon) => {
      const summary = summaryMap.get(pokemon.name)!;
      return {
        ...pokemon,
        num: summary.num,
        checklistHitNum: summary.checklistHitNum,
        cleaningCandidateNum: summary.cleaningCandidateNum - summary.mintCandidateBoxIndexSet.size,
        mintCandidateNum: summary.mintCandidateBoxIndexSet.size,
      };
    }),
  ];
});

const filteredPokemonList = computed(() => {
  const filterMintPokemonList = (pokemonList: BoxSimulatedPokemon[]) => {
    return config.pokemonList.cleaning.mintCalculation == 1
      ? pokemonList.filter((x) => !x.box?.useMint || !!x.hitCheckList?.length)
      : pokemonList;
  };

  let pokemonList = simulatedPokemonList.value;
  if (mode.value === 'cleaning_detail') {
    if (cleaningDetailSeed.value != null) {
      pokemonList = pokemonList.filter((x) => x.base.seed === cleaningDetailSeed.value);
    } else if (cleaningDetailPokemon.value != null) {
      pokemonList = pokemonList.filter((x) => x.afterList.includes(cleaningDetailPokemon.value!));
    }
  }

  if (!keyword?.value.length) return filterMintPokemonList(pokemonList);
  // ORで分けた各グループ内をANDで評価し、ANDを優先する。
  const keywordGroups = keyword.value
    .split(/\|| OR /g)
    .map((keyword) =>
      keyword
        .trim()
        .split(/\s+AND\s+|\s+/g)
        .filter(Boolean),
    )
    .filter((keywords) => keywords.length > 0);
  if (!keywordGroups.length) return filterMintPokemonList(pokemonList);
  return filterMintPokemonList(
    pokemonList.filter((x) =>
      keywordGroups.some((keywords) => {
        let result = true;
        for (const keyword of keywords) {
          let or = false;
          if (x.box?.name?.includes(keyword)) or = true;
          if (x.box?.memo?.includes(keyword)) or = true;
          if (x.base.type?.includes(keyword)) or = true;
          if (x.base.berry?.name.includes(keyword)) or = true;
          if (x.base.afterList?.join(' ')?.includes(keyword)) or = true;
          if (x.box?.foodList?.join(' ')?.includes(keyword)) or = true;
          if (
            x.box?.foodList
              .map((f1) =>
                String.fromCharCode(x.base?.foodList.findIndex((f2) => f2?.name == f1) + 65),
              )
              ?.join('')
              ?.includes(keyword)
          )
            or = true;
          if (x.box?.subSkillList?.join(' ')?.includes(keyword)) or = true;
          if (
            x.box?.subSkillList
              ?.map((x) => SubSkill.map[x]?.short)
              ?.join(' ')
              ?.includes(keyword)
          )
            or = true;
          if (x.box?.nature?.includes(keyword)) or = true;
          if (x.base.skill.name.includes(keyword)) or = true;

          result &&= or;
        }
        return result;
      }),
    ),
  );
});

const isPokemonListFiltered = computed(() => {
  if (mode.value == 'cleaning_detail') {
    return cleaningDetailSeed.value != null || cleaningDetailPokemon.value != null;
  }

  return false;
});

const candyBoostSummary = computed(() => {
  const seen = new Set<number>();
  const candyByName = new Map<string, number>();
  let shard = 0;
  let candy = 0;
  const includeNormal = config.pokemonList.candyBoostIncludeNormal;
  for (const pokemon of simulatedPokemonList.value) {
    if (!pokemon.box || pokemon.box.useMint || seen.has(pokemon.box.index)) continue;
    seen.add(pokemon.box.index);
    // 0個の最適ブーストも計算済みとして扱い、未計算のnullと区別する。
    if (pokemon.bestBoostCandyNum != null) {
      shard +=
        (pokemon.bestBoostCandyShard ?? 0) +
        (includeNormal ? (pokemon.bestNormalCandyShard ?? 0) : 0);
      candy += pokemon.bestBoostCandyNum + (includeNormal ? (pokemon.bestNormalCandyNum ?? 0) : 0);
    } else {
      shard += pokemon.boostCandyShard ?? 0;
      candy += pokemon.boostCandyNum ?? 0;
    }
    const name = pokemon.base.candyName;
    candyByName.set(name, (candyByName.get(name) ?? 0) + (pokemon.boostCandyNum ?? 0));
  }
  // 同じアメを使う個体は必要数を合算してから、所持アメを一度だけ差し引く。
  let shortage = 0;
  for (const [name, required] of candyByName) {
    shortage += Math.max(required - (config.candy.bag[name] ?? 0), 0);
  }
  return {
    shard,
    candy,
    shortage,
    s: Math.ceil(shortage / 3),
    m: Math.ceil(shortage / 20),
    l: Math.ceil(shortage / 100),
  };
});

// 必要アメ数の計算
function processSimulatedPokemonList() {
  const boxPokemonList = PokemonBox.list;
  for (const pokemon of simulatedPokemonList.value) {
    if (!pokemon.box) continue;
    const box = boxPokemonList[pokemon.box.index];
    if (!box) continue;
    pokemon.box.training = box.training;
    pokemon.box.nextExp = box.nextExp;
    Object.assign(pokemon, Exp.calcRequireInfo(box, pokemon.nature, config));
  }
}

// 閉じる際の一括反映で、複数項目が変わっても再計算は1回にまとめる。
watch(
  () => [
    mode.value,
    config.sleepTime,
    config.checkFreq,
    simulationConfig.value,
    config.teamSimulation.nightCapPikachu,
    mode.value == 'candyBoost' ? null : config.candy,
    config.version.evaluateTable,
    config.selectEvaluate,
    config.summary.checklist,
  ],
  () => {
    createPokemonList(true);
  },
  { deep: true, immediate: true },
);
watch(
  () => config.candy,
  () => {
    // アメブではリソースだけを更新し、一覧のWorker計算と選択状態を維持する。
    if (mode.value == 'candyBoost') processSimulatedPokemonList();
  },
  { deep: true },
);
watch(
  () => config.pokemonList.cleaning.mintCalculation,
  () => createPokemonList(true),
);

const columnList = computed(() => {
  let result = [
    {
      key: 'edit',
      name: '',
      type: Number,
      convert: (item) => (item.box?.fix == -1 ? 2 : item.box?.fix),
    },
  ];

  if (mode.value == 'cleaning_detail') {
    result.push({
      key: 'pokemonSeedNo',
      name: '種ポケ\n図鑑No',
      type: Number,
      convert: (x) => Pokemon.map[x.base.seed].order,
    });
    result.push({ key: 'pokemonNo', name: '図鑑\nNo', type: Number, convert: (x) => x.base.order });
  }

  result.push(
    { key: 'index', name: 'No', type: Number, convert: (x) => x.box.index },
    {
      key: 'name',
      name: '名前',
      type: String,
      class: 'pokemon-name-column',
      convert: (x) => x.box.name,
    },
  );

  if (isCleaningMode.value) {
    result.push({
      key: 'hitCheckList',
      name: '整理備考',
      type: Number,
      convert: (x) => x.hitCheckList?.length ?? 0,
    });
  }

  if (config.pokemonList.memo) {
    result.push({ key: 'memo', name: 'メモ', type: String, convert: (x) => x.box.memo ?? '' });
  }

  result.push(
    { key: 'lv', name: 'Lv', type: Number, filter: { type: 'range', min: 1, max: 100 } },
    // { key: 'useCandy', name: '使用アメ', type: Number },
    // { key: 'useShard', name: '使用ゆめかけ', type: Number },

    { key: 'foodNameList', name: '食材', type: null, convert: (x) => x.box.foodList },
    { key: 'skillLv', name: 'ｽｷﾙ\nLv', type: null, convert: (x) => x.fixedSkillLv },
    { key: 'subSkill', name: 'サブスキル', type: null, convert: (x) => x.box.subSkillList },
    { key: 'natureName', name: '性格', type: null, convert: (x) => x.box.nature },
    { key: 'score', name: 'スコア', type: Number, fixed: 1 },
  );

  const evaluateList = [];
  if (config.pokemonList.evaluateList >= 1) {
    evaluateList.push({ key: 'energy', name: '' });
  }

  if (config.pokemonList.evaluateList == 2) {
    evaluateList.push({ key: 'specialty', name: '得意' });
  }

  if (config.pokemonList.evaluateList == 3) {
    evaluateList.push(
      { key: 'berry', name: 'きのみ' },
      { key: 'food', name: '食材' },
      { key: 'skill', name: 'スキル' },
    );
  }

  for (let { key, name } of evaluateList) {
    let lvList = Object.entries(config.selectEvaluate.levelList)
      .filter(([lv, enable]) => enable)
      .map(([lv]) => Number(lv));
    result.push({
      key: `${key}_percentile_max`,
      name: `${name}厳選\n(最大)`,
      lv: 'max',
      percent: true,
      template: 'evaluate',
      templateType: key,
      templateField: 'score',
      convert: (x) => x.evaluateResult?.max?.best?.[key].score,
    });
    for (let lv of lvList) {
      result.push({
        key: `${key}_percentile_${lv}`,
        name: `${name}厳選\n(${lv})`,
        lv,
        percent: true,
        template: 'evaluate',
        templateType: key,
        templateField: 'score',
        convert: (x) => x.evaluateResult?.[lv]?.best?.[key].score,
      });

      if (config.pokemonList.selectEnergy) {
        result.push({
          key: `${key}_value_${lv}`,
          name: `${name}${key == 'energy' ? 'エナジー' : '数量'}\n(${lv})`,
          lv,
          type: Number,
          template: 'evaluate',
          templateType: key,
          templateField: 'value',
          convert: (x) => x.evaluateResult?.[lv]?.best?.[key].value,
        });
      }
    }
  }

  if (config.pokemonList.candy || mode.value == 'candyBoost') {
    result.push(
      { key: 'candy', name: '所持ｱﾒ', convert: (x) => config.candy.bag[x.base.candyName] },
      { key: 'training', name: '目標Lv', convert: (x) => x?.box.training },
      { key: 'nextExp', name: '次Lv迄\nのExp', convert: (x) => x?.box.nextExp },
      { key: 'normalCandyNum', name: '通常\nｱﾒ', type: Number },
      { key: 'normalCandyShard', name: '通常\nゆめかけ', type: Number },
      { key: 'boostCandyNum', name: 'ﾌﾞｰｽﾄ\nｱﾒ', type: Number },
      { key: 'boostCandyShard', name: 'ﾌﾞｰｽﾄ\nゆめかけ', type: Number },
      { key: 'bestBoostCandyNum', name: '最適\nﾌﾞｰｽﾄ', type: Number },
      { key: 'bestBoostCandyShard', name: '最適ﾌﾞｰｽﾄ\nゆめかけ', type: Number },
      { key: 'bestNormalCandyNum', name: '最適\n通常', type: Number },
      { key: 'bestNormalCandyShard', name: '最適通常\nゆめかけ', type: Number },
    );
  }

  if (config.pokemonList.baseInfo) {
    result.push(
      { key: 'no', name: '図鑑\nNo', convert: (x) => x.base.no },
      { key: 'afterList', name: '最終進化' },
      {
        key: 'berryName',
        name: 'きのみ',
        convert: (x) => x.base.berry.name,
        filter: {
          type: 'select',
          options: Berry.list.map((berry) => ({
            value: berry.name,
            label: berry.name,
            img: berry.img,
          })),
        },
      },
      { key: 'skillName', name: 'スキル', convert: (x) => x.base.skill.name },
    );
  }

  if (config.pokemonList.foodInfo) {
    for (let food of Food.list) {
      result.push({ key: food.name, name: food.name, img: food.img, type: Number, fixed: 1 });
    }
  }

  if (config.pokemonList.simulatedInfo) {
    result.push(
      { key: 'speed', name: 'おてつだい\n時間', type: Number },
      // { key: 'dayHelpRate', name: '日中おてつ\nだい倍率', type: Number, percent: true },
      { key: 'dayHelpNum', name: '日中おてつ\nだい回数', type: Number, fixed: 2 },
      // { key: 'nightHelpRate', name: '夜間おてつ\nだい倍率', type: Number, percent: true },
      { key: 'nightHelpNum', name: '夜間おてつ\nだい回数', type: Number, fixed: 2 },
      { key: 'berryNum', name: 'きのみ\n個数', type: Number },
      { key: 'bEpH', name: 'きのみ\n/手伝い', type: Number, fixed: 1 },
      { key: 'bEpD', name: 'きのみ\n/日', type: Number, fixed: 1 },
      { key: 'foodRate', name: '食材\n率', type: Number, percent: true },
      { key: 'foodNum', name: '食材\n個数', type: Number, fixed: 1 },
      { key: 'fEpH', name: '食材エナジー\n/手伝い', type: Number, fixed: 1 },
      {
        key: 'foodHelpNumPerDay',
        name: '食材回数\n/日',
        type: Number,
        fixed: 2,
        convert: (x) => x.fEpD / x.fEpH,
      },
      { key: 'fEpD', name: '食材\n/日', type: Number, fixed: 1 },
      { key: 'pickupEnergyPerHelp', name: 'きのみ+食材\n/手伝い', type: Number, fixed: 1 },
      { key: 'pickupEnergyPerDay', name: 'きのみ+食材\n/日', type: Number, fixed: 1 },
      { key: 'bag', name: '所持\n数', type: Number },
      { key: 'bagFullHelpNum', name: 'いつ育\n到達回数', type: Number, fixed: 1 },
      { key: 'normalHelpNum', name: '通常おてつ\nだい回数', type: Number, fixed: 2 },
      { key: 'berryHelpNum', name: 'いつ育おてつ\nだい回数', type: Number, fixed: 2 },
      { key: 'fixedSkillLv', name: '補正後\nスキルLv', type: Number },
      { key: 'skillRate', name: 'スキル確率', type: Number, percent: true, fixed: 2 },
      { key: 'ceilSkillRate', name: '天井補正\nスキル確率', type: Number, percent: true, fixed: 2 },
      { key: 'skillPerDay', name: 'スキル\n回数/日', type: Number, fixed: 2 },
      { key: 'skillEnergyPerDay', name: 'スキル\nエナジー/日', type: Number, fixed: 1 },
      { key: 'shard', name: 'スキル\nゆめかけ/日', type: Number, fixed: 1 },
      { key: 'energyPerDay', name: 'エナジー\n/日', type: Number, fixed: 1 },
      { key: 'supportEnergyPerDay', name: 'サポート\nエナジー/日', type: Number, fixed: 1 },
      { key: 'supportShardPerDay', name: 'サポート\nゆめかけ/日', type: Number, fixed: 1 },
    );
  }

  // 番号・Lv・固定操作以外の数値列は、大きい値から確認できるようにする。
  const ascendingFirstKeys = new Set([
    'edit',
    'index',
    'pokemonSeedNo',
    'pokemonNo',
    'no',
    'lv',
    'skillLv',
    'training',
    'fixedSkillLv',
  ]);
  return result.map((column) => ({
    ...column,
    sortDescendingFirst:
      column.key == 'candy' ||
      column.key == 'nextExp' ||
      ((column.type == Number || ('percent' in column && column.percent === true)) &&
        !ascendingFirstKeys.has(column.key)),
  }));
});

async function showEditPopup(pokemon) {
  if (pokemon.box.useMint) return;
  await asyncWatcher.wait;
  if (await Popup.show(EditPokemonPopup, { index: pokemon.box.index })) {
    createPokemonList();
  }
}

function movePokemon(index: number, offset: number) {
  const targetIndex = index + offset;
  if (simulatingCount || targetIndex < 0 || targetIndex >= PokemonBox.list.length) return;

  PokemonBox.move(index, offset);

  // 進化先別の結果が同じboxを共有する場合も、参照先番号は一度だけ更新する。
  const boxes = new Set(simulatedPokemonList.value.map((pokemon) => pokemon.box));
  for (const box of boxes) {
    if (!box) continue;
    if (box.index === index) {
      box.index = targetIndex;
    } else if (offset > 0 && index < box.index && box.index <= targetIndex) {
      box.index--;
    } else if (offset < 0 && targetIndex <= box.index && box.index < index) {
      box.index++;
    }
  }
  simulatedPokemonList.value.sort((a, b) => a.box!.index - b.box!.index);
}

async function addPokemon() {
  await asyncWatcher.wait;
  if (await Popup.show(EditPokemonPopup)) {
    createPokemonList();
  }
}

async function showTsvPopup() {
  if (await Popup.show(PokemonBoxTsvPopup)) {
    createPokemonList();
  }
}

async function showGoogleSpreadsheetPopup() {
  if (await Popup.show(GoogleSpreadsheetPopup)) {
    createPokemonList();
  }
}

function deletePokemon(index) {
  if (PokemonBox.list[index]?.favorite) return;
  if (
    confirm(
      `${PokemonBox.list[index].name}(Lv${PokemonBox.list[index].lv})を削除します。よろしいですか？`,
    )
  ) {
    PokemonBox.delete(index);
    createPokemonList();
  }
}

async function toggleFix(data, newValue) {
  if (data.box.useMint) return;
  let pokemon = PokemonBox.list[data.box.index];
  if (newValue !== undefined) pokemon.fix = newValue;
  else if (pokemon.fix == null) pokemon.fix = 1;
  else if (pokemon.fix == 1) pokemon.fix = -1;
  else if (pokemon.fix == -1) pokemon.fix = null;
  data.fix = pokemon.fix;
  PokemonBox.post(pokemon, data.box.index);
  createPokemonList();
}

function updateGrowthInfo(data) {
  let pokemon = PokemonBox.list[data.box.index];
  PokemonBox.post(pokemon, data.box.index);

  processSimulatedPokemonList();
}

const selectedPokemonList = computed(() =>
  simulatedPokemonList.value.filter((x) => x.selected && !x.box?.favorite && !x.box?.useMint),
);
function deleteSelectedPokemon() {
  if (selectedPokemonList.value.length) {
    if (confirm(`選択したポケモンを削除します。よろしいですか？`)) {
      PokemonBox.delete(...selectedPokemonList.value.map((pokemon) => pokemon.box.index));
      createPokemonList();
    }
  }
}

function toggleFavorite(data: SimulatedPokemon) {
  if (data.box?.useMint) return;
  let pokemon = PokemonBox.list[data.box!.index];
  pokemon.favorite = data.box!.favorite = !data.box!.favorite;
  PokemonBox.post(pokemon, data.box!.index);
}
</script>

<template>
  <div class="page">
    <div class="flex-row-start-start flex-wrap gap-5px">
      <CommonSetting defer-commit :disable-growth="mode == 'candyBoost'" />

      <SettingButton title="表示設定" @open="beginDisplayEditing" @close="finishDisplayEditing">
        <template #label>
          <div class="inline-flex-row-center">表示設定</div>
        </template>

        <SettingTable>
          <tr>
            <th>サブスキル名省略</th>
            <td>
              <InputCheckbox v-model="displayConfig.pokemonList.subSkillShort"
                >サブスキル名省略</InputCheckbox
              >
            </td>
          </tr>
          <tr>
            <th>メモ</th>
            <td>
              <InputCheckbox v-model="displayConfig.pokemonList.memo"
                >メモを列として表示</InputCheckbox
              >
            </td>
          </tr>
          <tr>
            <th>厳選</th>
            <td>
              <div class="mt-5px">
                <div class="flex-column gap-5px">
                  <InputRadio v-model="displayConfig.pokemonList.evaluateList" :value="0"
                    >非表示</InputRadio
                  >
                  <InputRadio v-model="displayConfig.pokemonList.evaluateList" :value="1"
                    >総合スコアのみ</InputRadio
                  >
                  <InputRadio v-model="displayConfig.pokemonList.evaluateList" :value="2"
                    >総合スコア＆とくい</InputRadio
                  >
                  <InputRadio v-model="displayConfig.pokemonList.evaluateList" :value="3"
                    >総合スコア＆きのみ＆食材＆スキル</InputRadio
                  >
                </div>
                <div class="w-300px">
                  <small
                    >きのみはきのみの数、食材は食材の数、スキルは発動期待値で評価しています。</small
                  >
                </div>
              </div>
              <div class="mt-5px">
                <InputCheckbox v-model="displayConfig.pokemonList.selectEnergy"
                  >厳選元値表示</InputCheckbox
                >
                <div class="w-300px">
                  <small
                    >厳選度の場合はエナジー、とくい厳選度の場合はその分野の数量を表示するかどうかのオプションです。</small
                  >
                </div>
              </div>
              <div class="mt-5px">
                <InputCheckbox v-model="displayConfig.pokemonList.selectDetail"
                  >最適でない進化先の厳選値も表示</InputCheckbox
                >
                <div class="w-300px">
                  <small
                    >進化先が複数あるポケモンについて、最も適正が高い進化先以外の結果もすべて表示します。</small
                  >
                </div>
              </div>
            </td>
          </tr>
          <tr>
            <th>アメ情報</th>
            <td>
              <div class="flex-column gap-5px">
                <div>
                  <InputCheckbox v-model="displayConfig.pokemonList.candy">アメ情報</InputCheckbox>
                </div>
                <div>
                  ブーストEXP倍率&nbsp;<InputNumber
                    type="number"
                    class="w-50px"
                    v-model="displayConfig.candy.boostMultiply"
                  />
                  倍
                </div>
                <div>
                  ブーストかけら倍率&nbsp;<InputNumber
                    type="number"
                    class="w-50px"
                    v-model="displayConfig.candy.boostShard"
                  />
                  倍
                </div>
              </div>
            </td>
          </tr>
          <tr>
            <th>基礎情報</th>
            <td>
              <InputCheckbox v-model="displayConfig.pokemonList.baseInfo">基礎情報</InputCheckbox>
            </td>
          </tr>
          <tr>
            <th>食材数</th>
            <td>
              <InputCheckbox v-model="displayConfig.pokemonList.foodInfo">食材数</InputCheckbox>
            </td>
          </tr>
          <tr>
            <th>シミュ詳細</th>
            <td>
              <InputCheckbox v-model="displayConfig.pokemonList.simulatedInfo"
                >シミュ詳細</InputCheckbox
              >
            </td>
          </tr>
          <tr>
            <th>表示設定</th>
            <td>
              <div>
                <InputCheckbox v-model="displayConfig.pokemonList.fixScore"
                  >スコアまで列固定</InputCheckbox
                >
              </div>
              <div class="mt-5px">
                1ページ表示件数&nbsp;<InputNumber
                  type="number"
                  class="w-50px"
                  v-model="displayConfig.pokemonList.pageUnit"
                />
                件
              </div>
            </td>
          </tr>
        </SettingTable>
      </SettingButton>
    </div>

    <SettingList class="align-self-stretch mt-5px">
      <div>
        <label>表示モード</label>
        <div class="flex-row-start-center flex-wrap gap-10px">
          <InputRadio v-model="mode" value="normal">通常</InputRadio>
          <InputRadio v-model="mode" value="cleaning_detail">ボックス整理</InputRadio>
          <InputRadio v-model="mode" value="candyBoost">アメブ</InputRadio>
          <InputRadio v-model="mode" value="pureMint">まっしろミント</InputRadio>
        </div>
      </div>

      <div>
        <label>キーワード</label>
        <div>
          <InputText
            type="text"
            class="w-200px"
            v-model="keyword"
            placeholder="名前、食材名、スキル名など"
          />
        </div>
      </div>

      <div>
        <label>ボックス整理</label>
        <div class="flex-row-start-center flex-wrap gap-10px">
          <FormButton
            class="important"
            @click="deleteSelectedPokemon"
            :disabled="selectedPokemonList.length == 0"
            >選択したポケモン({{ selectedPokemonList.length }}匹)を削除</FormButton
          >
          <InputCheckbox v-if="isCleaningMode" v-model="config.pokemonList.cleaning.shinyLock"
            >色違いも整理備考に表示する</InputCheckbox
          >
          <div v-if="isCleaningMode" class="flex-row-start-center flex-wrap gap-10px">
            <InputRadio v-model="config.pokemonList.cleaning.mintCalculation" :value="0"
              >ミント計算なし</InputRadio
            >
            <InputRadio v-model="config.pokemonList.cleaning.mintCalculation" :value="1"
              >ミント後チェックリスト該当個体のみ表示</InputRadio
            >
            <InputRadio v-model="config.pokemonList.cleaning.mintCalculation" :value="2"
              >全員ミント表示</InputRadio
            >
          </div>
        </div>
      </div>
      <div v-if="mode == 'candyBoost'">
        <label>アメブースト</label>
        <div class="flex-row-start-center flex-wrap gap-10px">
          <div>
            EXP倍率&nbsp;<InputNumber class="w-50px" v-model="config.candy.boostMultiply" /> 倍
          </div>
          <div>
            かけら倍率&nbsp;<InputNumber class="w-50px" v-model="config.candy.boostShard" /> 倍
          </div>
        </div>
      </div>
    </SettingList>

    <div v-if="mode == 'cleaning_detail'">
      <TabList class="mt-5px">
        <div :class="{ active: cleaningDetailTab == 0 }" @click="cleaningDetailTab = 0">
          サマリー情報
        </div>
        <div :class="{ active: cleaningDetailTab == 1 }" @click="cleaningDetailTab = 1">
          詳細{{
            cleaningDetailSeed || cleaningDetailPokemon
              ? `(${cleaningDetailSeed ?? cleaningDetailPokemon})`
              : null
          }}
        </div>
      </TabList>
    </div>

    <div class="pokemon-list mt-5px" v-if="isShowPokemonList">
      <AsyncWatcherArea :asyncWatcher="asyncWatcher">
        <SortableTable
          :dataList="filteredPokemonList"
          :columnList="columnList"
          v-model:setting="config.sortableTable.pokemonList2"
          :fixColumn="fixColumn"
          :pager="config.pokemonList.pageUnit"
          scroll
          :grid="4"
          @clickRow="
            (data) => {
              data.selected = !data.box?.favorite && !data.box?.useMint && !data.selected;
            }
          "
          selectedField="selected"
        >
          <template #filter.berryName="{ option }">
            <img :src="option.img" alt="" class="w-20px h-20px" />{{ option.label }}
          </template>
          <template #edit="{ data, isFiltered }">
            <div v-if="!data.box?.useMint" class="flex-row-start-center gap-3px">
              <InputCheckbox
                v-model="data.selected"
                class="mr-5px"
                readonly
                :disabled="data.box?.favorite || data.box?.useMint"
              ></InputCheckbox>
              <svg
                v-if="!data.box?.useMint"
                viewBox="0 0 100 100"
                width="16"
                @click.stop="showEditPopup(data)"
              >
                <path
                  d="M0,100 L0,80 L60,20 L80,40 L20,100z M65,15 L80,0 L100,20 L85,35z"
                  fill="#888"
                />
              </svg>
              <template
                v-if="
                  !isPokemonListFiltered &&
                  !isFiltered &&
                  ((config.sortableTable.pokemonList2.sort.length == 1 &&
                    config.sortableTable.pokemonList2.sort[0].key == 'index') ||
                    config.sortableTable.pokemonList2.sort.length == 0)
                "
              >
                <svg
                  class="mobile-hidden-action"
                  viewBox="0 0 100 100"
                  width="14"
                  @click.stop="
                    movePokemon(
                      data.box.index,
                      -(config.sortableTable.pokemonList2.sort[0]?.direction ?? 1),
                    )
                  "
                >
                  <path d="M0,70 L50,20 L100,70z" fill="#888" />
                </svg>
                <svg
                  class="mobile-hidden-action"
                  viewBox="0 0 100 100"
                  width="14"
                  @click.stop="
                    movePokemon(
                      data.box.index,
                      config.sortableTable.pokemonList2.sort[0]?.direction ?? 1,
                    )
                  "
                >
                  <path d="M0,30 L50,80 L100,30z" fill="#888" />
                </svg>
              </template>
              <svg
                class="mobile-hidden-action"
                viewBox="0 0 100 100"
                width="14"
                @click.stop="deletePokemon(data.box.index)"
              >
                <path
                  d="M10,30 L10,15 L40,15 L40,0 L60,0 L60,15 L90,15 L90,30z M30,100 L20,40 L80,40 L70,100"
                  :fill="data.box.favorite ? '#CCC' : '#888'"
                />
              </svg>
              <div
                class="mobile-hidden-action"
                title="チームのシミュレーションで固定・除外する設定"
              >
                <!-- Font Awesome Free 6.5.2 by @fontawesome - https://fontawesome.com License - https://fontawesome.com/license/free Copyright 2024 Fonticons, Inc. -->
                <svg
                  v-if="data.box?.fix == null"
                  viewBox="0 -110 640 640"
                  width="16"
                  @click.stop="toggleFix(data)"
                  @contextmenu.prevent="toggleFix(data, null)"
                >
                  <path
                    d="M96 128a128 128 0 1 1 256 0A128 128 0 1 1 96 128zM0 482.3C0 383.8 79.8 304 178.3 304h91.4C368.2 304 448 383.8 448 482.3c0 16.4-13.3 29.7-29.7 29.7H29.7C13.3 512 0 498.7 0 482.3zM504 312V248H440c-13.3 0-24-10.7-24-24s10.7-24 24-24h64V136c0-13.3 10.7-24 24-24s24 10.7 24 24v64h64c13.3 0 24 10.7 24 24s-10.7 24-24 24H552v64c0 13.3-10.7 24-24 24s-24-10.7-24-24z"
                    fill="#888"
                  />
                </svg>
                <svg
                  v-if="data.box?.fix == 1"
                  viewBox="0 -110 640 640"
                  width="16"
                  @click.stop="toggleFix(data)"
                  @contextmenu.prevent="toggleFix(data, null)"
                >
                  <path
                    d="M96 128a128 128 0 1 1 256 0A128 128 0 1 1 96 128zM0 482.3C0 383.8 79.8 304 178.3 304h91.4C368.2 304 448 383.8 448 482.3c0 16.4-13.3 29.7-29.7 29.7H29.7C13.3 512 0 498.7 0 482.3zM504 312V248H440c-13.3 0-24-10.7-24-24s10.7-24 24-24h64V136c0-13.3 10.7-24 24-24s24 10.7 24 24v64h64c13.3 0 24 10.7 24 24s-10.7 24-24 24H552v64c0 13.3-10.7 24-24 24s-24-10.7-24-24z"
                    fill="#6C4"
                  />
                </svg>
                <svg
                  v-if="data.box?.fix == -1"
                  viewBox="0 -110 640 640"
                  width="16"
                  @click.stop="toggleFix(data)"
                  @contextmenu.prevent="toggleFix(data, null)"
                >
                  <path
                    d="M38.8 5.1C28.4-3.1 13.3-1.2 5.1 9.2S-1.2 34.7 9.2 42.9l592 464c10.4 8.2 25.5 6.3 33.7-4.1s6.3-25.5-4.1-33.7L353.3 251.6C407.9 237 448 187.2 448 128C448 57.3 390.7 0 320 0C250.2 0 193.5 55.8 192 125.2L38.8 5.1zM264.3 304.3C170.5 309.4 96 387.2 96 482.3c0 16.4 13.3 29.7 29.7 29.7H514.3c3.9 0 7.6-.7 11-2.1l-261-205.6z"
                    fill="#E40"
                  />
                </svg>
              </div>
              <StarIcon
                v-if="mode == 'cleaning_detail' && !data.box?.useMint"
                @click.stop="toggleFavorite(data)"
                class="fs-14px"
                :style="{ color: data.box?.favorite ? '#FFD700' : '#888' }"
              />
            </div>
          </template>

          <template #header.edit>
            <help-button
              style="color: #fff"
              title="この列について"
              markdown="この列でソートするとPTシミュへの固定/除外でソートできます。"
            ></help-button>
          </template>

          <template #header.hitCheckList>
            整理備考
            <help-button
              style="color: #fff"
              title="エナジー/日"
              markdown="✅️がついている項目は「チェックリスト」に該当しているポケモンです。"
            />
          </template>

          <template #header.energyPerDay>
            エナジー<br />/日
            <help-button
              style="color: #fff"
              title="エナジー/日"
              markdown="おてつだいボーナスや他ポケモンに影響を与えるスキルの効果を抜きにして、自分自身だけで稼げるエナジーです。"
            />
          </template>

          <template #header.supportEnergyPerDay>
            サポート<br />エナジー/日
            <help-button
              style="color: #fff"
              title="サポートスコア/日"
              markdown="おてつだいボーナスやげんき回復系スキル、おてつだいサポートなどによる他ポケモンの効率上昇によって、追加で得られるであろうエナジーです。"
            />
          </template>

          <template #header.supportShardPerDay>
            サポート<br />ゆめかけ/日
            <help-button
              style="color: #fff"
              title="サポートゆめかけ/日"
              markdown="おてつだいボーナスやげんき回復系スキルによる他ポケモンの効率上昇、もしくはゆめのかけらボーナスやリサーチEXPボーナスによって、得られるであろうゆめのかけらの量です。
                リサーチEXPボーナス分は、リサーチランクがカンストしている場合だけゆめのかけらへの変換分として含みます。リサーチのイベント倍率はゆめのかけらボーナス分だけに掛け、EXP変換分やスキル獲得分には掛けません。
              "
            />
          </template>

          <template #index="{ data }">
            {{ data.box.index + 1 }}
          </template>

          <template #name="{ data }">
            <NameLabel :pokemon="data" :memoHidden="config.pokemonList.memo" />
          </template>

          <template #lv="{ data }">
            <LvLabel :pokemon="data" />
          </template>

          <template #foodNameList="{ data }">
            <div class="flex-row-center-center gap-2px">
              <div
                v-for="(food, i) of data.box.foodList"
                class="food"
                :class="{
                  disabled: i >= data.foodList.length,
                  error:
                    food?.length && data.base.foodNumListMap[food]?.[i] == null && food != null,
                }"
              >
                <template v-if="food">
                  <img :src="Food.map[food].img" />
                  <div class="num">{{ data.base.foodNumListMap[food]?.[i] }}</div>
                </template>
              </div>
            </div>
          </template>

          <template #skillLv="{ data }">
            <SkillLvLabel :pokemon="data" />
          </template>

          <template #subSkill="{ data }">
            <SubSkillLabelList class="sub-skill-list" :pokemon="data" />
          </template>

          <template #natureName="{ data }">
            <template v-if="data.box?.useMint">🌿</template>
            <NatureInfo v-else :nature="data.nature" />
          </template>

          <template #evaluate="{ data, column }">
            <EvaluateResult
              @click.stop
              :pokemon="data"
              :lv="column.lv"
              :type="column.templateType"
              :field="column.templateField"
            />
          </template>

          <template #evaluate_energy="{ data, column }">
            <EvaluateResult @click.stop :pokemon="data" :lv="column.lv" field="value" />
          </template>

          <template #specialty="{ data, column }">
            <EvaluateResult @click.stop :pokemon="data" :lv="column.lv" type="specialty" />
          </template>

          <template #specialty_num="{ data, column }">
            <EvaluateResult
              @click.stop
              :pokemon="data"
              :lv="column.lv"
              type="specialty"
              field="value"
            />
          </template>

          <template #candy="{ data, column }">
            <InputNumber
              type="number"
              class="w-50px"
              v-model="config.candy.bag[data.base.candyName]"
            />
          </template>

          <template #training="{ data, column }">
            <InputNumber
              type="number"
              class="w-50px"
              v-model="PokemonBox.list[data.box.index].original.training"
              @update:model-value="updateGrowthInfo(data)"
            />
          </template>

          <template #nextExp="{ data, column }">
            <InputNumber
              type="number"
              class="w-50px"
              v-model="PokemonBox.list[data.box.index].original.nextExp"
              @update:model-value="updateGrowthInfo(data)"
            />
          </template>

          <!-- <template #nextExp="{ data, column }">
            <InputNumber type="number" class="w-50px" v-model="data.nextExp" @update:model-value="updateGrowthInfo(data)" />
          </template> -->

          <template #afterList="{ data, column }">
            <div style="width: 12em; font-size: 80%">
              <NameLabel :pokemon="{ base: Pokemon.map[data.afterList[0]] }" memoHidden />
              <template v-if="data.afterList.length > 1">等</template>
            </div>
          </template>

          <template #pokemonSeedNo="{ data, column }">
            {{ Pokemon.map[data.base.seed].no }}
          </template>

          <template #pokemonNo="{ data, column }">
            {{ data.base.no }}
          </template>

          <template #hitCheckList="{ data, column }">
            <div class="w-100 flex-column-center-start">
              <template v-if="data.box.favorite">⭐️お気に入り</template>
              <template v-if="data.box.shiny && config.pokemonList.cleaning.shinyLock"
                >✨️色違い</template
              >
              <div v-for="{ type, pokemon, food, skill } in data.hitCheckList">
                <div class="flex-row-start-center">
                  ✅️
                  <template v-if="type == 'pokemon'">厳選度({{ pokemon.name }})</template>
                  <template v-if="type == 'food'"><img :src="food.img" class="w-20px" /></template>
                  <template v-if="type == 'skill'">{{ skill.name }}</template>
                </div>
              </div>
            </div>
          </template>
        </SortableTable>
      </AsyncWatcherArea>

      <ResultSummaryCard v-if="mode == 'candyBoost'" title="サマリ情報" class="flex-00auto">
        <div class="p-5px">
          <InputCheckbox v-model="config.pokemonList.candyBoostIncludeNormal">
            ブースト外も集計対象にする
          </InputCheckbox>
        </div>
        <div class="flex-row-start-center flex-wrap gap-10px p-5px">
          <div>かけら合計: {{ candyBoostSummary.shard.toLocaleString() }}</div>
          <div>消費アメ合計: {{ candyBoostSummary.candy.toLocaleString() }}</div>
          <div>
            不足アメ: {{ candyBoostSummary.shortage.toLocaleString() }} (ばんのうアメ換算 S:
            {{ candyBoostSummary.s.toLocaleString() }} / M:
            {{ candyBoostSummary.m.toLocaleString() }} / L:
            {{ candyBoostSummary.l.toLocaleString() }})
          </div>
        </div>
      </ResultSummaryCard>

      <div class="box-actions flex-row-start-center gap-5px">
        <FormButton class="execute" @click="addPokemon">ポケモン新規追加</FormButton>
        <FormButton @click="$router.push('/screenshot-import')">スクショから追加(β版)</FormButton>
        <!-- <FormButton @click="simulationPrepareTeam">準備シミュ</FormButton> -->
        <FormButton @click="showGoogleSpreadsheetPopup" class="ml-auto">
          Googleスプレッドシート連携
          <template v-if="PokemonBox.gsExportPromiseLocker.executing">(エクスポート中...)</template>
        </FormButton>
        <FormButton @click="showTsvPopup">TSVインポート/エクスポート</FormButton>
      </div>
    </div>

    <template v-if="mode == 'cleaning_detail'">
      <div class="pokemon-list mt-5px cleaning-detail-summary" v-show="cleaningDetailTab == 0">
        <AsyncWatcherArea :asyncWatcher="asyncWatcher">
          <SortableTable
            v-if="!asyncWatcher.executing"
            scroll
            :dataList="cleaningDetailSummaryList"
            :columnList="[
              {
                key: 'seedNo',
                name: '種ポケ\n図鑑No',
                type: Number,
                convert: (x) => Pokemon.map[x.seed]?.no,
              },
              { key: 'seed', name: '種ポケ' },
              { key: 'no', name: '図鑑No', type: Number },
              { key: 'name', name: '名前' },
              { key: 'berryName', name: 'きのみ', convert: (x) => x.berry?.name },
              { key: 'typeName', name: 'タイプ', convert: (x) => x.berry?.type },
              { key: 'specialty', name: 'とくい' },
              { key: 'num', name: 'ボックス内\n候補数', type: Number, sortDescendingFirst: true },
              {
                key: 'checklistHitNum',
                name: 'チェックリスト\n該当数',
                type: Number,
                sortDescendingFirst: true,
              },
              {
                key: 'cleaningCandidateNum',
                name: '整理候補',
                type: Number,
                sortDescendingFirst: true,
              },
              ...(config.pokemonList.cleaning.mintCalculation > 0
                ? [
                    {
                      key: 'mintCandidateNum',
                      name: 'ミント候補',
                      type: Number,
                      sortDescendingFirst: true,
                    },
                  ]
                : []),
              { key: 'dummy', name: '', convert: () => 0 },
            ]"
            :grid="4"
          >
            <template #dummy="{ data }">
              <div class="flex-row-start-center gap-5px">
                <FormButton
                  @click="
                    cleaningDetailSeed = null;
                    cleaningDetailPokemon = data.name == '全員' ? null : data.name;
                    cleaningDetailTab = 1;
                  "
                  >確認</FormButton
                >
                <FormButton
                  :disabled="(Pokemon.map[data.seed]?.afterList.length ?? 0) <= 1"
                  @click="
                    cleaningDetailPokemon = null;
                    cleaningDetailSeed = data.seed;
                    cleaningDetailTab = 1;
                  "
                  >種ポケで絞り込み</FormButton
                >
              </div>
            </template>
          </SortableTable>
        </AsyncWatcherArea>

        <div class="box-actions flex-row-start-center gap-5px">
          <FormButton class="execute" @click="addPokemon">ポケモン新規追加</FormButton>
          <FormButton @click="$router.push('/screenshot-import')">スクショから追加(β版)</FormButton>
          <div>PTシミュは別ページに移りました</div>
          <!-- <FormButton @click="simulationPrepareTeam">準備シミュ</FormButton> -->
          <FormButton @click="showGoogleSpreadsheetPopup" class="ml-auto">
            Googleスプレッドシート連携
            <template v-if="PokemonBox.gsExportPromiseLocker.executing"
              >(エクスポート中...)</template
            >
          </FormButton>
          <FormButton @click="showTsvPopup">TSVインポート/エクスポート</FormButton>
        </div>
      </div>
    </template>
  </div>
</template>

<style lang="scss" scoped>
.page {
  display: flex;
  flex-direction: column;
  height: 100%;

  .pokemon-list {
    flex: 1 1 0;
    display: flex;
    flex-direction: column;
    gap: 5px;

    label {
      display: inline-flex;
      flex-direction: row;
      align-items: center;
    }

    .shiny {
      font-weight: bold;
      color: #e52;
    }

    .food {
      width: 24px;
      height: 24px;
      padding: 1px;
      position: relative;

      &.disabled {
        opacity: 0.5;
      }
      &:not(.disabled) {
        background-color: #fff;
        border-radius: 3px;
        box-shadow: 0 1px 2px rgba(0, 0, 0, 0.3);
      }

      &.error {
        background-color: red;
      }

      img {
        width: 100%;
      }

      .num {
        position: absolute;
        right: 2px;
        bottom: -2px;
        font-weight: bold;
        font-size: 80%;

        text-shadow:
          0px 0px 3px #fff,
          0px 0px 3px #fff,
          0px 0px 3px #fff,
          0px 0px 3px #fff,
          0px 0px 3px #fff;
      }
    }

    .skill-lv {
      &.skill-lv-auto {
        color: #bbb;
      }
      &:not(.skill-lv-auto) {
        font-weight: bold;
      }
    }

    .sub-skill-list {
      display: flex;
      flex-direction: row;
      align-items: center;
      flex-wrap: wrap;
      gap: 3px;
    }

    .sub-skill {
      display: flex;
      justify-content: center;
      width: 11.5em;
      padding: 2px 0px;
      white-space: nowrap;
      position: relative;

      font-size: 80%;
      font-weight: bold;
      border-radius: 3px;

      &.short {
        width: 5em;
        padding: 2px 0;
      }

      &.disabled {
        opacity: 0.5;
        font-weight: normal;
      }

      &.sub-skill-1 {
        background-color: #f8f8f8;
        border: 1px #aaa solid;
        color: #333;
      }
      &.sub-skill-2 {
        background-color: #e0f0ff;
        border: 1px #9bd solid;
        color: #333;
      }
      &.sub-skill-3 {
        background-color: #fff4d0;
        border: 1px #b97 solid;
        color: #422;
      }

      img {
        position: absolute;
        width: 10px;
        top: -5px;
        right: -5px;
      }
    }

    .evaluate-detail {
      display: grid;
      font-size: 90%;
      gap: 3px 5px;
      grid-template-columns: 6em max-content;
      align-items: center;

      .best {
        font-weight: bold;
      }
    }

    .percentile {
      color: #04c;
      text-decoration: underline;
      // border-bottom: 1px #04C solid;
      cursor: pointer;

      &:hover {
        background-color: #0481;
      }
    }

    .async-watcher-area {
      display: flex;
      flex-direction: column;
      align-items: stretch;
      flex: 1 1 0;
    }
    .sortable-table {
      flex: 1 1 0;
    }

    &.cleaning-detail-summary {
      min-height: 0;

      .async-watcher-area,
      .sortable-table {
        min-height: 0;
      }
    }

    // 下部の操作群は表に押しつぶされないよう固定し、狭い画面では複数行に折り返す。
    .box-actions {
      flex: 0 0 auto;
      flex-wrap: wrap;
    }
  }
}

@media (max-width: 600px), (max-width: 900px) and (max-height: 500px) {
  :deep(.pokemon-name-column) {
    box-sizing: border-box;
    width: 60px;
    min-width: 60px;
    max-width: 60px;
  }

  .page .pokemon-list .mobile-hidden-action {
    display: none;
  }

  .page .pokemon-list .box-actions {
    width: 100%;

    // 折り返し後に自動マージンが大きな空白を作らないよう、モバイルでは解除する。
    .ml-auto {
      margin-left: 0 !important;
    }
  }
}
</style>
