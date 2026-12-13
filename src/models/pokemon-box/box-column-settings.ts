export const boxColumnGroups = [
  ['pokedex', '図鑑番号'],
  ['index', 'No'],
  ['name', '名前'],
  ['cleaningNotes', '整理備考'],
  ['memo', 'メモ'],
  ['lv', 'Lv'],
  ['foodNameList', '食材構成'],
  ['skillLv', 'スキルLv'],
  ['subSkill', 'サブスキル'],
  ['natureName', '性格'],
  ['score', 'スコア'],
  ['energyEvaluate', '厳選度（総合）'],
  ['specialtyEvaluate', '厳選度（とくい）'],
  ['berryEvaluate', '厳選度（きのみ）'],
  ['foodEvaluate', '厳選度（食材）'],
  ['skillEvaluate', '厳選度（スキル）'],
  ['candy', 'アメ情報'],
  ['baseInfo', '基礎情報'],
  ['foodCounts', '食材獲得数'],
  ['helpSimulation', 'おてつだい詳細'],
  ['berrySimulation', 'きのみ詳細'],
  ['foodSimulation', '食材詳細'],
  ['inventorySimulation', '所持数・いつ育'],
  ['skillSimulation', 'スキル詳細'],
  ['energySimulation', 'エナジー・サポート'],
] as const;

export const boxActionLabels = {
  select: 'チェックボックス',
  edit: '編集ボタン',
  delete: '削除ボタン',
  fix: '固定/除外ボタン',
  favorite: 'お気に入りボタン',
};

export const candyColumnKeys = [
  'candy',
  'training',
  'nextExp',
  'normalCandyNum',
  'normalCandyShard',
  'boostCandyNum',
  'boostCandyShard',
  'bestBoostCandyNum',
  'bestBoostCandyShard',
  'bestNormalCandyNum',
  'bestNormalCandyShard',
];
const groupedKeys: Record<string, readonly string[]> = {
  pokedex: ['pokemonSeedNo', 'pokemonNo'],
  cleaningNotes: ['hitCheckList'],
  candy: candyColumnKeys,
  baseInfo: ['no', 'afterList', 'berryName', 'skillName'],
  helpSimulation: ['speed', 'dayHelpNum', 'nightHelpNum'],
  berrySimulation: ['berryNum', 'bEpH', 'bEpD'],
  foodSimulation: ['foodRate', 'foodNum', 'fEpH', 'foodHelpNumPerDay', 'fEpD'],
  inventorySimulation: ['bag', 'bagFullHelpNum', 'normalHelpNum', 'berryHelpNum'],
  skillSimulation: [
    'fixedSkillLv',
    'skillRate',
    'ceilSkillRate',
    'skillPerDay',
    'skillEnergyPerDay',
    'shard',
  ],
  energySimulation: [
    'pickupEnergyPerHelp',
    'pickupEnergyPerDay',
    'energyPerDay',
    'supportEnergyPerDay',
    'supportShardPerDay',
  ],
};

export interface BoxColumnSettings {
  actions: Record<keyof typeof boxActionLabels, boolean>;
  visibility: Record<string, boolean>;
  groupVisibility: Record<string, boolean>;
  groupOrder: string[];
  fixedThrough: string | null;
}

export interface BoxColumn {
  key: string;
  name?: string;
}

export function getBoxColumnGroup(key: string) {
  const evaluate = /^(energy|specialty|berry|food|skill)_(percentile|value)_/.exec(key);
  if (evaluate) return `${evaluate[1]}Evaluate`;
  for (const [group, keys] of Object.entries(groupedKeys)) {
    if (keys.includes(key)) return group;
  }
  return boxColumnGroups.some(([group]) => group === key) ? key : 'foodCounts';
}

// 旧プリセットと共通の表示設定を、一度だけ列単位の初期状態へ引き継ぐ。
export function createBoxColumnSettings(features: any = {}, legacy: any = {}): BoxColumnSettings {
  const display = legacy.pokemonList ?? {};
  const evaluate = display.evaluateList ?? 2;
  const groupVisibility: Record<string, boolean> = {
    pokedex: features.pokedex ?? false,
    cleaningNotes: features.cleaningNotes ?? false,
    memo: display.memo ?? false,
    candy: features.candy ?? display.candy ?? false,
    energyEvaluate: evaluate >= 1,
    specialtyEvaluate: evaluate === 2,
    berryEvaluate: evaluate === 3,
    foodEvaluate: evaluate === 3,
    skillEvaluate: evaluate === 3,
    baseInfo: display.baseInfo ?? true,
    foodCounts: display.foodInfo ?? false,
  };
  for (const [group] of boxColumnGroups) {
    if (group.endsWith('Simulation')) groupVisibility[group] = display.simulatedInfo ?? false;
  }
  const visibility: Record<string, boolean> = {};
  // 元値の列はレベルの追加時にも従来の選択を引き継ぐ。
  groupVisibility.evaluateValues = display.selectEnergy ?? false;
  for (const key of legacy.sortableTable?.pokemonList2?.hiddenColumn ?? []) {
    if (typeof key === 'string') visibility[key] = false;
  }
  return {
    actions: {
      select: true,
      edit: true,
      delete: true,
      fix: true,
      favorite: features.favorite ?? false,
    },
    visibility,
    groupVisibility,
    groupOrder: boxColumnGroups.map(([key]) => key),
    fixedThrough: display.fixScore ? 'score' : 'name',
  };
}

export function normalizeBoxColumnSettings(value: any, features: any = {}, legacy: any = {}) {
  const result = createBoxColumnSettings(features, legacy);
  if (!value || typeof value !== 'object') return result;
  for (const key of Object.keys(boxActionLabels) as (keyof typeof boxActionLabels)[]) {
    if (typeof value.actions?.[key] === 'boolean') result.actions[key] = value.actions[key];
  }
  for (const key of ['visibility', 'groupVisibility'] as const) {
    if (value[key] && typeof value[key] === 'object' && !Array.isArray(value[key])) {
      result[key] = Object.fromEntries(
        Object.entries(value[key]).filter(([, enabled]) => typeof enabled === 'boolean'),
      ) as Record<string, boolean>;
    }
  }
  if (Array.isArray(value.groupOrder)) {
    const valid = new Set(boxColumnGroups.map(([key]) => key as string));
    result.groupOrder = [
      ...new Set<string>(
        value.groupOrder.filter((key: unknown) => typeof key === 'string' && valid.has(key)),
      ),
    ];
    for (const [key] of boxColumnGroups)
      if (!result.groupOrder.includes(key)) result.groupOrder.push(key);
  }
  if (value.fixedThrough === null || typeof value.fixedThrough === 'string')
    result.fixedThrough = value.fixedThrough;
  return result;
}

export function isBoxColumnVisible(settings: BoxColumnSettings, key: string) {
  if (key === 'edit') return Object.values(settings.actions).some(Boolean);
  if (typeof settings.visibility[key] === 'boolean') return settings.visibility[key];
  if (/_(value)_/.test(key) && settings.groupVisibility.evaluateValues === false) return false;
  return settings.groupVisibility[getBoxColumnGroup(key)] !== false;
}

export function hasCandyColumns(settings: BoxColumnSettings) {
  return candyColumnKeys.some((key) => isBoxColumnVisible(settings, key));
}

export function orderBoxColumns<T extends BoxColumn>(columns: T[], settings: BoxColumnSettings) {
  const order = new Map(settings.groupOrder.map((key, index) => [key, index]));
  return [...columns].sort((a, b) => {
    if (a.key === 'edit') return -1;
    if (b.key === 'edit') return 1;
    return (
      (order.get(getBoxColumnGroup(a.key)) ?? order.size) -
      (order.get(getBoxColumnGroup(b.key)) ?? order.size)
    );
  });
}

export function countFixedBoxColumns(columns: readonly BoxColumn[], settings: BoxColumnSettings) {
  if (settings.fixedThrough === null) return 0;
  const boundary = columns.findIndex((column) => column.key === settings.fixedThrough);
  if (boundary < 0) return 0;
  return columns.slice(0, boundary + 1).filter((column) => isBoxColumnVisible(settings, column.key))
    .length;
}

export function setBoxColumnGroupVisible(
  settings: BoxColumnSettings,
  group: string,
  enabled: boolean,
  columns: readonly BoxColumn[],
) {
  settings.groupVisibility[group] = enabled;
  for (const column of columns) {
    if (getBoxColumnGroup(column.key) === group) settings.visibility[column.key] = enabled;
  }
}

export function resetBoxColumnSettings(): BoxColumnSettings {
  return {
    actions: { select: true, edit: true, delete: true, fix: true, favorite: true },
    visibility: {},
    groupVisibility: {},
    groupOrder: boxColumnGroups.map(([key]) => key),
    fixedThrough: 'name',
  };
}
