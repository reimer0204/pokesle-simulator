import Version from '../version';

const STORAGE_KEY = 'pokemonEvaluateResultCache';
const CACHE_VERSION = 3;
const MAX_STORAGE_LENGTH = 1_000_000;
let memory: { source: string | null; context: string; evaluations: any[] } | null = null;

function stringify(value: any) {
  return JSON.stringify(value, (_key, item) =>
    typeof item === 'number' && !Number.isFinite(item)
      ? { evaluateCacheNumber: String(item) }
      : item,
  );
}

function validEntry(entry: any) {
  return (
    entry &&
    ['energy', 'berry', 'food', 'skill'].every((key) => {
      const item = entry[key];
      return (
        item &&
        typeof item.name === 'string' &&
        ['rate', 'ratio', 'score', 'value'].every((field) => typeof item[field] === 'number')
      );
    }) &&
    Array.isArray(entry.foodNumList) &&
    entry.diagnostic &&
    typeof entry.diagnostic.foodNumMap === 'object'
  );
}

const METRIC_KEYS = ['energy', 'berry', 'food', 'skill'];

function packMetric(item: any): any[] {
  // nameは進化先の行、scoreは評価方法から復元できるため保存しない。
  return [item.rate, item.ratio, item.value, ...(item.pureMint ? [packMetric(item.pureMint)] : [])];
}

function unpackMetric(values: any[], name: string, config: any): any {
  if (
    !Array.isArray(values) ||
    values.length < 3 ||
    !values.slice(0, 3).every((value) => typeof value === 'number')
  )
    throw new Error('厳選度キャッシュの数値が不正です');
  const [rate, ratio, value, mint] = values;
  return {
    name,
    rate,
    ratio,
    value,
    score: config.simulation.selectType == 0 ? rate : ratio,
    ...(mint ? { pureMint: unpackMetric(mint, name, config) } : {}),
  };
}

function packEvaluations(evaluations: any[]) {
  return evaluations.map(({ result, hits }) => [
    result == null
      ? null
      : Object.entries(result)
          .filter(([lv]) => lv !== 'max')
          .map(([lv, afterMap]) => [
            lv,
            Object.entries(afterMap as any)
              .filter(([name]) => name !== 'best')
              .map(([name, entry]: [string, any]) => [
                name,
                METRIC_KEYS.map((metric) => packMetric(entry[metric])),
                METRIC_KEYS.findIndex((metric) => entry.specialty === entry[metric]),
                entry.foodNumList,
                entry.diagnostic,
              ]),
          ]),
    hits,
  ]);
}

function unpackEvaluations(rows: any[], config: any) {
  if (!Array.isArray(rows)) throw new Error('厳選度キャッシュの形式が不正です');
  return rows.map(([levels, hits]) => {
    if (!hits || typeof hits !== 'object' || Array.isArray(hits))
      throw new Error('チェックリストのキャッシュが不正です');
    for (const list of Object.values(hits) as any[]) {
      if (
        !Array.isArray(list) ||
        list.some(
          (hit) =>
            !Array.isArray(hit) ||
            !['pokemon', 'food', 'skill'].includes(hit[0]) ||
            typeof hit[1] !== 'string',
        )
      )
        throw new Error('チェックリストのキャッシュが不正です');
    }
    if (levels === null) return { result: null, hits };
    if (!Array.isArray(levels)) throw new Error('厳選度キャッシュのレベルが不正です');
    const result: any = {};
    for (const [lv, afterRows] of levels) {
      if (!Number.isInteger(Number(lv)) || !Array.isArray(afterRows))
        throw new Error('厳選度キャッシュのレベルが不正です');
      result[lv] = {};
      for (const [name, metrics, specialty, foodNumList, diagnostic] of afterRows) {
        if (typeof name !== 'string' || !Array.isArray(metrics) || metrics.length !== 4)
          throw new Error('厳選度キャッシュの進化先が不正です');
        const entry: any = Object.fromEntries(
          METRIC_KEYS.map((metric, index) => [metric, unpackMetric(metrics[index], name, config)]),
        );
        if (specialty >= 0 && specialty < METRIC_KEYS.length)
          entry.specialty = entry[METRIC_KEYS[specialty]];
        entry.foodNumList = foodNumList;
        entry.diagnostic = diagnostic;
        if (
          !validEntry(entry) ||
          (config.pureMint && METRIC_KEYS.some((key) => !entry[key].pureMint))
        )
          throw new Error('厳選度キャッシュの値が不正です');
        result[lv][name] = entry;
      }
    }
    return { result, hits };
  });
}

function parse(serialized: string) {
  return JSON.parse(serialized, (_key, item) =>
    item &&
    typeof item === 'object' &&
    Object.keys(item).length === 1 &&
    ['NaN', 'Infinity', '-Infinity'].includes(item.evaluateCacheNumber)
      ? Number(item.evaluateCacheNumber)
      : item,
  );
}

async function serialize(context: string, evaluations: any[]) {
  const payload = stringify([context, packEvaluations(evaluations)]);
  const plain = `[${CACHE_VERSION},"json",${payload}]`;
  if (typeof CompressionStream === 'undefined' || typeof DecompressionStream === 'undefined')
    return plain;
  try {
    const bytes = new Uint8Array(
      await new Response(
        new Blob([payload]).stream().pipeThrough(new CompressionStream('gzip')),
      ).arrayBuffer(),
    );
    let binary = '';
    for (let i = 0; i < bytes.length; i += 0x8000)
      binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    const compressed = JSON.stringify([CACHE_VERSION, 'gzip', btoa(binary)]);
    return compressed.length < plain.length ? compressed : plain;
  } catch {
    return plain;
  }
}

async function deserialize(source: string, context: string, config: any, length: number) {
  const saved = parse(source);
  if (!Array.isArray(saved) || saved[0] !== CACHE_VERSION) return null;
  let payload = saved[2];
  if (saved[1] === 'gzip') {
    const bytes = Uint8Array.from(atob(payload), (char) => char.charCodeAt(0));
    payload = parse(
      await new Response(
        new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip')),
      ).text(),
    );
  } else if (saved[1] !== 'json') return null;
  if (payload[0] !== context || !Array.isArray(payload[1]) || payload[1].length !== length)
    return null;
  // 1件でも破損していれば全体を不採用にし、部分的には再利用しない。
  return unpackEvaluations(payload[1], config);
}

function snapshot(list: any[]) {
  // アメブ集計の対象変更は個体の評価に影響しない。
  return list.map(({ original, candyBoostTarget, ...box }) => box);
}

export async function callWithEvaluateCache(
  worker: any,
  progress: any,
  parameters: any,
  config: any,
  tableSource: any,
  pokemonList?: any[],
  boxList = pokemonList,
) {
  // ボックス画面からの明示指定時だけ呼び出す。他画面は通常のWorker呼び出しを使う。
  if (!pokemonList || !boxList) return worker.call(progress, parameters);
  const lazy = typeof tableSource?.getGeneratedAt === 'function';
  const generatedAt = lazy ? await tableSource.getGeneratedAt() : tableSource?.generatedAt;
  const createContext = (time: any) =>
    Number.isSafeInteger(time) && time >= 0
      ? stringify({
          cacheVersion: CACHE_VERSION,
          version: [Version.HISTORY, Version.EVALUATE],
          generatedAt: time,
          box: snapshot(boxList),
          input: snapshot(pokemonList),
          pureMint: !!config.pureMint,
          pureMintNature: config.pureMint ? (config.pureMintNature ?? 'まじめ') : null,
          checkListEnabled: !!((config.checkListEnabled ?? config.cleaning) || config.simulation.fix),
          checklist: config.summary?.checklist,
          selectEvaluate: config.selectEvaluate,
          sleepTime: config.sleepTime,
          checkFreq: config.checkFreq,
          selectType: config.simulation.selectType,
          selectBorder: config.simulation.selectBorder,
          berryEnergyWeight: config.simulation.berryEnergyWeight,
          foodEnergyWeight: config.simulation.foodEnergyWeight,
          skillEnergyIgnore: config.simulation.skillEnergyIgnore,
          berryBurst: config.simulation.eventBonus?.skill?.berryBurst,
        })
      : null;
  let context = createContext(generatedAt);
  let source: string | null = null;
  let cached: any[] | null = null;
  if (context) {
    try {
      source = localStorage.getItem(STORAGE_KEY);
      cached =
        memory?.source === source && memory.context === context
          ? memory.evaluations
          : source
            ? await deserialize(source, context, config, pokemonList.length)
            : null;
    } catch {
      // 保存禁止・破損・旧形式ではボックス全員を再計算する。
    }
  }

  const table = cached ? null : lazy ? await tableSource.load() : tableSource;
  if (!cached) context = createContext(table?.generatedAt);
  const chunks = await worker.call(progress, (i: number, length: number) => {
    const request = parameters(i, length);
    const start = Math.floor((pokemonList.length * i) / length);
    return {
      ...request,
      // 有効なキャッシュがある場合は、基準テーブル自体をWorkerへ送らない。
      evaluateTable: table,
      evaluateResults: cached ? cached.slice(start, start + request.pokemonList.length) : null,
      cacheEvaluation: true,
    };
  });
  if (context) {
    const evaluations = cached ?? chunks.flatMap((chunk: any) => chunk.evaluateResults);
    if (evaluations.length === pokemonList.length) {
      memory = { source, context, evaluations };
      if (!cached) {
        try {
          const serialized = await serialize(context, evaluations);
          // ボックス単位なので、上限超過時も一部分だけを保存することはしない。
          if (serialized.length <= MAX_STORAGE_LENGTH) {
            localStorage.setItem(STORAGE_KEY, serialized);
            memory.source = serialized;
          } else {
            localStorage.removeItem(STORAGE_KEY);
            memory.source = null;
          }
        } catch {
          // 永続保存に失敗しても、開いている間は全体をメモリで再利用する。
        }
      }
    }
  }
  return chunks.map((chunk: any) => chunk.pokemonList);
}
