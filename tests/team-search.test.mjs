import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import vm from 'node:vm';
import ts from 'typescript';

function load(name) {
  const source = readFileSync(
    new URL('../src/models/simulation/' + name + '.ts', import.meta.url),
    'utf8',
  );
  const exports = {};
  vm.runInNewContext(
    ts.transpileModule(source, {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
    }).outputText,
    { exports },
  );
  return exports;
}

const { searchTeams, useFullSearch } = load('team-search');
const { alternativeMeals } = load('team-meals');

function member(index) {
  return {
    base: {
      name: String(index),
      type: 'ノーマル',
      specialty: 'きのみ',
      legend: false,
      skill: { name: '' },
    },
    box: { index },
    score: 100 - index,
    subSkillNameList: [],
    bEpD: 100 - index,
    skillEnergyPerDay: 0,
    fEpD: 0,
    shard: 0,
    supportShardPerDay: 0,
    skillCandy: 0,
    otherHeal: 0,
    supportEnergyPerDay: 0,
    cookingChanceEffect: 0,
    cookingPowerUpEffect: 0,
  };
}

function input(count) {
  return {
    candidates: Array.from({ length: count }, (_, i) => member(i)),
    fixed: [],
    settings: {
      searchPrecision: 'standard',
      resultNum: 10,
      scoreWeights: { energy: 1, cooking: 1, shard: 0.2, candy: 200 },
      require: { typeNum: {}, specialtyNum: {}, suiminExp: 0 },
    },
    stock: {},
    recipes: [],
    potSize: 50,
    campTicket: false,
  };
}

async function search(data, score) {
  const seen = new Set();
  const slots = 5 - new Set(data.fixed.map((p) => p.box.index)).size;
  let progress = 0;
  const result = await searchTeams(
    data,
    async (batch) => {
      const values = [];
      for (let i = 0; i < batch.length; i += slots) {
        const team = Array.from(batch.slice(i, i + slots));
        const key = team.join(',');
        assert.ok(!seen.has(key), '同じ組を再評価しない');
        seen.add(key);
        values.push(score(team));
      }
      return values;
    },
    (fraction) => {
      assert.ok(fraction >= progress && fraction <= 1);
      progress = fraction;
    },
  );
  assert.equal(progress, 1);
  return { teams: Array.from(result, (ids) => Array.from(ids)), count: seen.size };
}

test('固定個体の別パターンは1枠として扱い、少ない組み合わせは全件調べる', async () => {
  const data = input(8);
  data.fixed = [member(10), member(10), member(11), member(12)];
  assert.ok(useFullSearch(200, 2, data.settings));
  const { teams, count } = await search(data, ([a, b]) => a + b);
  assert.equal(count, 28);
  assert.equal(teams.length, 10);
  assert.deepEqual(teams[0], [6, 7]);
});

test('同一個体の重複、必須タイプ・得意・睡眠EXP、伝説の例外を判定する', async () => {
  const data = input(7);
  data.fixed = [member(10), member(11)];
  data.settings.require = { typeNum: { 草: 1 }, specialtyNum: { 食材: 1 }, suiminExp: 1 };
  data.fixed[0].base.type = '草';
  data.candidates[0].base.specialty = '食材';
  data.candidates[1].box.index = 0;
  data.candidates[2].subSkillNameList.push('睡眠EXPボーナス');
  data.candidates[2].base.legend = true;
  data.candidates[2].base.name = 'ラティアス';
  data.candidates[3].base.legend = true;
  data.candidates[3].base.name = 'ラティオス';
  data.candidates[4].base.legend = true;
  const { teams } = await search(data, (ids) => -ids[2]);
  assert.deepEqual(teams, [
    [0, 2, 3],
    [0, 2, 5],
    [0, 2, 6],
  ]);
});

test('候補外になりやすい個体も探索し、結果は再現可能、上位に類似編成も残る', async () => {
  const data = input(60);
  assert.equal(useFullSearch(60, 5, data.settings), false);
  const score = (ids) => (ids.includes(59) ? 1000 : 0) - ids.reduce((a, b) => a + b, 0);
  const first = await search(data, score);
  assert.ok(first.count < 5461512);
  assert.deepEqual(first.teams[0], [0, 1, 2, 3, 59]);
  assert.deepEqual(first.teams[1], [0, 1, 2, 4, 59]);
  assert.deepEqual(first, await search(data, score));
});

test('標準では単独で入れると不利な食材担当2匹も同時に入れ替える', async () => {
  const data = input(70);
  data.candidates[68].りんご = 50;
  data.candidates[69].ミルク = 50;
  data.recipes = [
    {
      foodNum: 20,
      foodList: [
        { name: 'りんご', num: 10 },
        { name: 'ミルク', num: 10 },
      ],
    },
  ];
  const best = [0, 1, 2, 68, 69];
  const { teams } = await search(data, (ids) =>
    ids.join() === best.join() ? 5000 : 1000 - ids.reduce((a, b) => a + b, 0),
  );
  assert.deepEqual(teams[0], best);
});

test('詳細計算で全件が条件外でも無効なチームを返さない', async () => {
  const data = input(45);
  data.settings.searchPrecision = 'fast';
  assert.deepEqual((await search(data, () => -Infinity)).teams, []);
});

test('献立の再検討では鍋と食材を守り、1食目を下げて期間全体を改善できる', () => {
  const recipe = (num, energy) => ({
    foodNum: num,
    foodList: [{ name: '豆', num }],
    fixEnergy: energy,
  });
  const recipes = [recipe(4, 999), recipe(3, 100), recipe(1, 80), recipe(0, 0)];
  const meals = [3, 1, 1].map((potSize) => ({ potSize }));
  const plan = alternativeMeals(meals, recipes, { 豆: 3 }, () => 1);
  assert.equal(plan.energy, 240);
  assert.equal(plan.stock.豆, 0);
  assert.ok(plan.meals.every((m) => m.cooking.foodNum === 1));
});
