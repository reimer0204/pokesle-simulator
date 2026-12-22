import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import vm from 'node:vm';
import ts from 'typescript';

function load(name, imports = {}) {
  const source = readFileSync(
    new URL('../src/models/simulation/' + name + '.ts', import.meta.url),
    'utf8',
  );
  const exports = {};
  vm.runInNewContext(
    ts.transpileModule(source, {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
    }).outputText,
    { exports, require: (path) => imports[path] },
  );
  return exports;
}

const { calculateTeamResearch, calculateTeamScore, calculateCandidateScore, teamShardRate } = load('team-score');
const candy = load('skills/skill-candy');
const modes = load('pokemon-simulator-mode');
const dependencies = {
  './skill-candy': candy,
  '../pokemon-simulator-mode': modes,
  '../../../data/food_and_cooking': { Food: { list: [] } },
};
const { default: Present } = load('skills/present-skill', {
  ...dependencies,
  './skill-definition': load('skills/skill-definition'),
  './food-specification': load('skills/food-specification', dependencies),
});

test('かけら0%はFB込みのエナジーとアメ、100%は獲得総数だけ、50%は中間', () => {
  const score = (shard) =>
    calculateTeamScore({ energy: 1, cooking: 1, shard, candy: 200 }, 1000, 400, 50, 30, 1.9, 0.01);
  assert.equal(score(0).candyScore, 380);
  assert.equal(score(0).score, 2480);
  assert.equal(score(1).score, 3000);
  assert.equal(score(0.5).score, 2740);
  assert.equal(score(0.2).score, 2584);
  const weights = { energy: 0, cooking: 0, shard: 1, candy: 200 };
  assert.equal(calculateCandidateScore(weights, 1000, 400, 50, 30, 1.9, 0.01), 5100);
  assert.equal(calculateTeamScore(weights, 1000, 400, 50, 30, 1.9, 0).score, 30);
});

test('同じ条件で1万エナジーから得る基礎報酬は1万点に戻り、ボーナスとスキルは別途加算', () => {
  for (const day of [0, 3, 6, null]) {
    for (const rankMax of [false, true]) {
      const rate = teamShardRate(day, 0.008, 2, rankMax);
      const r = calculateTeamResearch(10000, day, 20000, 0.008, 2, rankMax, 2, 1);
      const base = r.energyShard + r.researchExp;
      assert.ok(Math.abs(base / rate - 10000) < 1e-8);
      const today = day == null ? 320 : (day * 20000 + 10000) * 0.008;
      assert.equal(r.shardBonus, today * 2 * 2 * 0.06);
      assert.equal(r.researchExpBonus, rankMax ? today / 2 * 0.09 : 0);
      const total = base + r.shardBonus + r.researchExpBonus + 70;
      const weights = { energy: 1, cooking: 1, shard: 0.5, candy: 0 };
      const result = calculateTeamScore(weights, 10000, 0, 0, total, 0, rate);
      assert.ok(Math.abs(result.score - (10000 + total / rate) / 2) < 1e-8);
    }
  }
});

test('残り食材には料理の配点とFBを1回だけ適用する', () => {
  const score = (energy, cooking) =>
    calculateTeamScore({ energy, cooking, shard: 0, candy: 0 }, 1000, 400, 50, 0, 0, 0.01, 100).score;
  assert.equal(score(1, 0), 1500);
  assert.equal(score(0, 1), 750);
  assert.equal(score(1, 1), 2250);
  assert.equal(score(0.5, 2), 2250);
});

test('月曜から日曜まで経過日数を使い、基本報酬とボーナスを分ける', () => {
  for (let day = 0; day <= 6; day++) {
    const result = calculateTeamResearch(10000, day, 20000, 0.01, 2, true, 1, 1);
    assert.equal(result.energyShard, 200 * (7 - day));
    assert.equal(result.researchExp, 50 * (7 - day));
    assert.equal(result.bonusShard, (1 + day * 2) * 16.5);
  }
  assert.equal(calculateTeamResearch(10000, 6, 20000, 0.01, 2, true, 0, 0).bonusShard, 0);
});

test('1週間では日給を無視し、ランク上限前はEXPボーナスを加えない', () => {
  const result = calculateTeamResearch(10000, null, 20000, 0.01, 2, false, 1, 1);
  assert.equal(result.energyShard, 800);
  assert.equal(result.researchExp, 0);
  assert.equal(result.bonusShard, 48);
});

test('ミュウの追加効果は発動1回あたり1.9個、プレゼントは50%で4個', () => {
  assert.equal(candy.getMewCandy(151, 5), 9.5);
  assert.equal(candy.getMewCandy(225, 5), 0);
  const executor = { skillCandy: 0, skillPerDay: 3 };
  const skill = new Present();
  const context = { executor, effect: 4, weight: 1, mode: modes.PokemonSimulatorMode.TEAM };
  assert.equal(skill.evaluate(context).energyPerSkill, 0);
  assert.equal(executor.skillCandy, 6);
  skill.evaluate({ ...context, weight: 0.25 });
  assert.equal(executor.skillCandy, 7.5);
  const select = modes.PokemonSimulatorMode.SELECT;
  const config = { selectEvaluate: { energyPerCandy: 200 } };
  assert.equal(skill.evaluate({ ...context, mode: select, config }).energyPerSkill, 400);
  const spec = Present.skillDefinitions[0].specification(0);
  assert.equal(
    spec.calculate(
      { candyEnergy: 200, foodEnergy: 0, foodCount: 1, foodGet: 4, weight: 1 },
      select,
    ),
    400,
  );
});
