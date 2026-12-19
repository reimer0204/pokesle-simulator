import {
  createBoxColumnSettings,
  normalizeBoxColumnSettings,
  type BoxColumnSettings,
} from './box-column-settings';

type BoxSort = { key: string; direction: 1 | -1 }[];

interface BoxTableState {
  sort: BoxSort;
  summarySort: BoxSort;
  filters: {
    lv?: { min: number; max: number };
    berryName?: string[];
    natureName?: string[];
    hitCheckList?: { checklist?: boolean; shiny?: boolean };
  };
  keyword: string;
  seed: string | null;
  pokemon: string | null;
}

function normalizeSort(value: unknown): BoxSort {
  if (!Array.isArray(value)) return [];
  return value
    .filter(
      (item) =>
        typeof item?.key === 'string' &&
        item.key &&
        (item.direction === 1 || item.direction === -1),
    )
    .map(({ key, direction }) => ({ key, direction }));
}

function normalizeBoxTable(value: any, legacy: any): BoxTableState {
  const filters: BoxTableState['filters'] = {};
  const lv = value?.filters?.lv;
  if (
    Number.isFinite(lv?.min) &&
    Number.isFinite(lv.max) &&
    1 <= lv.min &&
    lv.min <= lv.max &&
    lv.max <= 100 &&
    (lv.min !== 1 || lv.max !== 100)
  ) {
    filters.lv = { min: lv.min, max: lv.max };
  }
  for (const key of ['berryName', 'natureName'] as const) {
    const values = value?.filters?.[key];
    if (!Array.isArray(values)) continue;
    const names = values.filter((name) => typeof name === 'string' && name);
    if (names.length) filters[key] = names;
  }
  const flags = value?.filters?.hitCheckList;
  for (const key of ['checklist', 'shiny'] as const) {
    if (typeof flags?.[key] !== 'boolean') continue;
    filters.hitCheckList ??= {};
    filters.hitCheckList[key] = flags[key];
  }
  const seed = typeof value?.seed === 'string' && value.seed ? value.seed : null;
  return {
    sort: normalizeSort(value?.sort ?? legacy.sortableTable?.pokemonList2?.sort),
    summarySort: normalizeSort(value?.summarySort),
    filters,
    keyword: typeof value?.keyword === 'string' ? value.keyword : '',
    seed,
    pokemon: !seed && typeof value?.pokemon === 'string' && value.pokemon ? value.pokemon : null,
  };
}

export interface BoxDisplaySettings {
  table: BoxTableState;
  columns: BoxColumnSettings;
  pokedex: boolean;
  cleaningNotes: boolean;
  favorite: boolean;
  mintComparison: boolean;
  disableGrowth: boolean;
  disableEvolution: boolean;
  candySummary: boolean;
  mobileSingleColumn: boolean;
  candy: boolean;
  shinyLock: boolean;
  mintCalculation: 1 | 2 | 3 | 4;
  candyBoostIncludeNormal: boolean;
  boostMultiply: number | null;
  boostShard: number | null;
}

export interface BoxDisplayPreset {
  id: string;
  name: string;
  settings: BoxDisplaySettings;
}

export interface BoxDisplayPresets {
  selectedId: string;
  list: BoxDisplayPreset[];
}

// 旧保存値を維持し、4をミント後のみの表示に使う。
export function normalizeMintCalculation(value: unknown): 1 | 2 | 3 | 4 {
  return value === 2 || value === 3 || value === 4 ? value : 1;
}

export function createDefaultBoxDisplayPresets(legacy: any = {}): BoxDisplayPresets {
  const settings: BoxDisplaySettings = {
    table: normalizeBoxTable(null, legacy),
    columns: createBoxColumnSettings({}, legacy),
    pokedex: false,
    cleaningNotes: false,
    favorite: false,
    mintComparison: false,
    disableGrowth: false,
    disableEvolution: false,
    candySummary: false,
    mobileSingleColumn: false,
    candy: legacy.pokemonList?.candy ?? false,
    shinyLock: legacy.pokemonList?.cleaning?.shinyLock ?? true,
    mintCalculation: normalizeMintCalculation(legacy.pokemonList?.cleaning?.mintCalculation),
    candyBoostIncludeNormal: legacy.pokemonList?.candyBoostIncludeNormal ?? false,
    boostMultiply: legacy.candy?.boostMultiply === undefined ? 2 : legacy.candy.boostMultiply,
    boostShard: legacy.candy?.boostShard === undefined ? 5 : legacy.candy.boostShard,
  };
  const state: BoxDisplayPresets = {
    selectedId: 'normal',
    list: [
      { id: 'normal', name: '通常', settings: { ...settings } },
      {
        id: 'cleaning_detail',
        name: 'ボックス整理',
        settings: {
          ...settings,
          pokedex: true,
          cleaningNotes: true,
          favorite: true,
          mintComparison: true,
          disableEvolution: true,
          mobileSingleColumn: true,
        },
      },
      {
        id: 'candyBoost',
        name: 'アメブ',
        settings: {
          ...settings,
          candy: true,
          cleaningNotes: true,
          mintComparison: true,
          disableGrowth: true,
          disableEvolution: true,
          candySummary: true,
          mobileSingleColumn: true,
        },
      },
      {
        id: 'pureMint',
        name: 'まっしろミント',
        settings: { ...settings, mintComparison: true, mintCalculation: 4 },
      },
    ],
  };
  for (const preset of state.list) {
    preset.settings.table = normalizeBoxTable(null, legacy);
    preset.settings.columns = createBoxColumnSettings(preset.settings, legacy);
  }
  return state;
}

// 旧設定や欠損項目を補完し、削除済みの選択IDや不正な一覧から復旧する。
export function normalizeBoxDisplayPresets(value: any, legacy: any = {}): BoxDisplayPresets {
  const defaults = createDefaultBoxDisplayPresets(legacy);
  if (!Array.isArray(value?.list)) return defaults;
  const ids = new Set<string>();
  const list: BoxDisplayPreset[] = [];
  for (const item of value.list) {
    if (
      typeof item?.id !== 'string' ||
      !item.id ||
      ids.has(item.id) ||
      typeof item.name !== 'string' ||
      !item.name.trim()
    )
      continue;
    ids.add(item.id);
    const settings = { ...defaults.list[0].settings };
    for (const key of Object.keys(settings) as (keyof BoxDisplaySettings)[]) {
      const saved = item.settings?.[key];
      if (typeof settings[key] === 'boolean' && typeof saved === 'boolean') {
        (settings[key] as boolean) = saved;
      }
    }
    settings.mintCalculation = normalizeMintCalculation(item.settings?.mintCalculation);
    settings.columns = normalizeBoxColumnSettings(item.settings?.columns, settings, legacy);
    settings.table = normalizeBoxTable(item.settings?.table, legacy);
    // 独立していた旧チェックを、排他的な4つ目の選択肢へ引き継ぐ。
    if (item.settings?.pureMint === true) {
      settings.mintComparison = true;
      settings.mintCalculation = 4;
    }
    for (const key of ['boostMultiply', 'boostShard'] as const) {
      const saved = item.settings?.[key];
      if (saved === null || (typeof saved === 'number' && Number.isFinite(saved)))
        settings[key] = saved;
    }
    list.push({ id: item.id, name: item.name.trim(), settings });
  }
  if (!list.length) return defaults;
  return { selectedId: ids.has(value.selectedId) ? value.selectedId : list[0].id, list };
}

export function getSelectedBoxDisplayPreset(state: BoxDisplayPresets) {
  return state.list.find((preset) => preset.id === state.selectedId) ?? state.list[0];
}

let sequence = 0;
export function addBoxDisplayPreset(state: BoxDisplayPresets, name: string) {
  if (!name.trim()) return false;
  let id: string;
  do {
    id = globalThis.crypto?.randomUUID?.() ?? `preset-${Date.now().toString(36)}-${sequence++}`;
  } while (state.list.some((preset) => preset.id === id));
  state.list.push({
    id,
    name: name.trim(),
    settings: JSON.parse(JSON.stringify(getSelectedBoxDisplayPreset(state).settings)),
  });
  state.selectedId = id;
  return true;
}

export function moveBoxDisplayPreset(state: BoxDisplayPresets, id: string, offset: number) {
  const index = state.list.findIndex((preset) => preset.id === id);
  const target = index + offset;
  if (index < 0 || target < 0 || target >= state.list.length) return;
  const [preset] = state.list.splice(index, 1);
  state.list.splice(target, 0, preset);
}

export function deleteBoxDisplayPreset(state: BoxDisplayPresets, id: string) {
  if (state.list.length <= 1) return;
  const index = state.list.findIndex((preset) => preset.id === id);
  if (index < 0) return;
  state.list.splice(index, 1);
  if (state.selectedId === id)
    state.selectedId = state.list[Math.min(index, state.list.length - 1)].id;
}
