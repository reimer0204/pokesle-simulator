import assert from 'node:assert/strict';
import { test } from 'node:test';
import { build } from 'esbuild';

const { outputFiles } = await build({
  entryPoints: ['src/data/exp.ts'],
  bundle: true,
  write: false,
  format: 'cjs',
  platform: 'node',
  plugins: [
    {
      name: 'pokemon-stub',
      setup(builder) {
        builder.onLoad({ filter: /[\\/]pokemon\.ts$/ }, () => ({
          contents: `export default { map: {
          test: { exp: 1, seed: '種ポケ', candyName: '共有アメ' }
        } };`,
          loader: 'js',
        }));
      },
    },
  ],
});
const module = { exports: {} };
new Function('module', 'exports', outputFiles[0].text)(module, module.exports);
const Exp = module.exports.default;
const pokemon = { name: 'test', lv: 14, training: 20, nextExp: null };
const config = { candy: { bag: { 共有アメ: 426 }, boostMultiply: 2, boostShard: 5 } };
const calculate = (bag, changes = {}) =>
  Exp.calcRequireInfo(
    { ...pokemon, ...changes },
    {},
    { candy: { ...config.candy, bag: { 共有アメ: bag } } },
  );

test('通常だけで足りる場合も最適ブースト0個と最適通常を保持する', () => {
  const result = calculate(426);
  assert.equal(result.bestBoostCandyNum, 0);
  assert.equal(result.bestBoostCandyShard, 0);
  assert.equal(result.bestNormalCandyNum, result.normalCandyNum);
  assert.equal(result.bestNormalCandyShard, result.normalCandyShard);
});

test('所持アメ・目標Lv・次Lv迄のExpの変更を最適数へ反映する', () => {
  const mixed = calculate(40);
  assert.deepEqual([mixed.bestBoostCandyNum, mixed.bestNormalCandyNum], [30, 10]);
  const nextExp = calculate(40, { nextExp: 100 });
  assert.deepEqual([nextExp.bestBoostCandyNum, nextExp.bestNormalCandyNum], [22, 18]);
  const target = calculate(50, { training: 21 });
  assert.deepEqual([target.bestBoostCandyNum, target.bestNormalCandyNum], [33, 17]);
  assert.notEqual(nextExp.bestBoostCandyShard, mixed.bestBoostCandyShard);
  assert.notEqual(nextExp.bestNormalCandyShard, mixed.bestNormalCandyShard);
});

test('全量ブーストで所持数と一致する場合も最適通常0個を保持する', () => {
  const result = calculate(31, { nextExp: 100 });
  assert.equal(result.bestBoostCandyNum, result.boostCandyNum);
  assert.equal(result.bestBoostCandyShard, result.boostCandyShard);
  assert.equal(result.bestNormalCandyNum, 0);
  assert.equal(result.bestNormalCandyShard, 0);
});

test('不足・目標未設定では以前の最適結果を残さない', () => {
  for (const result of [calculate(0), calculate(40, { training: null })]) {
    assert.equal(result.bestBoostCandyNum, null);
    assert.equal(result.bestBoostCandyShard, null);
    assert.equal(result.bestNormalCandyNum, null);
    assert.equal(result.bestNormalCandyShard, null);
  }
});
