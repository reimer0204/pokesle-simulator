import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import vm from 'node:vm';
import ts from 'typescript';

// 実際のWorkerとチェックリストを接続し、シミュレーターだけを境界値の出力に置き換える。
function loadModule(path, dependencies, globals = {}) {
  const source = ts.transpileModule(readFileSync(new URL(path, import.meta.url), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const exports = {};
  vm.runInNewContext(source, {
    exports,
    require(name) {
      assert.ok(name in dependencies, `Unexpected import: ${name}`);
      return dependencies[name];
    },
    ...globals,
  });
  return exports;
}

function createCache(storage = new Map(), compressed = false) {
  const api = loadModule(
    '../../src/models/pokemon-box/evaluate-result-cache.ts',
    {
      '../version': { default: { HISTORY: 1, EVALUATE: 1 } },
    },
    {
      Uint8Array,
      ...(compressed ? { CompressionStream, DecompressionStream, Blob, Response, btoa, atob } : {}),
      localStorage: {
        getItem: (key) => storage.get(key) ?? null,
        setItem: (key, value) => storage.set(key, value),
        removeItem: (key) => storage.delete(key),
      },
    },
  );
  return { ...api, storage };
}
let evaluationCalls = 0;

const food = { name: 'とくせんリンゴ' };
const skill = { name: 'エナジーチャージS', effect: [1] };
const base = {
  name: 'テスト個体',
  afterList: ['テスト個体'],
  foodNameList: [food.name],
  foodList: [food],
  skill,
  specialty: '食材',
  evolveLv: 1,
  evolveCandyMap: {},
  isLast: true,
  fieldList: [1],
};
const Pokemon = { list: [base], map: { [base.name]: base } };
const masters = { Food: { list: [food], map: { [food.name]: food } }, Cooking: { list: [] } };
const specialPokemonEvaluate = loadModule(
  '../../src/models/simulation/special-pokemon-evaluate.ts',
  { '../../data/nature': { default: {} } },
);
const { CheckList, withMintChecked } = loadModule('../../src/models/check-list.ts', {
  './pokemon-box/evaluation-average': loadModule('../../src/models/pokemon-box/evaluation-average.ts', {}),
  '@/data/food_and_cooking': masters,
  '@/data/pokemon': { default: Pokemon },
  '@/data/skill': { default: { list: [skill] } },
  './pokemon-target': { matchesPokemonTarget: () => true },
});

test('平均と相乗平均で判定・最良個体・詳細の厳選度が一致し、無効レベルとミント比較値を除く', () => {
  const pokemonCondition = {
    selectLv: 'average', disablePokemonMap: {},
    list: [{ aaa: true, energyBorder: 62.5 }],
  };
  const config = {
    selectEvaluate: { levelList: { 30: true, 50: false, 60: true } },
    summary: { checklist: { pokemonCondition } },
  };
  const check = new CheckList(config, {});
  const level = score => ({
    [base.name]: { energy: { score, pureMint: { score: 1 } }, specialty: { score: score / 2 } },
  });
  const row = (a, b) => ({
    foodCombination: 'AAA',
    evaluateResult: { 30: level(a), 50: level(0), 60: level(b), max: level(Math.max(a, b)) },
  });
  const rows = [row(1, 0.25), row(0.6, 0.6), row(0, 0.5)];
  const hits = [];
  const first = check.pokemonCheckList(config, rows, hits).dataList[0];
  assert.equal(first.checked, true);
  assert.equal(first.energyScore, 0.625);
  assert.equal(first.specialtyScore, 0.3125);
  assert.equal(first.pokemon, rows[0]);
  assert.equal(hits.length, 1);
  pokemonCondition.selectLv = 'geometricMean';
  const second = check.pokemonCheckList(config, rows).dataList[0];
  assert.equal(!!second.checked, false);
  assert.equal(second.pokemon, rows[1]);
  assert.equal(second.energyScore, 0.6);
  assert.equal(second.table.dataList[1].energyScore, 0.5);
  assert.equal(second.table.dataList[2].energyScore, 0);
  pokemonCondition.list = [{ aaa: true, specialtyBorder: 30 }];
  assert.equal(check.pokemonCheckList(config, rows).dataList[0].checked, true);
});

class Simulator {
  fromEvaluate() {
    return { base };
  }
  selectEvaluate(pokemon, subSkills, nature) {
    evaluationCalls++;
    const value = nature.name === 'がんばりや' ? 60 : 40;
    Object.assign(pokemon, {
      [food.name]: value,
      bEpD: value,
      berryNumPerDay: value,
      foodNumPerDay: value,
      skillPerDay: value,
      energyPerDay: value,
      foodList: [food],
    });
    return pokemon;
  }
  selectEvaluateToScore(pokemon) {
    return pokemon.energyPerDay;
  }
  fromBox(box) {
    return { base, box, lv: 30, energyPerDay: 1, shard: 0 };
  }
  calcStatus() {}
  calcTeamHeal() {}
  calcHelp() {}
  dump() {}
}

async function simulate(pureMint, nature = 'いじっぱり', withContext = false, overrides = {}) {
  let listener;
  let result;
  loadModule(
    '../../src/models/pokemon-box/pokemon-box-worker.ts',
    {
      '../../data/food_and_cooking': masters,
      '../../data/pokemon': { default: Pokemon },
      '../../data/skill': { default: { map: { [skill.name]: skill } } },
      '../../data/sub-skill': { default: { useSilverSeed: () => [], map: {} } },
      '../../data/nature': {
        default: {
          map: { いじっぱり: { name: 'いじっぱり' }, がんばりや: { name: 'がんばりや' } },
        },
      },
      '../field-setting': {
        getFieldSetting: () => ({ bonus: 0 }),
        getResearchShardRate: () => 1,
        getResearchShardToEnergy: () => 1,
      },
      '../help-rate': {},
      '../pokemon-filter': {},
      '../simulation/pokemon-simulator': { default: Simulator },
      '../simulation/special-pokemon-evaluate': specialPokemonEvaluate,
      '../check-list': { CheckList },
    },
    {
      structuredClone,
      addEventListener: (_, callback) => {
        listener = callback;
      },
      postMessage: (message) => {
        if (message.status === 'success') result = message.body;
      },
    },
  );
  const config = {
    cleaning: true,
    ...overrides,
    pureMint,
    pureMintNature: 'がんばりや',
    selectEvaluate: { levelList: { 30: true } },
    simulation: { eventBonus: {}, selectType: 0, selectBorder: 0, fieldBonus: 0, shardWeight: 0 },
    summary: {
      checklist: {
        food: {
          borderLv: 30,
          borderRate: 1,
          borderValue: 100,
          targetValue: 100,
          borderType: 0,
          enableMap: { [food.name]: true },
        },
        skill: {
          borderLv: 30,
          borderRate: 1,
          borderValue: 100,
          targetValue: 100,
          enableMap: { [skill.name]: true },
        },
        pokemonCondition: {
          selectLv: 30,
          disablePokemonMap: {},
          list: [{ aaa: true, energyBorder: 50, alsoFoodAndSkill: true }],
        },
      },
    },
  };
  const percentile = [0, 50, 100];
  const evaluateTable = {
    generatedAt: 1,
    [base.name]: {
      30: {
        '00': {
          energy: percentile,
          berry: percentile,
          food: percentile,
          skill: percentile,
          food1: percentile,
        },
      },
    },
    scoreForHealerEvaluate: { 30: { '': { energy: 1 } } },
    scoreForSupportEvaluate: { 30: { '': { energy: 1 } } },
  };
  await listener({ data: { type: 'config', config } });
  await listener({
    data: {
      type: 'basic',
      evaluateTable,
      pokemonList: [
        {
          name: base.name,
          lv: 30,
          foodList: [food.name, food.name, food.name],
          subSkillList: [],
          nature,
          index: 0,
        },
        {
          name: base.name,
          lv: 30,
          foodList: [food.name, food.name, food.name],
          subSkillList: [],
          nature: 'がんばりや',
          index: 1,
        },
      ],
    },
  });
  const cache = createCache();
  const initialResult = result;
  const parameters = () => ({
    type: 'basic',
    evaluateTable,
    pokemonList: initialResult.map((p) => p.box),
  });
  const stats = { tableLoads: 0, requests: [] };
  const tableSource = {
    getGeneratedAt: async () => evaluateTable.generatedAt,
    load: async () => {
      stats.tableLoads++;
      return evaluateTable;
    },
  };
  const runCached = async () => {
    await listener({ data: { type: 'config', config } });
    const chunks = await cache.callWithEvaluateCache(
      {
        call: async (_progress, getParameters) => {
          const request = getParameters(0, 1);
          stats.requests.push(request);
          await listener({ data: request });
          return [result];
        },
      },
      null,
      parameters,
      config,
      tableSource,
      parameters().pokemonList,
    );
    return JSON.parse(JSON.stringify(chunks.flat()));
  };
  return withContext
    ? { result: initialResult, config, evaluateTable, runCached, cache, stats }
    : result;
}

test('ミント後だけ基準を満たす食材・スキル・厳選度は通常のチェックリストに混ざらない', async () => {
  const [before, after] = await simulate(true);
  assert.equal(before.hitCheckList.length, 0);
  assert.deepEqual(Array.from(after.hitCheckList, (item) => item.type).sort(), [
    'food',
    'pokemon',
    'skill',
  ]);
  assert.equal(before.evaluateResult[30][base.name].foodNumList[0], 40);
  assert.equal(after.evaluateResult[30][base.name].foodNumList[0], 60);
  assert.equal(before.evaluateResult[30][base.name].food.pureMint.value, 60);
});

test('ミント比較を有効にしても通常のチェックリスト判定結果は変わらない', async () => {
  for (const nature of ['いじっぱり', 'がんばりや']) {
    const [normal] = await simulate(false, nature);
    const [compared] = await simulate(true, nature);
    assert.equal(JSON.stringify(compared.hitCheckList), JSON.stringify(normal.hitCheckList));
    assert.equal(
      JSON.stringify(compared.evaluateResult[30][base.name].foodNumList),
      JSON.stringify(normal.evaluateResult[30][base.name].foodNumList),
    );
  }
});

test('3一覧はミント前の該当を優先し、ミント後のみ該当する場合に済（🌿）を表示する', async () => {
  const {
    result: [before, after],
    config,
    evaluateTable,
  } = await simulate(false, 'いじっぱり', true);
  before.foodCombination = after.foodCombination = 'AAA';
  const checkList = new CheckList(config, evaluateTable);
  function lists(pokemonList) {
    const foodList = checkList.foodCheckList(config, pokemonList);
    const skillList = checkList.skillCheckList(config, pokemonList);
    return [
      checkList.pokemonCheckList(config, pokemonList, null, foodList, skillList),
      foodList,
      skillList,
    ];
  }
  const beforeLists = lists([before]);
  const afterLists = lists([after]);
  const keys = [(row) => row.name, (row) => row.food.name, (row) => row.skill.name];
  for (let i = 0; i < 3; i++) {
    const display = (normal, mint) => {
      const merged = withMintChecked(normal, mint, keys[i]);
      return merged.columnList
        .find((column) => column.key === 'checked')
        .convert(merged.dataList[0]);
    };
    assert.equal(display(beforeLists[i], afterLists[i]), '済（🌿）');
    assert.equal(display(afterLists[i], afterLists[i]), '済');
    assert.equal(display(afterLists[i], beforeLists[i]), '済');
    assert.equal(display(beforeLists[i], beforeLists[i]), '');
    assert.equal(!!beforeLists[i].dataList[0].checked, false);
    assert.equal(beforeLists[i].dataList[0].mintChecked, undefined);
  }
});

test('食材またはスキル基準によるポケモンの厳選済もミント前後で分けて判定する', async () => {
  const {
    result: [before, after],
    config,
    evaluateTable,
  } = await simulate(false, 'いじっぱり', true);
  before.foodCombination = after.foodCombination = 'AAA';
  config.summary.checklist.pokemonCondition.list[0].energyBorder = 100;
  const checkList = new CheckList(config, evaluateTable);
  const create = (pokemon) =>
    checkList.pokemonCheckList(
      config,
      [pokemon],
      null,
      checkList.foodCheckList(config, [pokemon]),
      checkList.skillCheckList(config, [pokemon]),
    );
  const normal = create(before);
  const mint = create(after);
  const merged = withMintChecked(normal, mint, (row) => row.name);
  assert.equal(!!merged.dataList[0].checked, false);
  assert.equal(merged.dataList[0].mintChecked, true);
  assert.equal(
    merged.columnList.find((column) => column.key === 'checked').convert(merged.dataList[0]),
    '済（🌿）',
  );
});

test('ミントONでは最良値とボックスに両方を含め、OFFでは通常個体だけを表示する', async () => {
  const {
    result: [before, after],
    config,
    evaluateTable,
  } = await simulate(false, 'いじっぱり', true);
  before.foodCombination = after.foodCombination = 'AAA';
  after.box.useMint = true;
  const checkList = new CheckList(config, evaluateTable);
  const lists = (pokemonList) => {
    const foods = checkList.foodCheckList(config, pokemonList);
    const skills = checkList.skillCheckList(config, pokemonList);
    return [checkList.pokemonCheckList(config, pokemonList, null, foods, skills), foods, skills];
  };
  const normal = lists([before]);
  const mint = lists([after]);
  const combined = lists([before, after]);
  const keys = [(row) => row.name, (row) => row.food.name, (row) => row.skill.name];
  for (let i = 0; i < 3; i++) {
    const displayed = withMintChecked(normal[i], mint[i], keys[i], combined[i]);
    assert.equal(displayed.dataList[0].pokemon, after);
    assert.equal(displayed.dataList[0].pokemon.box.useMint, true);
    assert.equal(displayed.dataList[0].table.dataList.length, 2);
    assert.equal(displayed.dataList[0].table.dataList[0].pokemon, after);
    assert.equal(displayed.dataList[0].table.dataList[1].pokemon, before);
    assert.equal(
      displayed.columnList
        .find((column) => column.key === 'checked')
        .convert(displayed.dataList[0]),
      '済（🌿）',
    );
    assert.equal(normal[i].dataList[0].pokemon, before);
    assert.equal(normal[i].dataList[0].table.dataList.length, 1);
    assert.equal(
      normal[i].columnList
        .find((column) => column.key === 'checked')
        .convert(normal[i].dataList[0]),
      '',
    );
  }
});

test('ミント後もフィールド別から除外する設定は3種の候補リストだけを切り替える', async () => {
  const {
    result: [before, after],
    config,
    evaluateTable,
  } = await simulate(false, 'いじっぱり', true);
  before.foodCombination = after.foodCombination = 'AAA';
  after.box.useMint = true;
  const checkList = new CheckList(config, evaluateTable);
  const lists = (pokemonList) => {
    const foods = checkList.foodCheckList(config, pokemonList);
    const skills = checkList.skillCheckList(config, pokemonList);
    return [checkList.pokemonCheckList(config, pokemonList, null, foods, skills), foods, skills];
  };
  const normal = lists([before]);
  const mint = lists([after]);
  const combined = lists([before, after]);
  const keys = [(row) => row.name, (row) => row.food.name, (row) => row.skill.name];
  for (let i = 0; i < 3; i++) {
    const retained = withMintChecked(normal[i], mint[i], keys[i], combined[i], false);
    const excluded = withMintChecked(normal[i], mint[i], keys[i], combined[i], true);
    assert.ok(retained.targetPokemonList.includes(base.name));
    assert.equal(excluded.targetPokemonList.length, 0);
    assert.equal(retained.dataList[0].mintChecked, true);
    assert.equal(excluded.dataList[0].mintChecked, true);
    assert.equal(retained.dataList[0].pokemon, excluded.dataList[0].pokemon);
    assert.ok(normal[i].targetPokemonList.includes(base.name));
  }
  const checkedNormal = lists([after]);
  for (let i = 0; i < 3; i++) {
    for (const exclude of [false, true]) {
      const displayed = withMintChecked(
        checkedNormal[i],
        mint[i],
        keys[i],
        checkedNormal[i],
        exclude,
      );
      assert.equal(displayed.targetPokemonList.length, 0);
    }
  }
});

test('厳選度をlocalStorageから復元し、ステータス・評価設定・基準変更時だけ再計算する', async () => {
  const fixture = await simulate(true, 'いじっぱり', true);
  evaluationCalls = 0;
  const first = await fixture.runCached();
  assert.equal(evaluationCalls, 4);
  const second = await fixture.runCached();
  assert.deepEqual(second, first);
  assert.equal(evaluationCalls, 4);
  fixture.config.simulation.fieldBonus = 10;
  await fixture.runCached();
  assert.equal(evaluationCalls, 4);
  for (const change of [
    () => (fixture.config.simulation.selectType = 1),
    () => (fixture.config.simulation.selectBorder = 1),
    () => (fixture.config.sleepTime = 9),
    () => (fixture.config.checkFreq = 10),
    () => (fixture.config.selectEvaluate.silverSeed = true),
    () => (fixture.evaluateTable.generatedAt = 2),
  ]) {
    change();
    const before = evaluationCalls;
    await fixture.runCached();
    assert.equal(evaluationCalls, before + 4);
  }
  fixture.result[0].box.nature = 'がんばりや';
  const before = evaluationCalls;
  await fixture.runCached();
  assert.equal(evaluationCalls, before + 4); // 1匹変わった場合もボックス全員を再計算する。
  fixture.result[0].box.lv = 31;
  await fixture.runCached();
  assert.equal(evaluationCalls, before + 8);
});

test('破損・保存禁止のキャッシュは計算へフォールバックする', async () => {
  const fixture = await simulate(false, 'いじっぱり', true);
  fixture.cache.storage.set('pokemonEvaluateResultCache', '{broken');
  evaluationCalls = 0;
  await fixture.runCached();
  assert.equal(evaluationCalls, 2);
  const saved = JSON.parse(fixture.cache.storage.get('pokemonEvaluateResultCache'));
  saved[2][1][0] = ['破損', {}];
  fixture.cache.storage.set('pokemonEvaluateResultCache', JSON.stringify(saved));
  await fixture.runCached();
  assert.equal(evaluationCalls, 4);
  fixture.cache.storage.get = () => {
    throw new Error('保存禁止');
  };
  fixture.cache.storage.set = () => {
    throw new Error('保存禁止');
  };
  await fixture.runCached();
  assert.equal(evaluationCalls, 6);
});

test('再読込後も通常・ミントの数値を丸めず復元し、テーブル全体を走査しない', async () => {
  for (const compressed of [false, true]) {
    const fixture = await simulate(true, 'いじっぱり', true);
    Object.assign(fixture.cache, createCache(new Map(), compressed));
    const first = await fixture.runCached();
    const source = fixture.cache.storage.get('pokemonEvaluateResultCache');
    Object.assign(fixture.cache, createCache(fixture.cache.storage, compressed));
    Object.defineProperty(fixture.evaluateTable, 'toJSON', {
      value: () => {
        throw new Error('基準テーブル全体を文字列化してはいけない');
      },
    });
    const before = evaluationCalls;
    const second = await fixture.runCached();
    assert.deepEqual(second, first);
    assert.equal(evaluationCalls, before);
    assert.equal(JSON.parse(source)[1], compressed ? 'gzip' : 'json');
  }
});

test('キャッシュが全件有効なら基準表の読込・転送を省き、ボックス変更時は全件再計算する', async () => {
  const fixture = await simulate(true, 'いじっぱり', true);
  await fixture.runCached();
  assert.equal(fixture.stats.tableLoads, 1);
  assert.equal(fixture.stats.requests.at(-1).evaluateTable, fixture.evaluateTable);
  const before = evaluationCalls;
  await fixture.runCached();
  assert.equal(fixture.stats.tableLoads, 1);
  assert.equal(fixture.stats.requests.at(-1).evaluateTable, null);
  assert.equal(fixture.stats.requests.at(-1).evaluateResults.length, 2);
  assert.equal(evaluationCalls, before);
  fixture.result[0].box.memo = '変更';
  await fixture.runCached();
  assert.equal(fixture.stats.tableLoads, 2);
  assert.equal(fixture.stats.requests.at(-1).evaluateResults, null);
  assert.equal(evaluationCalls, before + 4);
  fixture.config.summary.checklist.food.borderValue = 200;
  await fixture.runCached();
  assert.equal(fixture.stats.tableLoads, 3);
  assert.equal(evaluationCalls, before + 8);
});

test('基準表なしでもチェックリスト該当・非該当とミント前後の結果を維持する', async () => {
  const fixture = await simulate(true, 'いじっぱり', true);
  const first = await fixture.runCached();
  const second = await fixture.runCached();
  assert.deepEqual(second, first);
  assert.equal(second[0].hitCheckList.length, 0);
  assert.deepEqual(second[1].hitCheckList.map((hit) => hit.type).sort(), [
    'food',
    'pokemon',
    'skill',
  ]);
  assert.equal(fixture.stats.requests.at(-1).evaluateTable, null);
});

test('全体キャッシュの圧縮とWorker分割の変更を確認する', async () => {
  const fixture = await simulate(true, 'いじっぱり', true);
  const api = createCache(new Map(), true);
  const sample = fixture.result[0].evaluateResult[30][base.name];
  const boxes = Array.from({ length: 300 }, (_, index) => ({
    ...fixture.result[0].box,
    memo: String(index),
  }));
  const evaluations = boxes.map((box, index) => ({
    result: Object.fromEntries(
      [30, 50, 60, 70, 80].map((lv) => {
        const entry = structuredClone(sample);
        for (const [metricIndex, key] of ['energy', 'berry', 'food', 'skill'].entries()) {
          const rate = (Math.sin(index * 5 + lv + metricIndex) + 1) / 2;
          Object.assign(entry[key], {
            rate,
            ratio: rate * 1.23,
            score: rate,
            value: rate * 12345.6789,
          });
          Object.assign(entry[key].pureMint, {
            rate: rate + 0.01,
            ratio: rate * 1.4,
            score: rate + 0.01,
            value: rate * 15000.1234,
          });
        }
        return [lv, { [base.name]: entry }];
      }),
    ),
    hits: {},
  }));
  const parameters = (i, length) => ({
    pokemonList: boxes.slice(
      Math.floor((boxes.length * i) / length),
      Math.floor((boxes.length * (i + 1)) / length),
    ),
  });
  await api.callWithEvaluateCache(
    { call: async () => [{ pokemonList: [], evaluateResults: evaluations }] },
    null,
    parameters,
    fixture.config,
    fixture.evaluateTable,
    boxes,
  );
  const source = api.storage.get('pokemonEvaluateResultCache');
  const originalLength = JSON.stringify({ evaluations }).length;
  assert.ok(source.length < originalLength / 3);
  Object.assign(api, createCache(api.storage, true));
  const transferred = [];
  await api.callWithEvaluateCache(
    {
      call: async (_progress, getParameters) => {
        for (let i = 0; i < 3; i++) transferred.push(getParameters(i, 3));
        return transferred.map(() => ({ pokemonList: [] }));
      },
    },
    null,
    parameters,
    fixture.config,
    {
      getGeneratedAt: async () => fixture.evaluateTable.generatedAt,
      load: () => {
        throw new Error('全件ヒットなら読まない');
      },
    },
    boxes,
  );
  assert.deepEqual(
    transferred.map((request) => request.evaluateResults.length),
    [100, 100, 100],
  );
  assert.ok(transferred.every((request) => request.evaluateTable === null));
  console.log(`容量比較（300匹×5レベル・仮データ）: ${originalLength} → ${source.length}文字`);
});

test('保存上限を超えても一部分だけを保存せず、全員分をメモリで再利用する', async () => {
  const fixture = await simulate(true, 'いじっぱり', true);
  const api = createCache();
  const boxes = fixture.result.map((pokemon) => ({ ...pokemon.box }));
  boxes[0].memo = 'x'.repeat(600000);
  const evaluations = fixture.result.map((pokemon) => ({
    result: pokemon.evaluateResult,
    hits: {},
  }));
  let loads = 0;
  const source = {
    getGeneratedAt: async () => 1,
    load: async () => {
      loads++;
      return fixture.evaluateTable;
    },
  };
  const parameters = () => ({ pokemonList: boxes });
  await api.callWithEvaluateCache(
    { call: async () => [{ pokemonList: [], evaluateResults: evaluations }] },
    null,
    parameters,
    fixture.config,
    source,
    boxes,
  );
  assert.equal(api.storage.has('pokemonEvaluateResultCache'), false);
  let restored;
  await api.callWithEvaluateCache(
    {
      call: async (_progress, getParameters) => {
        restored = getParameters(0, 1);
        return [{ pokemonList: [] }];
      },
    },
    null,
    parameters,
    fixture.config,
    source,
    boxes,
  );
  assert.equal(loads, 1);
  assert.equal(restored.evaluateTable, null);
  assert.equal(restored.evaluateResults.length, boxes.length);
});

test('厳選対象外でもグラフ用の最良値を保持し、ミント後の値を反映できる', async () => {
  const {
    result: [before, after],
    config,
    evaluateTable,
  } = await simulate(false, 'いじっぱり', true);
  config.summary.checklist.food.enableMap[food.name] = false;
  config.summary.checklist.skill.enableMap[skill.name] = false;
  config.summary.checklist.skill.skillSpecialtyOnly = true;
  const checkList = new CheckList(config, evaluateTable);
  for (const [method, name, key] of [
    ['foodCheckList', food.name, (row) => row.food.name],
    ['skillCheckList', skill.name, (row) => row.skill.name],
  ]) {
    const normal = checkList[method](config, [before]);
    const mint = checkList[method](config, [after]);
    const combined = checkList[method](config, [before, after]);
    assert.equal(normal.dataList.length, 0);
    assert.equal(combined.dataList.length, 0);
    assert.equal(normal.bestScoreMap[name], 40);
    assert.equal(withMintChecked(normal, mint, key, combined).bestScoreMap[name], 60);
    assert.equal(checkList[method](config, []).bestScoreMap[name], undefined);
  }
});

test('進化仮定の抑止と独立してチェックリスト判定を有効化できる', async () => {
  const enabled = await simulate(false, 'がんばりや', false, {
    cleaning: false,
    checkListEnabled: true,
  });
  assert.ok(enabled.every((pokemon) => pokemon.hitCheckList.length === 3));
  const disabled = await simulate(false, 'がんばりや', false, {
    cleaning: true,
    checkListEnabled: false,
  });
  assert.ok(disabled.every((pokemon) => pokemon.hitCheckList.length === 0));
});

test('チェックリスト判定の有効化でボックス全体のキャッシュを無効化する', async () => {
  const context = await simulate(false, 'がんばりや', true, {
    cleaning: false,
    checkListEnabled: false,
  });
  const initial = await context.runCached();
  assert.ok(initial.every((pokemon) => pokemon.hitCheckList.length === 0));
  await context.runCached();
  assert.equal(context.stats.tableLoads, 1);
  context.config.checkListEnabled = true;
  const enabled = await context.runCached();
  assert.equal(context.stats.tableLoads, 2);
  assert.ok(enabled.every((pokemon) => pokemon.hitCheckList.length === 3));
});
