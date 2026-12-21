<script setup lang="ts">
import { mdiAccountMinus, mdiAccountPlus, mdiDelete, mdiDrag, mdiPencil, mdiStar } from '@mdi/js';
import { useBoxRowDrag } from '@/models/pokemon-box/use-box-row-drag';
import EditPokemonPopup from '../components/pokemon-edit-popup.vue';
import GoogleSpreadsheetPopup from '../components/google-spreadsheet-popup.vue';
import PokemonBoxTsvPopup from '../components/pokemon-box-tsv-popup.vue';
import ResourceEditPopup from '../components/resource-edit-popup.vue';
import SelectTableDetailPopup from '../components/evaluate-table-detail-popup.vue';
import SortableTable from '../components/sortable-table.vue';
import NatureInfo from '../components/status/nature-info.vue';
import NatureSelect from '../components/form/nature-select.vue';
import { markRaw } from 'vue';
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
import { BoxSimulationQueue, type BoxWorker } from '../models/pokemon-box/box-simulation-queue';
import Popup from '../models/popup/popup.ts';
import PokemonListSimulator from '../models/pokemon-box/pokemon-box-worker?worker';
import EvaluateResult from '@/components/page-assist/index/evaluate-result.vue';
import { evaluationAverage } from '@/models/pokemon-box/evaluation-average';
import SettingList from '@/components/util/setting-list.vue';
import type { PokemonBoxType, SimulatedPokemon } from '@/type.ts';
import SubSkill from '@/data/sub-skill.ts';
import InputCheckbox from '@/components/form/input-checkbox.vue';
import InputToggle from '@/components/form/input-toggle.vue';
import ResultSummaryCard from '@/components/result-summary-card.vue';
import BoxDisplaySettingsPopup from '@/components/box-display-settings-popup.vue';
import BoxDisplayPresetsPopup from '@/components/box-display-presets-popup.vue';
import { useBoxDisplayPresets } from '@/models/pokemon-box/use-box-display-presets';
import {
  boxInfoFields,
  cleaningNotesColumn,
  countFixedBoxColumns,
  hasCandyColumns,
  isBoxColumnVisible,
  orderBoxColumns,
  setBoxColumnGroupVisible,
} from '@/models/pokemon-box/box-column-settings';
import {
  getMintImprovedBoxIndexSet,
  filterMintPokemonList,
} from '@/models/pokemon-box/mint-display-filter';

const {
  config: displayConfig,
  begin: beginDisplayEditing,
  commit: finishDisplayEditing,
} = useConfigDraft(config);

type BoxSimulatedPokemon = SimulatedPokemon & {
  selected?: boolean;
  boostCandyNum?: number | null;
  boostCandyShard?: number | null;
  bestBoostCandyNum?: number | null;
  bestBoostCandyShard?: number | null;
  bestNormalCandyNum?: number | null;
  bestNormalCandyShard?: number | null;
};
const simulatedPokemonList = ref<BoxSimulatedPokemon[]>([]);
const asyncWatcher = AsyncWatcher.init();
const {
  state: displayPresets,
  selected: selectedDisplayPreset,
  settings: features,
} = useBoxDisplayPresets(config);
const presetOptions = computed(() =>
  displayPresets.value.list.map(({ id, name }) => ({ value: id, label: name })),
);
function showDisplayPresets() {
  Popup.show(BoxDisplayPresetsPopup, { state: displayPresets.value });
}
async function showResourceEditPopup() {
  const draft = useConfigDraft(config);
  draft.begin();
  await Popup.show(ResourceEditPopup, { config: draft.config.value });
  draft.commit();
}
function showDisplaySettings() {
  Popup.show(BoxDisplaySettingsPopup, {
    settings: features.value,
    name: selectedDisplayPreset.value.name,
    columns: availableColumnList.value,
  });
}
const mintCalculation = computed(() =>
  features.value.mintComparison && features.value.mintCalculation !== 4
    ? features.value.mintCalculation
    : 0,
);
const pureMint = computed(
  () => features.value.mintComparison && features.value.mintCalculation === 4,
);
const simulationConfig = computed(() =>
  features.value.disableGrowth ? { ...config.simulation, fix: false } : config.simulation,
);
const candyCountFormatter = new Intl.NumberFormat();
const candyColumnsVisible = computed(() => hasCandyColumns(features.value.columns));
const fixColumn = computed(() => countFixedBoxColumns(columnList.value, features.value.columns));
const boxTable = computed(() => features.value.table);
// 同じIDの初期プリセットにリセットした場合も、表の作業中の条件やページを持ち越さない。
const presetTableKey = computed(() => Symbol(selectedDisplayPreset.value.id));
const tableSetting = computed({
  get: () => ({
    sort: boxTable.value.sort,
    hiddenColumn: columnList.value
      .filter((column) => !isBoxColumnVisible(features.value.columns, column.key))
      .map((column) => column.key),
  }),
  set: (value) => {
    boxTable.value.sort = value.sort;
    const hidden = new Set(value.hiddenColumn);
    const settings = features.value.columns;
    for (const column of columnList.value) {
      const visible = !hidden.has(column.key);
      if (column.key === 'edit' || isBoxColumnVisible(settings, column.key) === visible) continue;
      if (column.key === 'boxInfo') {
        setBoxColumnGroupVisible(settings, 'boxInfo', visible, availableColumnList.value);
      } else {
        settings.visibility[column.key] = visible;
      }
    }
  },
});
const boxView = ref<'list' | 'summary'>('list');

const simulationQueue = new BoxSimulationQueue(
  () => new MultiWorker(PokemonListSimulator),
  simulatePokemonList,
);
onBeforeUnmount(() => {
  simulationQueue.close();
});

function createPokemonList(setConfig = false) {
  simulationQueue.request(setConfig);
}

async function simulatePokemonList(multiWorker: BoxWorker, setConfig: boolean) {
  await asyncWatcher.run(async (progressCounter: unknown) => {
    const startedAt = performance.now();
    const cleaning = features.value.disableEvolution;
    const pokemonList = PokemonBox.list.flatMap((box: PokemonBoxType) => [
      box,
      ...(mintCalculation.value > 0 && Nature.map[box.nature]?.good != null
        ? [{ ...box, nature: 'まじめ', useMint: true }]
        : []),
    ]);
    const result = await PokemonBox.simulation(
      pokemonList,
      multiWorker,
      EvaluateTable.source(config),
      {
        ...config,
        simulation: simulationConfig.value,
        cleaning,
        pureMint: pureMint.value,
        // サマリーは全モード共通なので、整理備考の表示にかかわらず判定する。
        checkListEnabled: true,
      },
      progressCounter,
      setConfig,
      true,
      { useEvaluateCache: true },
    );
    if (!simulationQueue.canApplyResult) return;
    simulatedPokemonList.value = result;
    processSimulatedPokemonList();
    await nextTick();
    console.info(
      `ボックス一覧の取得開始から計算結果の反映まで: ${(performance.now() - startedAt).toFixed(1)} ms`,
    );
  });
}

const isShowPokemonList = computed(() => {
  return boxView.value == 'list';
});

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
  const countedBoxIndexSet = new Set<number>();
  const countedSummaryBoxIndexMap = new Map<string, Set<number>>();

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
    if (boxIndex == null) continue;

    if (simulatedPokemon.box?.useMint) {
      if (
        boxIndex != null &&
        !originalChecklistHitMap.get(boxIndex) &&
        simulatedPokemon.hitCheckList?.length
      ) {
        allSummary.mintCandidateBoxIndexSet.add(boxIndex);
      }
    } else if (!countedBoxIndexSet.has(boxIndex)) {
      // 進化仮定などで複数行になっても、元個体は一度だけ数える。
      countedBoxIndexSet.add(boxIndex);
      allSummary.num++;
      allSummary.checklistHitNum += Number(originalChecklistHitMap.get(boxIndex));
      if (
        !originalChecklistHitMap.get(boxIndex) &&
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
        const counted = countedSummaryBoxIndexMap.get(pokemonName) ?? new Set<number>();
        if (counted.has(boxIndex)) continue;
        counted.add(boxIndex);
        countedSummaryBoxIndexMap.set(pokemonName, counted);
        summary.num++;
        summary.checklistHitNum += Number(originalChecklistHitMap.get(boxIndex));
        if (
          !originalChecklistHitMap.get(boxIndex) &&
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

const mintImprovedBoxIndexSet = computed(() =>
  mintCalculation.value === 1 || mintCalculation.value === 3
    ? getMintImprovedBoxIndexSet(simulatedPokemonList.value)
    : new Set<number>(),
);
const filteredPokemonList = computed(() => {
  const filterMintList = (pokemonList: BoxSimulatedPokemon[]) =>
    filterMintPokemonList(pokemonList, mintCalculation.value, mintImprovedBoxIndexSet.value);

  let pokemonList = simulatedPokemonList.value;
  if (boxTable.value.seed != null) {
    pokemonList = pokemonList.filter((x) => x.base.seed === boxTable.value.seed);
  } else if (boxTable.value.pokemon != null) {
    pokemonList = pokemonList.filter((x) => x.afterList.includes(boxTable.value.pokemon!));
  }

  if (!boxTable.value.keyword.length) return filterMintList(pokemonList);
  // ORで分けた各グループ内をANDで評価し、ANDを優先する。
  const keywordGroups = boxTable.value.keyword
    .split(/\|| OR /g)
    .map((keyword) =>
      keyword
        .trim()
        .split(/\s+AND\s+|\s+/g)
        .filter(Boolean),
    )
    .filter((keywords) => keywords.length > 0);
  if (!keywordGroups.length) return filterMintList(pokemonList);
  return filterMintList(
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
  return boxTable.value.seed != null || boxTable.value.pokemon != null;
});

function clearSummaryFilter() {
  boxTable.value.seed = null;
  boxTable.value.pokemon = null;
}

const candyBoostSummary = computed(() => {
  const seen = new Set<number>();
  const candyByName = new Map<string, number>();
  let shard = 0;
  let candy = 0;
  const includeNormal = config.pokemonList.candyBoostIncludeNormal;
  for (const pokemon of simulatedPokemonList.value) {
    if (!pokemon.box?.candyBoostTarget || pokemon.box.useMint || seen.has(pokemon.box.index)) continue;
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

function setCandyBoostTarget(index: number, checked: boolean) {
  PokemonBox.setCandyBoostTarget(index, checked);
  // 同じ個体から作られた進化先別・ミント後の行も、集計フラグだけ更新する。
  for (const { box } of simulatedPokemonList.value) {
    if (box?.index === index) box.candyBoostTarget = checked;
  }
}

// 必要アメ数の計算
function processSimulatedPokemonList() {
  const boxPokemonList = PokemonBox.list;
  for (const pokemon of simulatedPokemonList.value) {
    if (!pokemon.box) continue;
    const box = boxPokemonList[pokemon.box.index];
    if (!box) continue;
    pokemon.box.training = box.training;
    pokemon.box.nextExp = box.nextExp;
    pokemon.box.candyBoostTarget = !!box.candyBoostTarget;
    Object.assign(pokemon, Exp.calcRequireInfo(box, pokemon.nature, config));
  }
}

// 閉じる際の一括反映で、複数項目が変わっても再計算は1回にまとめる。
watch(
  () => [
    features.value.disableEvolution,
    pureMint.value,
    mintCalculation.value > 0,
    config.sleepTime,
    config.checkFreq,
    simulationConfig.value,
    config.teamSimulation.nightCapPikachu,
    simulationConfig.value.fix ? config.candy : null,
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
    // 育成仮定が無効なら、アメ情報だけを更新して一覧の計算結果と選択状態を維持する。
    if (!simulationConfig.value.fix) processSimulatedPokemonList();
  },
  { deep: true },
);

type BoxTableColumn = {
  key: string;
  name: string;
  type?: NumberConstructor | StringConstructor | null;
  class?: string;
  img?: string;
  fixed?: number;
  percent?: boolean;
  filter?: object;
  template?: string;
  templateType?: string;
  templateField?: 'score' | 'value';
  lv?: number | string;
  average?: (pokemon: SimulatedPokemon) => ReturnType<typeof evaluationAverage>;
  convert?: (pokemon: SimulatedPokemon & { box: PokemonBoxType }) => unknown;
};

const availableColumnList = computed(() => {
  const result: BoxTableColumn[] = [
    {
      key: 'edit',
      name: '',
      type: Number,
      convert: (item) => (item.box?.fix == -1 ? 2 : item.box?.fix),
    },
  ];

  {
    result.push({
      key: 'pokemonSeedNo',
      name: '種ポケ\n図鑑No',
      type: Number,
      convert: (x) => x.base.seed ? Pokemon.map[x.base.seed].order : x.base.order,
    });
    result.push({ key: 'pokemonNo', name: '図鑑\nNo', type: Number, convert: (x) => x.base.order });
  }

  result.push(
    { key: 'index', name: 'No', type: Number, convert: (x) => x.box.index },
    {
      key: 'boxInfo',
      name: 'ボックス情報',
      type: String,
      class: 'box-info-column',
      convert: (x) => x.box.name,
    },
    {
      key: 'name',
      name: '名前',
      type: String,
      class: 'pokemon-name-column',
      convert: (x) => x.box.name,
    },
  );

  result.push(cleaningNotesColumn);

  {
    result.push({ key: 'memo', name: 'メモ', type: String, convert: (x) => x.box.memo ?? '' });
  }

  result.push(
    { key: 'lv', name: 'Lv', type: Number, filter: { type: 'range', min: 1, max: 100 } },
    // { key: 'useCandy', name: '使用アメ', type: Number },
    // { key: 'useShard', name: '使用ゆめかけ', type: Number },

    { key: 'foodNameList', name: '食材', type: null, convert: (x) => x.box.foodList },
    { key: 'skillLv', name: 'ｽｷﾙ\nLv', type: null, convert: (x) => x.fixedSkillLv },
    { key: 'subSkill', name: 'サブスキル', type: null, convert: (x) => x.box.subSkillList },
    {
      key: 'natureName',
      name: '性格',
      type: null,
      convert: (x) => x.box.nature,
      filter: { type: 'select', editor: markRaw(NatureSelect), width: 600 },
    },
    { key: 'score', name: 'スコア', type: Number, fixed: 1 },
  );

  const evaluateList = [
    { key: 'energy', name: '' },
    { key: 'specialty', name: '得意' },
    { key: 'berry', name: 'きのみ' },
    { key: 'food', name: '食材' },
    { key: 'skill', name: 'スキル' },
  ] as const;

  const lvList = Object.entries(config.selectEvaluate.levelList)
    .filter(([, enable]) => enable)
    .map(([lv]) => Number(lv));
  for (const { key, name } of evaluateList) {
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
    for (const [suffix, label] of [['average', '平均'], ['geometricMean', '相乗平均']]) {
      const columnKey = `${key}_percentile_${suffix}`;
      const average = (pokemon: SimulatedPokemon) =>
        evaluationAverage(pokemon.evaluateResult, lvList, key, suffix === 'geometricMean');
      result.push({
        key: columnKey,
        name: `${name}厳選\n(${label})`,
        lv: suffix,
        percent: true,
        template: 'evaluate',
        templateType: key,
        templateField: 'score',
        average,
        convert: (x) => average(x).best?.score,
      });
    }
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

      {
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

  {
    result.push(
      { key: 'candy', name: '所持ｱﾒ', convert: (x) => config.candy.bag[x.base.candyName] },
      { key: 'training', name: '目標Lv', convert: (x) => x?.box.training },
      { key: 'nextExp', name: '次Lv迄\nのExp', convert: (x) => x?.box.nextExp },
      { key: 'candyBoostTarget', name: 'アメブ\n集計対象', convert: (x) => !!x.box?.candyBoostTarget },
      { key: 'normalCandyNum', name: '通常\nｱﾒ', type: Number, template: 'requiredCandy' },
      { key: 'normalCandyShard', name: '通常\nゆめかけ', type: Number },
      { key: 'boostCandyNum', name: 'ﾌﾞｰｽﾄ\nｱﾒ', type: Number, template: 'requiredCandy' },
      { key: 'boostCandyShard', name: 'ﾌﾞｰｽﾄ\nゆめかけ', type: Number },
      { key: 'bestBoostCandyNum', name: '最適\nﾌﾞｰｽﾄ', type: Number },
      { key: 'bestBoostCandyShard', name: '最適ﾌﾞｰｽﾄ\nゆめかけ', type: Number },
      { key: 'bestNormalCandyNum', name: '最適\n通常', type: Number },
      { key: 'bestNormalCandyShard', name: '最適通常\nゆめかけ', type: Number },
    );
  }

  {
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

  {
    for (let food of Food.list) {
      result.push({ key: food.name, name: food.name, img: food.img, type: Number, fixed: 1 });
    }
  }

  {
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

const visibleBoxInfo = computed(() =>
  boxInfoFields
    .filter(({ key }) => isBoxColumnVisible(features.value.columns, key))
    .map(({ field }) => field),
);
const columnList = computed(() =>
  orderBoxColumns(availableColumnList.value, features.value.columns).map((column) => {
    // SortableTableは非表示列も変換するため、不要なレベル集計を省く。
    if (column.average && !isBoxColumnVisible(features.value.columns, column.key))
      return { ...column, convert: undefined };
    if (column.key === 'boxInfo') return { ...column, fields: visibleBoxInfo.value };
    if (
      column.key === 'index' ||
      column.key === 'lv' ||
      !boxInfoFields.some(({ field }) => field === column.key)
    )
      return column;
    return { ...column, template: 'boxInfo', fields: [column.key] };
  }),
);

async function showEditPopup(pokemon) {
  if (pokemon.box.useMint) return;
  if (!(await simulationQueue.waitUntilIdle())) return;
  if (await Popup.show(EditPokemonPopup, { index: pokemon.box.index })) {
    createPokemonList();
  }
}

const canDragPokemon = computed(() => {
  const sort = boxTable.value.sort;
  return (
    features.value.columns.actions.edit &&
    !isPokemonListFiltered.value &&
    !boxTable.value.keyword.trim() &&
    (!sort.length || (sort.length === 1 && sort[0].key === 'index'))
  );
});
const { draggingIndex, lineStyle, startDrag } = useBoxRowDrag(movePokemon);

// 行の高さは他のセルに合わせ、折り返したアイコンの幅だけを先頭列に確保する。
const actionObserver = new ResizeObserver((entries) => {
  const widths = entries.map(({ target }) => target.scrollWidth);
  entries.forEach(({ target }, i) => {
    (target as HTMLElement).style.setProperty('--actions-width', `${widths[i]}px`);
  });
});
// 行の高さが変わらない場合も、表示するアイコンが変わったときだけ幅を測り直す。
const actionLayout = computed(() => {
  const { actions } = features.value.columns;
  return visibleBoxInfo.value.length
    ? [...Object.values(actions), canDragPokemon.value].join()
    : null;
});
const vStackActions = {
  mounted(el: HTMLElement, { value }: { value: string | null }) {
    if (value) actionObserver.observe(el);
  },
  updated(el: HTMLElement, { value, oldValue }: { value: string | null; oldValue: string | null }) {
    if (value === oldValue) return;
    actionObserver.unobserve(el);
    if (value) actionObserver.observe(el);
    else el.style.removeProperty('--actions-width');
  },
  unmounted(el: HTMLElement) {
    actionObserver.unobserve(el);
  },
};
onBeforeUnmount(() => actionObserver.disconnect());

function movePokemon(index: number, offset: number) {
  const targetIndex = index + offset;
  if (simulationQueue.busy || targetIndex < 0 || targetIndex >= PokemonBox.list.length) return;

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
  if (!(await simulationQueue.waitUntilIdle())) return;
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

function toggleFix(data: SimulatedPokemon & { fix?: number | null }, reset = false) {
  if (!data.box || data.box.useMint) return;
  const pokemon = PokemonBox.list[data.box.index];
  if (reset) pokemon.fix = null;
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

// 進化先別の行が複数選択されても、元の個体は一度だけ削除する。
const selectedBoxIndexes = computed(() => {
  const indexes = new Set<number>();
  for (const { selected, box } of simulatedPokemonList.value) {
    if (selected && box && !box.favorite && !box.useMint) indexes.add(box.index);
  }
  return indexes;
});

function clearSelection() {
  for (const pokemon of simulatedPokemonList.value) {
    if (pokemon.selected) pokemon.selected = false;
  }
}

function deleteSelectedPokemon() {
  const indexes = selectedBoxIndexes.value;
  if (
    !indexes.size ||
    !confirm(`選択したポケモン(${indexes.size}匹)を削除します。よろしいですか？`)
  )
    return;
  PokemonBox.delete(...indexes);
  clearSelection();
  createPokemonList();
}

// ドラッグ中の案内だけを選択バーの上に配置する。
const selectionBarHeight = ref(0);
const selectionBarObserver = new ResizeObserver(([entry]) => {
  selectionBarHeight.value = entry.target.getBoundingClientRect().height;
});
function observeSelectionBar(el: Element) {
  selectionBarObserver.disconnect();
  selectionBarObserver.observe(el);
}
function releaseSelectionBar() {
  selectionBarObserver.disconnect();
  selectionBarHeight.value = 0;
}
onBeforeUnmount(() => selectionBarObserver.disconnect());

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
      <CommonSetting defer-commit :disable-growth="features.disableGrowth" />

      <SettingButton title="表示設定" @open="beginDisplayEditing" @close="finishDisplayEditing">
        <template #label>
          <div class="inline-flex-row-center">表示設定</div>
        </template>

        <SettingTable>
          <tr>
            <th>サブスキル名省略</th>
            <td>
              <div class="flex-row-start-center flex-wrap gap-10px">
                <InputRadio
                  v-for="(label, level) in ['省略なし', '省略Lv1', '省略Lv2']"
                  :key="level"
                  v-model="displayConfig.pokemonList.subSkillShort"
                  :value="level"
                >
                  {{ label }}
                </InputRadio>
              </div>
            </td>
          </tr>
          <tr>
            <th>厳選</th>
            <td>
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
            <th>表示設定</th>
            <td>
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

    <div class="box-display-settings flex-row-start-start flex-wrap gap-3px mt-5px">
      <SettingList class="box-settings">
        <div>
          <label>表示</label>
          <div class="flex-row-start-center flex-wrap gap-10px">
            <InputToggle
              v-model="displayPresets.selectedId"
              :options="presetOptions"
              wrap
              aria-label="表示プリセット"
            />
            <div class="flex-row-start-center flex-wrap gap-5px">
              <SettingButton @click="showDisplayPresets">
                <template #label>プリセット管理</template>
              </SettingButton>
              <SettingButton @click="showDisplaySettings">
                <template #label>表示カスタマイズ</template>
              </SettingButton>
            </div>
          </div>
        </div>

        <div>
          <label>キーワード</label>
          <div>
            <InputText
              type="text"
              class="w-150px"
              v-model="boxTable.keyword"
              placeholder="名前、食材、スキル名等"
            />
          </div>
        </div>

        <div v-if="candyColumnsVisible">
          <label>アメブースト</label>
          <div class="flex-row-start-center flex-wrap gap-10px">
            <div>
              EXP&nbsp;<InputNumber class="w-40px" v-model="features.boostMultiply" /> 倍
            </div>
            <div>
              かけら&nbsp;<InputNumber class="w-40px" v-model="features.boostShard" /> 倍
            </div>
            <SettingButton @click="showResourceEditPopup">
              <template #label>アメ・ゆめのかけら管理</template>
            </SettingButton>
          </div>
        </div>
      </SettingList>
      <InputToggle
        class="box-view-toggle"
        v-model="boxView"
        aria-label="表示切り替え"
        :options="[
          { value: 'list', label: '一覧' },
          { value: 'summary', label: 'サマリー' },
        ]"
      />
    </div>
    <BaseAlert
      v-if="isShowPokemonList && isPokemonListFiltered"
      class="mt-5px"
      closable
      close-label="サマリーの絞り込みを解除"
      @close="clearSummaryFilter"
    >
      絞り込み: {{ boxTable.seed ?? boxTable.pokemon }}
    </BaseAlert>

    <div class="pokemon-list mt-5px" v-if="isShowPokemonList">
      <AsyncWatcherArea :asyncWatcher="asyncWatcher">
        <SortableTable
          :key="presetTableKey"
          :initial-filters="boxTable.filters"
          @update:filters="boxTable.filters = $event"
          :dataList="filteredPokemonList"
          :columnList="columnList"
          v-model:setting="tableSetting"
          :fixColumn="fixColumn"
          :pager="config.pokemonList.pageUnit"
          scroll
          :grid="4"
          @clickRow="
            (data) => {
              if (features.columns.actions.select)
                data.selected = !data.box?.favorite && !data.box?.useMint && !data.selected;
            }
          "
          selectedField="selected"
        >
          <template #filter.berryName="{ option }">
            <img :src="option.img" alt="" class="w-20px h-20px" />{{ option.label }}
          </template>
          <template #edit="{ data, isFiltered }">
            <span v-if="data.box?.useMint" hidden :data-box-index="data.box.index"></span>
            <div
              v-else
              v-stack-actions="actionLayout && actionLayout + isFiltered"
              :class="visibleBoxInfo.length ? 'stacked-actions' : 'flex-row-start-center'"
              class="pokemon-actions gap-3px"
              :data-box-index="data.box.index"
            >
              <FormButton
                v-if="canDragPokemon && !isFiltered"
                class="pokemon-drag-handle"
                type="button"
                title="ドラッグで並び替え"
                :aria-label="`No.${data.box.index + 1}を並び替え`"
                @click.stop
                @pointerdown="
                  !simulationQueue.busy &&
                  startDrag($event, data.box.index, boxTable.sort[0]?.direction ?? 1)
                "
              >
                <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                  <path :d="mdiDrag" />
                </svg>
              </FormButton>
              <div v-if="features.columns.actions.select">
                <InputCheckbox v-model="data.selected" readonly :disabled="data.box.favorite" />
              </div>
              <FormButton
                v-if="features.columns.actions.edit"
                type="button"
                title="編集"
                aria-label="編集"
                @click.stop="showEditPopup(data)"
              >
                <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                  <path :d="mdiPencil" />
                </svg>
              </FormButton>
              <FormButton
                v-if="features.columns.actions.delete"
                type="button"
                title="削除"
                aria-label="削除"
                :disabled="data.box.favorite"
                @click.stop="deletePokemon(data.box.index)"
              >
                <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                  <path :d="mdiDelete" />
                </svg>
              </FormButton>
              <FormButton
                v-if="features.columns.actions.fix"
                type="button"
                title="チームのシミュレーションで固定・除外する設定"
                :aria-label="
                  data.box.fix === 1
                    ? '固定中：除外する'
                    : data.box.fix === -1
                      ? '除外中：解除する'
                      : '固定する'
                "
                :class="{ included: data.box.fix === 1, excluded: data.box.fix === -1 }"
                @click.stop="toggleFix(data)"
                @contextmenu.prevent="toggleFix(data, true)"
              >
                <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                  <path :d="data.box.fix === -1 ? mdiAccountMinus : mdiAccountPlus" />
                </svg>
              </FormButton>
              <FormButton
                v-if="features.columns.actions.favorite"
                type="button"
                title="お気に入り"
                aria-label="お気に入り"
                :aria-pressed="!!data.box.favorite"
                :class="{ favorite: data.box.favorite }"
                @click.stop="toggleFavorite(data)"
              >
                <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                  <path :d="mdiStar" />
                </svg>
              </FormButton>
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

          <template #lv="{ data }">
            <LvLabel :pokemon="data" />
          </template>

          <template #boxInfo="{ data, column }">
            <div
              v-if="
                column.key === 'boxInfo' &&
                (column.fields.includes('index') ||
                  column.fields.includes('name') ||
                  column.fields.includes('lv'))
              "
              class="box-info-heading"
            >
              <span v-if="column.fields.includes('index')">{{ data.box.index + 1 }}. </span>
              <NameLabel v-if="column.fields.includes('name')" :pokemon="data" memoHidden />
              <span v-if="column.fields.includes('lv')">{{ ` (Lv${data.lv})` }}</span>
            </div>
            <template v-for="field in column.fields" :key="field">
              <NameLabel
                v-if="column.key === 'name'"
                :pokemon="data"
                :memoHidden="isBoxColumnVisible(features.columns, 'memo')"
              />
              <span v-else-if="field === 'memo' && data.box.memo" class="box-memo">{{
                data.box.memo
              }}</span>
              <div v-else-if="field === 'foodNameList'" class="flex-row-center-center gap-2px">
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
              <SubSkillLabelList
                v-else-if="field === 'subSkill'"
                class="sub-skill-list"
                :pokemon="data"
              />
              <template v-else-if="field === 'natureName'">
                <span v-if="data.box?.useMint">🌿</span>
                <NatureInfo v-else :nature="data.nature" />
              </template>
            </template>
          </template>

          <template #skillLv="{ data }">
            <SkillLvLabel :pokemon="data" />
          </template>

          <template #evaluate="{ data, column }">
            <EvaluateResult
              @click.stop
              :pokemon="data"
              :lv="column.lv"
              :type="column.templateType"
              :field="column.templateField"
              :average="column.average?.(data)"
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

          <template #candyBoostTarget="{ data }">
            <InputCheckbox
              v-if="data.box"
              class="flex-row-center-center"
              :model-value="!!data.box.candyBoostTarget"
              role="checkbox"
              :aria-label="data.box.name + 'のアメブ集計対象'"
              :aria-checked="!!data.box.candyBoostTarget"
              tabindex="0"
              @click.stop
              @keydown.space.prevent.stop="setCandyBoostTarget(data.box.index, !data.box.candyBoostTarget)"
              @update:model-value="setCandyBoostTarget(data.box.index, $event)"
            />
          </template>

          <template #requiredCandy="{ data, value }">
            <span
              v-if="value != null"
              :class="{ 'candy-shortage': value > (config.candy.bag[data.base.candyName] ?? 0) }"
            >
              {{ candyCountFormatter.format(value) }}
            </span>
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
        <Teleport to="body">
          <template v-if="draggingIndex !== null">
            <div v-if="lineStyle" class="pokemon-drop-line" :style="lineStyle"></div>
            <div
              class="pokemon-drag-guide"
              role="status"
              :style="{ bottom: `${selectionBarHeight + 8}px` }"
            >
              No.{{ draggingIndex + 1 }} を移動中　ページ番号に重ねてページ切り替え
            </div>
          </template>
        </Teleport>
      </AsyncWatcherArea>

      <ResultSummaryCard v-if="features.candySummary" title="サマリ情報" class="flex-00auto">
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

    <Transition
      name="selection-bar"
      @enter="observeSelectionBar"
      @after-leave="releaseSelectionBar"
    >
      <div
        v-if="isShowPokemonList && selectedBoxIndexes.size"
        class="selection-bar flex-row-center-center flex-wrap gap-10px"
        role="group"
        aria-label="選択したポケモンの操作"
      >
        <FormButton @click="clearSelection">選択解除</FormButton>
        <FormButton class="important" @click="deleteSelectedPokemon">
          選択したポケモン({{ selectedBoxIndexes.size }}匹)を削除
        </FormButton>
      </div>
    </Transition>

    <template v-if="boxView == 'summary'">
      <div class="pokemon-list mt-5px cleaning-detail-summary">
        <AsyncWatcherArea :asyncWatcher="asyncWatcher">
          <SortableTable
            v-if="!asyncWatcher.executing"
            scroll
            :key="presetTableKey"
            :setting="{ sort: boxTable.summarySort }"
            @update:setting="boxTable.summarySort = $event.sort"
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
              ...(mintCalculation > 0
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
                    boxTable.seed = null;
                    boxTable.pokemon = data.name == '全員' ? null : data.name;
                    boxView = 'list';
                  "
                  >確認</FormButton
                >
                <FormButton
                  :disabled="(Pokemon.map[data.seed]?.afterList.length ?? 0) <= 1"
                  @click="
                    boxTable.pokemon = null;
                    boxTable.seed = data.seed;
                    boxView = 'list';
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
.candy-shortage {
  color: var(--color-danger-strong);
  font-weight: bold;
}

.selection-bar {
  position: fixed;
  inset: auto 0 0;
  z-index: 4;
  padding: 10px 10px calc(10px + env(safe-area-inset-bottom, 0px));
  border-top: 1px solid var(--color-line);
  background: var(--color-surface);

  &-enter-active,
  &-leave-active {
    transition: transform 0.2s ease;
  }

  &-leave-active {
    pointer-events: none;
  }

  &-enter-from,
  &-leave-to {
    transform: translateY(100%);
  }

  @media (prefers-reduced-motion: reduce) {
    transition: none;
  }
}

.pokemon-drop-line,
.pokemon-drag-guide {
  position: fixed;
  z-index: 10;
  pointer-events: none;
}
.pokemon-drop-line {
  height: 3px;
  background: #e32636;
}
.pokemon-drag-guide {
  right: 8px;
  max-width: calc(100vw - 40px);
  padding: 6px 10px;
  border-radius: 6px;
  background: var(--color-primary-strong);
  color: white;
  font-size: 12px;
}
.page {
  display: flex;
  flex-direction: column;
  height: 100%;

  .box-display-settings {
    flex: 0 0 auto;

    .box-settings {
      display: contents;

      > div,
      > div > div {
        min-width: 0;
        max-width: 100%;
      }
    }

    .box-view-toggle {
      margin-left: auto;
      align-self: flex-end;
    }
  }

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

    :deep(td.number:has(> .stacked-actions)) {
      justify-content: center;
    }

    .pokemon-actions {
      --action-size: 20px;

      > * {
        display: grid;
        place-items: center;
        width: var(--action-size);
        height: var(--action-size);
        flex: none;
      }

      .form-button > svg {
        width: var(--action-size);
        height: var(--action-size);
      }

      .form-button {
        padding: 0;
        border: none;
        color: var(--color-muted);

        &,
        &:hover:not(:disabled) {
          background: transparent;
          box-shadow: none;
          transform: none;
        }

        &:disabled {
          opacity: 0.4;
        }
        &.included {
          color: var(--color-mint);
        }
        &.excluded {
          color: var(--color-danger-strong);
        }
        &.favorite {
          color: #ffd700;
        }
        &.pokemon-drag-handle {
          color: var(--color-primary);
          cursor: grab;
          touch-action: none;
          user-select: none;
        }
      }

      &.stacked-actions {
        display: flex;
        flex-flow: column wrap;
        justify-content: center;
        align-items: center;
        align-content: flex-start;
        width: var(--action-size);
        margin-right: calc(var(--actions-width, var(--action-size)) - var(--action-size));
        height: 0;
        min-height: max(var(--action-size), 100%);
        flex: none;
      }
    }

    :deep(td.box-info-column) {
      flex-direction: column;
      justify-content: center;
      align-items: flex-start;
      gap: 3px;
      width: 10em;
      min-width: min-content;
      overflow-wrap: anywhere;

      .box-info-heading {
        white-space: nowrap;
      }

      .sub-skill-list {
        max-width: 100%;
      }

      .box-memo {
        white-space: pre-wrap;
      }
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

  .page .pokemon-list .box-actions {
    width: 100%;

    // 折り返し後に自動マージンが大きな空白を作らないよう、モバイルでは解除する。
    .ml-auto {
      margin-left: 0 !important;
    }
  }
}
</style>
