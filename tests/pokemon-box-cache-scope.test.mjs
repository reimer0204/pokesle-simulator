import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import vm from 'node:vm';
import ts from 'typescript';

function load(path, dependencies, globals) {
  const exports = {};
  vm.runInNewContext(
    ts.transpileModule(readFileSync(new URL(path, import.meta.url), 'utf8'), {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
    }).outputText,
    {
      exports,
      require: (name) => {
        assert.ok(name in dependencies, `Unexpected import: ${name}`);
        return dependencies[name];
      },
      ...globals,
    },
  );
  return exports;
}

test('他画面の通常計算ではキャッシュを参照・更新せず、戻ったボックス画面で再利用できる', async () => {
  const storage = new Map();
  const accesses = [];
  const localStorage = {
    getItem(key) {
      accesses.push(['get', key]);
      return storage.get(key) ?? null;
    },
    setItem(key, value) {
      accesses.push(['set', key]);
      storage.set(key, value);
    },
    removeItem(key) {
      accesses.push(['remove', key]);
      storage.delete(key);
    },
  };
  const cache = load(
    '../src/models/pokemon-box/evaluate-result-cache.ts',
    {
      '../version': { default: { HISTORY: 1, EVALUATE: 1 } },
    },
    { localStorage },
  );
  const config = { workerNum: 1, simulation: { selectType: 0 }, selectEvaluate: {} };
  const { default: Box } = load(
    '../src/models/pokemon-box/pokemon-box.js',
    {
      vue: { reactive: (value) => value, watch() {} },
      '../../data/food_and_cooking': {},
      '../../data/nature': {},
      '../../data/pokemon': {},
      '../../data/sub-skill': {},
      '../config.ts': { default: config },
      '../config-sync': {},
      '../promise-locker': { PromiseLocker: class {} },
      './evaluate-result-cache': cache,
    },
    { localStorage, ref: (value) => ({ value }) },
  );
  Box._list = [{ name: 'テスト', lv: 30, nature: 'いじっぱり' }];
  const requests = [];
  const metric = { name: '進化先', rate: 0.8, ratio: 1.2, score: 0.8, value: 100 };
  const entry = {
    energy: metric,
    berry: metric,
    food: metric,
    skill: metric,
    specialty: metric,
    foodNumList: [1],
    diagnostic: { berryEnergy: 10, foodNumMap: { 食材: 1 }, skillActivationNum: 2 },
  };
  const worker = {
    call: async (_progress, parameters) => {
      const request = parameters(0, 1);
      requests.push(request);
      return request.cacheEvaluation
        ? [
            {
              pokemonList: request.pokemonList,
              evaluateResults: request.pokemonList.map(() => ({
                result: { 30: { 進化先: entry } },
                hits: {},
              })),
            },
          ]
        : [request.pokemonList];
    },
  };
  const table = { generatedAt: 1 };
  let tableLoads = 0;
  const source = {
    getGeneratedAt: async () => 1,
    load: async () => {
      tableLoads++;
      return table;
    },
  };
  const progress = { split: () => [null, null, null] };
  await Box.simulation(Box.list, worker, source, config, progress, false, false, {
    useEvaluateCache: true,
  });
  const saved = storage.get('pokemonEvaluateResultCache');
  const accessesBeforeOtherPage = [...accesses];

  // チェックリスト等と同じ既定の呼び出し。ミント個体が増えても保存済みキャッシュには触れない。
  await Box.simulation(
    [...Box.list, { ...Box.list[0], nature: 'がんばりや' }],
    worker,
    table,
    config,
    progress,
    false,
    false,
  );
  assert.deepEqual(accesses, accessesBeforeOtherPage);
  assert.equal(storage.get('pokemonEvaluateResultCache'), saved);
  assert.equal(requests.at(-1).evaluateTable, table);
  assert.equal(requests.at(-1).cacheEvaluation, undefined);
  assert.equal(requests.at(-1).evaluateResults, undefined);

  Box._list[0].candyBoostTarget = true;
  await Box.simulation(Box.list, worker, source, config, progress, false, false, {
    useEvaluateCache: true,
  });
  assert.equal(tableLoads, 1);
  assert.equal(requests.at(-1).evaluateTable, null);
  assert.equal(requests.at(-1).evaluateResults.length, 1);
  assert.equal(storage.get('pokemonEvaluateResultCache'), saved);
});
