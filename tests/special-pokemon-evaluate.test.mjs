import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import vm from 'node:vm';
import ts from 'typescript';

function load(path, dependencies = {}, globals = {}) {
  const exports = {};
  vm.runInNewContext(
    ts.transpileModule(readFileSync(new URL(path, import.meta.url), 'utf8'), {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
    }).outputText,
    {
      exports,
      require(name) {
        assert.ok(name in dependencies, `Unexpected import: ${name}`);
        return dependencies[name];
      },
      ...globals,
    },
  );
  return exports;
}
const plain = (value) => JSON.parse(JSON.stringify(value));
const helper = load('../src/models/simulation/special-pokemon-evaluate.ts', {
  '../../data/nature': load('../src/data/nature.ts'),
});
const names = ['とくせんエッグ', 'ふといながねぎ', 'おいしいシッポ'];
function createBase(name, no, kaihou = true) {
  return {
    name,
    no,
    kaihou,
    specialty: 'オール',
    afterList: [name],
    foodNameList: names,
    foodList: names.map((name) => ({ name, numList: [1, 2, 3] })),
    skill: { name: 'テスト', effect: [1] },
    evolveLv: 1,
    evolveCandyMap: {},
  };
}
const bases = [
  createBase('ミュウ(ゆびをふる)', 151),
  createBase('ミュウ(食材ゲットS)', 151),
  createBase('ダークライ', 491),
];
const normal = createBase('通常ポケモン', 1, false);
const selected = [names[2], null, names[1]];
const settings = { specialPokemonFoodList: { ミュウ: selected, ダークライ: selected } };

test('ミュウ全定義とダークライが共通設定を使い、旧設定の既定値と任意枠の空欄を保つ', () => {
  for (const base of bases) {
    assert.deepEqual(plain(helper.getSpecialPokemonFoodList(base, settings)), selected);
    assert.deepEqual(plain(helper.getSpecialPokemonFoodList(base, {})), Array(3).fill(names[0]));
    assert.deepEqual(plain(helper.getEvaluateFoodIndexList(base, selected)), [2, 'x', 1]);
  }
  assert.equal(helper.getSpecialPokemonFoodList(normal, settings), null);
});

// Worker本体を実行し、シミュレーター境界に渡る食材と返却テーブルを検証する。
const evaluationInputs = [];
class Simulator {
  static isReady = Promise.resolve();
  fromEvaluate(base, lv, foods) {
    evaluationInputs.push({ name: base.name, lv, foods: plain(foods) });
    return { base, lv, foods, foodList: foods.filter(Boolean).map((name) => ({ name })) };
  }
  selectEvaluate(pokemon, subSkills, nature) {
    const value =
      pokemon.foods.reduce(
        (sum, food, index) => sum + (food ? (names.indexOf(food) + 1) * (index + 1) : 0),
        0,
      ) + (nature?.name === 'まじめ' ? 1 : 0);
    return Object.assign(pokemon, {
      energyPerDay: value,
      berryNumPerDay: value,
      foodNumPerDay: value,
      skillPerDay: value,
      averageHelpRate: 1,
      pickupEnergyPerHelp: value,
      nature,
      bEpD: value,
      ...Object.fromEntries(names.map((name) => [name, value])),
    });
  }
  selectEvaluateToScore(pokemon) {
    return pokemon.energyPerDay;
  }
  fromBox(box) {
    return {
      base: [...bases, normal].find((base) => base.name === box.name),
      box,
      lv: box.lv,
      energyPerDay: 1,
      shard: 0,
    };
  }
  calcStatus() {}
  calcTeamHeal() {}
  calcHelp() {}
  dump() {}
}

async function generate(lv, pokemonList = bases) {
  let listener;
  let result;
  load(
    '../src/models/simulation/evaluate-simulator.ts',
    {
      '../../data/nature': { default: { list: [{ name: 'まじめ' }] } },
      '../../data/sub-skill': { default: { idMap: {} } },
      '../simulation/pokemon-simulator': { default: Simulator },
      './special-pokemon-evaluate': helper,
    },
    {
      self: {
        addEventListener: (_, callback) => {
          listener = callback;
        },
      },
      postMessage: (message) => {
        if (message.status === 'success') result = message.body.result;
      },
    },
  );
  await listener({
    data: {
      config: { selectEvaluate: { ...settings, supportBorder: 90 } },
      lv,
      pokemonList,
      foodCombinationList:
        lv < 30 ? ['0'] : lv < 60 ? ['00', '01'] : ['000', '001', '002', '010', '011', '012'],
      subSkillCombinationList: [{ s: [], 0: [1] }],
    },
  });
  return result;
}

test('生成Workerは特別なポケモンを指定食材1構成だけで各レベル計算し、通常種の全構成を維持する', async () => {
  for (const lv of [10, 30, 60, 80]) {
    const table = await generate(lv, [...bases, normal]);
    const key = lv < 30 ? '2' : lv < 60 ? '2x' : '2x1';
    for (const base of bases) {
      assert.deepEqual(Object.keys(table[base.name]), [key]);
      assert.equal(table[base.name][key].energy.length, 101);
      assert.ok(table[base.name][key].energy.every((entry) => Number.isFinite(entry.score)));
    }
    assert.equal(Object.keys(table[normal.name]).length, lv < 30 ? 1 : lv < 60 ? 2 : 6);
  }
});

test('手持ち個体の実際の食材や未解放枠に左右されず、基準と同じ指定構成で通常・ミント評価する', async () => {
  const lv = 60;
  const generated = await generate(lv);
  const table = {
    scoreForHealerEvaluate: { [lv]: { '': { energy: 1 } } },
    scoreForSupportEvaluate: { [lv]: { '': { energy: 1 } } },
  };
  for (const base of bases) {
    table[base.name] = {
      [lv]: Object.fromEntries(
        Object.entries(generated[base.name]).map(([key, values]) => [
          key,
          Object.fromEntries(
            ['energy', 'berry', 'food', 'skill'].map((field) => [
              field,
              values[field].map((entry) => entry.score),
            ]),
          ),
        ]),
      ),
    };
  }
  let listener;
  let result;
  const Pokemon = { map: Object.fromEntries([...bases, normal].map((base) => [base.name, base])) };
  load(
    '../src/models/pokemon-box/pokemon-box-worker.ts',
    {
      '../../data/food_and_cooking': { Food: { map: {} } },
      '../../data/pokemon': { default: Pokemon },
      '../../data/skill': {},
      '../../data/sub-skill': { default: { useSilverSeed: () => [], map: {} } },
      '../../data/nature': {
        default: { map: { いじっぱり: { name: 'いじっぱり' }, まじめ: { name: 'まじめ' } } },
      },
      '../field-setting': {
        getFieldSetting: () => ({ bonus: 0 }),
        getResearchShardToEnergy: () => 1,
      },
      '../pokemon-filter': {},
      '../simulation/pokemon-simulator': { default: Simulator },
      '../simulation/special-pokemon-evaluate': helper,
      '../check-list': {},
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
  await listener({
    data: {
      type: 'config',
      config: {
        selectEvaluate: { ...settings, levelList: { [lv]: true } },
        pureMint: true,
        simulation: { eventBonus: {}, selectType: 0, selectBorder: 90, shardWeight: 0 },
      },
    },
  });
  const boxList = bases.flatMap((base) =>
    [
      [names[0], names[0], names[0]],
      [names[1], null, null],
    ].map((foodList) => ({
      name: base.name,
      lv,
      foodList,
      subSkillList: [],
      nature: 'いじっぱり',
      index: 0,
    })),
  );
  evaluationInputs.length = 0;
  await listener({ data: { type: 'basic', pokemonList: boxList, evaluateTable: table } });
  assert.equal(result.length, boxList.length);
  assert.ok(
    evaluationInputs.every((input) => JSON.stringify(input.foods) === JSON.stringify(selected)),
  );
  for (let i = 0; i < result.length; i++) {
    assert.deepEqual(plain(result[i].box.foodList), boxList[i].foodList);
    const entry = result[i].evaluateResult[lv][boxList[i].name];
    assert.equal(entry.energy.value, 9);
    assert.equal(entry.energy.pureMint.value, 10);
    assert.ok(Number.isFinite(entry.energy.score));
    assert.equal(entry.specialty.value, entry.energy.value);
  }
});

test('設定同期では特別なポケモンの2・3枠目のnullだけを許容する', () => {
  const { validateSyncConfig } = load('../src/models/config-sync.ts');
  const defaults = {
    selectEvaluate: { specialPokemonFoodList: { ミュウ: Array(3).fill(names[0]) } },
  };
  const incoming = { selectEvaluate: { specialPokemonFoodList: { ミュウ: selected } } };
  assert.deepEqual(plain(validateSyncConfig(incoming, defaults)), incoming);
  assert.throws(() =>
    validateSyncConfig(
      { selectEvaluate: { specialPokemonFoodList: { ミュウ: [null, null, null] } } },
      defaults,
    ),
  );
});
