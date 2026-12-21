// 同期データを取り込む際にも同じ除外規則を適用し、端末固有値を保護する。
export const LOCAL_CONFIG_PATHS = [
  'workerNum',
  'tmpEvaluate.workerNum',
  'pokemonBox.gs',
  'initSetting',
  'version.evaluateTable',
  'version.evaluateTableSleepTime',
  'version.evaluateTableCheckFreq',
  'teamSimulation.showFoodBagPhoneCapture',
  'pokemonList',
  'sortableTable',
  'pokemonEdit',
  'teamSimulation.result',
] as const;

const META = '__config_meta__';
const CHUNK_SIZE = 20000;
export const BOX_SHEET_COLUMNS = 21;

export function getSyncConfig(config: any) {
  const result = JSON.parse(JSON.stringify(config));
  // 整理条件は表示設定ではないため同期する。
  const cleaning = result.pokemonList?.cleaning;
  for (const path of LOCAL_CONFIG_PATHS) {
    const keys = path.split('.');
    const key = keys.pop()!;
    let parent = result;
    for (const part of keys) parent = parent?.[part];
    if (parent) delete parent[key];
  }
  if (cleaning !== undefined) result.pokemonList = { cleaning };
  return result;
}

function checksum(text: string) {
  let hash = 2166136261;
  for (let i = 0; i < text.length; i++) {
    hash = Math.imul(hash ^ text.charCodeAt(i), 16777619);
  }
  return (hash >>> 0).toString(16);
}

export function isConfigRow(row: unknown[]) {
  return typeof row[0] === 'string' && row[0].startsWith('__config_');
}

export function createConfigRows(config: any): string[][] {
  const json = JSON.stringify(getSyncConfig(config));
  const chunks: string[] = [];
  for (let start = 0; start < json.length;) {
    let end = Math.min(start + CHUNK_SIZE, json.length);
    // 絵文字などのサロゲートペアをセル境界で分断しない。
    if (end < json.length && /[\uD800-\uDBFF]/.test(json[end - 1])) end--;
    chunks.push(json.slice(start, end));
    start = end;
  }
  const rows = [
    [
      META,
      JSON.stringify({
        format: 1,
        chunks: chunks.length,
        length: json.length,
        hash: checksum(json),
      }),
    ],
    // GASによる数式・数値への解釈を避けるため、各セルに固定の接頭辞を付ける。
    ...chunks.map((chunk, index) => [`__config_${index}__`, `json:${chunk}`]),
  ];
  return rows.map((row) => [...row, ...Array(BOX_SHEET_COLUMNS - row.length).fill('')]);
}

export function readConfigRows(rows: unknown[][]): any | null {
  const configRows = rows.filter(isConfigRow);
  if (!configRows.length) return null;
  const invalid = () =>
    new Error('同期する設定データが不正または欠損しています。設定は変更しません。');
  const metaRows = configRows.filter((row) => row[0] === META);
  if (metaRows.length !== 1 || typeof metaRows[0][1] !== 'string') throw invalid();
  const meta = JSON.parse(metaRows[0][1]);
  if (
    meta?.format !== 1 ||
    !Number.isSafeInteger(meta.chunks) ||
    meta.chunks < 1 ||
    meta.chunks !== configRows.length - 1
  )
    throw invalid();
  const chunks = new Map<string, string>();
  for (const [name, value] of configRows) {
    if (name === META) continue;
    if (
      typeof name !== 'string' ||
      chunks.has(name) ||
      typeof value !== 'string' ||
      !value.startsWith('json:')
    )
      throw invalid();
    chunks.set(name, value.slice(5));
  }
  let json = '';
  for (let i = 0; i < meta.chunks; i++) {
    const chunk = chunks.get(`__config_${i}__`);
    if (chunk === undefined) throw invalid();
    json += chunk;
  }
  if (json.length !== meta.length || checksum(json) !== meta.hash) throw invalid();
  const value = JSON.parse(json);
  if (!value || Array.isArray(value) || typeof value !== 'object' || !Number.isSafeInteger(value.v))
    throw invalid();
  return value;
}

const isNullableNumber = (value: unknown) =>
  value === null || (typeof value === 'number' && Number.isFinite(value));

function normalizeNumericValue(value: unknown) {
  if (typeof value !== 'string') return value;
  const text = value.trim();
  // 旧フォームが文字列で保存した数値と空欄を、現在のInputNumberの保存形式にそろえる。
  if (text === '') return null;
  if (/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(text)) {
    const number = Number(text);
    if (Number.isFinite(number)) return number;
  }
  return value;
}

// 初期値だけでは型を判断できない項目は、画面で保存される値を明示する。
const SYNC_VALUE_RULES: Record<string, { accepts: (value: any) => boolean; expected: string }> = {
  'summary.checklist.pokemonCondition.selectLv': {
    accepts: (value) => ['max', 'average', 'geometricMean'].includes(value) || (Number.isSafeInteger(value) && value > 0),
    expected: '正の整数、"max"、"average"、"geometricMean" のいずれか',
  },
  'simulation.fixEvolve': {
    accepts: (value) => value === null || typeof value === 'boolean',
    expected: '真偽値または null',
  },
  'simulation.eventBonus.food': {
    accepts: (value) => value === null || typeof value === 'string',
    expected: '文字列または null',
  },
};

const NULLABLE_NUMBER_PATHS = new Set([
  'genkiSimulationDiffAverage',
  'genkiSimulationDiffMax',
  'pokemonBox.tsv.foodABC',
  'simulation.fixLv',
  'simulation.fixBorder',
  'simulation.fixBorderSpecialty',
  'candy.shard',
  'summary.checklist.food.borderLv',
  'summary.checklist.skill.borderLv',
]);

function invalidConfigValue(path: string, expected: string, value: unknown) {
  const actual = value === null ? 'null' : Array.isArray(value) ? '配列' : typeof value;
  return new Error(
    `同期する設定の値が正しくありません。項目: ${path || 'config'}（期待: ${expected}、受信した型: ${actual}）`,
  );
}

// 数値入力欄は空欄をnullで保存する。初期値の型と、実際の保存形式の両方で検証する。
export function validateSyncConfig(value: any, defaults: any, path = '') {
  if (/^(selectEvaluate|tmpEvaluate)\.specialPokemonFoodList\.[^.]+\.[12]$/.test(path)) {
    if (value !== null && typeof value !== 'string')
      throw invalidConfigValue(path, '食材名または null', value);
    return value;
  }
  const rule = SYNC_VALUE_RULES[path];
  if (rule) {
    if (path === 'summary.checklist.pokemonCondition.selectLv') {
      value = normalizeNumericValue(value);
    }
    if (!rule.accepts(value)) throw invalidConfigValue(path, rule.expected, value);
    return value;
  }
  if (
    typeof defaults === 'number' ||
    NULLABLE_NUMBER_PATHS.has(path) ||
    /^(selectEvaluate|tmpEvaluate)\.skillEnergy\.[^.]+\.\d+$/.test(path) ||
    /^summary\.checklist\.pokemonCondition\.list\.\d+\.(energyBorder|specialtyBorder)$/.test(path)
  ) {
    value = normalizeNumericValue(value);
    if (!isNullableNumber(value)) throw invalidConfigValue(path, '数値または null', value);
    return value;
  }
  if (value && typeof value === 'object') {
    if (
      defaults !== undefined &&
      (defaults === null ||
        Array.isArray(value) !== Array.isArray(defaults) ||
        typeof defaults !== 'object')
    ) {
      throw invalidConfigValue(path, Array.isArray(defaults) ? '配列' : typeof defaults, value);
    }
    for (const key of Object.keys(value)) {
      const childPath = path ? `${path}.${key}` : key;
      if (['__proto__', 'constructor', 'prototype'].includes(key))
        throw new Error(`不正な設定キーです。項目: ${childPath}`);
      // 初期配列より要素が増えた場合も、先頭要素を構造の見本として使う。
      const childDefault = Array.isArray(defaults)
        ? (defaults[Number(key)] ?? defaults[0])
        : defaults?.[key];
      value[key] = validateSyncConfig(value[key], childDefault, childPath);
    }
  } else if (defaults != null && (value == null || typeof value !== typeof defaults)) {
    throw invalidConfigValue(path, Array.isArray(defaults) ? '配列' : typeof defaults, value);
  }
  return value;
}
