import assert from 'node:assert/strict';
import { test } from 'node:test';
import { build } from 'esbuild';

const { outputFiles } = await build({
  stdin: {
    contents: `import './src/data/pokemon';
      export { default as Skill } from './src/data/skill';
      export { HelpCoverSkill } from './src/models/simulation/skills/otetsudai-skill';
      export { calcAdditionalSkillPerDay } from './src/models/simulation/skill-reactivation';
      export { PokemonSimulatorMode as Mode } from './src/models/simulation/pokemon-simulator-mode';`,
    resolveDir: process.cwd(),
  },
  bundle: true,
  write: false,
  format: 'esm',
  platform: 'node',
  loader: { '.png': 'dataurl' },
});
const { Skill, HelpCoverSkill, calcAdditionalSkillPerDay, Mode } = await import(
  `data:text/javascript;base64,${Buffer.from(outputFiles[0].text).toString('base64')}`
);
const cover = Skill.map['おてつだいカバーS'];
const cheek = Skill.map['ほっぺすりすり(げんきエールS)'];
const close = (actual, expected) =>
  assert.ok(Math.abs(actual - expected) < 1e-6, `${actual} != ${expected}`);

test('Lv1〜7の効果・表示順と追加発動の既定評価を登録する', () => {
  assert.deepEqual(cover.effect, [3, 3, 4, 4, 5, 6, 7]);
  assert.deepEqual(cover.reactivateTrials, [1, 2, 2, 3, 4, 5, 6]);
  assert.equal(Skill.list[Skill.list.indexOf(Skill.map['おてつだいサポートS']) + 1], cover);
  assert.equal(cover.genki, undefined);
  for (const skill of [cover, cheek]) {
    assert.deepEqual(
      skill.evaluateEnergy,
      skill.reactivateTrials.map((trials) =>
        Math.round(Skill.map['エナジーチャージM'].effect.at(-1) * (1 - 0.85 ** trials)),
      ),
    );
  }
});

test('厳選・概算では追加発動分を別加算し、チームではおてつだいのきのみ・食材を評価する', () => {
  const handler = new HelpCoverSkill();
  for (let skillLv = 0; skillLv < 7; skillLv++) {
    const context = {
      skill: cover,
      skillLv,
      effect: cover.effect[skillLv],
      weight: 0.25,
      config: { selectEvaluate: { skillEnergy: {} } },
      scoreForSupportEvaluate: 100,
      executor: { skillPerDay: 2 },
      pokemonList: Array.from({ length: 5 }, () => ({
        bEpH4Spt: 100,
        foodRate: 0.2,
        foodList: [{ name: 'モーモーミルク', baseNum: 2 }],
      })),
    };
    for (const mode of [Mode.SELECT, Mode.ABOUT, Mode.TEAM]) {
      context.mode = mode;
      const expected =
        mode == Mode.TEAM
          ? 80 * context.effect
          : cover.evaluateEnergy[skillLv] + (mode == Mode.SELECT ? 100 * context.effect : 0);
      close(handler.evaluate(context).energyPerSkill, expected);
      const spec = cover.specification(skillLv);
      const values = Object.fromEntries(
        spec.inputs.map((input) => [input.key, input.defaultValue]),
      );
      values.berryEnergyPerHelp = 500;
      values.foodRate = 0.2;
      values.weight = context.weight;
      close(spec.calculate(values, mode), expected * context.weight);
    }
    close(context.executor['モーモーミルク'], context.effect * 0.2);
    context.mode = Mode.SELECT;
    context.config.selectEvaluate.skillEnergy[cover.name] = Array(7).fill(0);
    close(handler.evaluate(context).energyPerSkill, 100 * context.effect);
  }
});

function pokemon(skill, level = 1, weight = 1) {
  return { fixedSkillLv: level, skillRate: 0.1, skillWeightList: [{ skill, weight }] };
}

test('本人を除く4匹への追加発動とLv上限・重みを反映する', () => {
  for (let level = 1; level <= 7; level++) {
    const source = pokemon(cover, level, 0.25);
    const team = [
      source,
      ...Array.from({ length: 4 }, () => pokemon(Skill.map['エナジーチャージM'])),
    ];
    const result = calcAdditionalSkillPerDay(team, new Map(team.map((p) => [p, 2])), {
      [cover.name]: 2,
    });
    close(result.get(source), 0);
    for (const target of team.slice(1)) {
      close(
        result.get(target),
        ((2 * 0.25 * 2) / 4) * (1 - 0.9 ** cover.reactivateTrials[level - 1]),
      );
    }
  }
  const alone = pokemon(cover);
  close(calcAdditionalSkillPerDay([alone], new Map([[alone, 2]]), {}).get(alone), 0);
});

test('カバーとほっぺすりすりが共存する場合も通常回数から連鎖を反復する', () => {
  const a = pokemon(cover, 7);
  const b = pokemon(cheek, 6);
  const team = [a, b, ...Array.from({ length: 3 }, () => pokemon(Skill.map['エナジーチャージM']))];
  const result = calcAdditionalSkillPerDay(team, new Map(team.map((p) => [p, 2])), {});
  const rateA = (1 - 0.9 ** 6) / 4;
  const rateB = (1 - 0.9 ** 7) / 4;
  const totalA = (2 + 2 * rateB) / (1 - rateA * rateB);
  const totalB = 2 + totalA * rateA;
  close(result.get(a), totalA - 2);
  close(result.get(b), totalB - 2);
  close(result.get(team[2]), totalA * rateA + totalB * rateB);
});
