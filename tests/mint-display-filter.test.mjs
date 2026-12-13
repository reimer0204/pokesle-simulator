import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import vm from 'node:vm';
import ts from 'typescript';

const exports = {};
vm.runInNewContext(
  ts.transpileModule(
    readFileSync(
      new URL('../src/models/pokemon-box/mint-display-filter.ts', import.meta.url),
      'utf8',
    ),
    {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
    },
  ).outputText,
  { exports },
);
const { getMintImprovedBoxIndexSet, filterMintPokemonList } = exports;
const row = (index, mint, scores, hit = false) => ({
  box: { index, useMint: mint },
  evaluateResult: scores,
  hitCheckList: hit ? [{}] : [],
});
const metric = (key, score) => ({ [key]: { score } });
const evaluation = (key, score, lv = 30, name = '進化先') => ({
  [lv]: { [name]: metric(key, score) },
});

test('総合・とくいのどちらかの厳選度が上がれば対象にする', () => {
  for (const key of ['energy', 'specialty']) {
    const rows = [row(0, false, evaluation(key, 0.8)), row(0, true, evaluation(key, 0.81))];
    assert.equal(getMintImprovedBoxIndexSet(rows).has(0), true, key);
  }
});

test('同値・低下・未計算・異なるレベルだけの結果を上昇扱いにしない', () => {
  const rows = [
    row(0, false, evaluation('energy', 0.8)),
    row(0, true, evaluation('energy', 0.8)),
    row(1, false, evaluation('food', 0.8)),
    row(1, true, evaluation('food', 0.79)),
    row(2, false, {}),
    row(2, true, evaluation('skill', 0.9)),
    row(3, false, evaluation('energy', 0.1, 30)),
    row(3, true, evaluation('energy', 0.9, 60)),
    row(4, false, evaluation('energy', NaN)),
    row(4, true, evaluation('energy', 0.9)),
    row(5, true, evaluation('energy', 1)),
  ];
  assert.equal(getMintImprovedBoxIndexSet(rows).size, 0);
});

test('表示で丸める前のスコアを使い、maxレベルも比較する', () => {
  const rows = [
    row(0, false, evaluation('energy', 0.8, 'max')),
    row(0, true, evaluation('energy', 0.800001, 'max')),
  ];
  assert.equal(getMintImprovedBoxIndexSet(rows).has(0), true);
});

test('まっしろミント表示のbestやpureMintで元の厳選度を上書きしない', () => {
  const before = row(0, false, {
    30: {
      進化先: { energy: { score: 0.7, pureMint: { score: 0.9 } } },
      best: metric('energy', 0.9),
    },
  });
  const after = row(0, true, {
    30: {
      進化先: metric('energy', 0.9),
      best: metric('energy', 0.9),
    },
  });
  assert.equal(getMintImprovedBoxIndexSet([before, after]).has(0), true);
});

test('進化先別・いつ育の複数行は個体の各分野の最良値へ集約する', () => {
  const rows = [
    row(0, false, evaluation('energy', 0.9, 30, 'A')),
    row(0, false, evaluation('energy', 0.5, 30, 'B')),
    row(0, true, evaluation('energy', 0.8, 30, 'B')),
    row(1, false, evaluation('energy', 0.8, 30, 'A')),
    row(1, true, evaluation('energy', 0.9, 30, 'B')),
    row(1, true, evaluation('energy', 0.9, 30, 'B')),
  ];
  const improved = getMintImprovedBoxIndexSet(rows.reverse());
  assert.equal(improved.has(0), false);
  assert.equal(improved.has(1), true);
  assert.equal(improved.size, 1);
});

test('3選択肢は全員／上昇／上昇かつチェックリスト該当でミント行を絞り込む', () => {
  const normal = row(0, false, evaluation('energy', 0.5));
  const rising = row(0, true, evaluation('energy', 0.6));
  const checkedNormal = row(1, false, evaluation('energy', 0.5));
  const checked = row(1, true, evaluation('energy', 0.6), true);
  const unchangedNormal = row(2, false, evaluation('energy', 0.5));
  const unchanged = row(2, true, evaluation('energy', 0.5), true);
  const rows = [normal, rising, checkedNormal, checked, unchangedNormal, unchanged];
  const improved = getMintImprovedBoxIndexSet(rows);
  assert.deepEqual(Array.from(filterMintPokemonList(rows, 2, improved)), rows);
  assert.deepEqual(Array.from(filterMintPokemonList(rows, 3, improved)), [
    normal,
    rising,
    checkedNormal,
    checked,
    unchangedNormal,
  ]);
  assert.deepEqual(Array.from(filterMintPokemonList(rows, 1, improved)), [
    normal,
    checkedNormal,
    checked,
    unchangedNormal,
  ]);
  assert.deepEqual(Array.from(filterMintPokemonList(rows, 0, improved)), [
    normal,
    checkedNormal,
    unchangedNormal,
  ]);
  // 検索で元個体の行が除外されても、比較元はボックス全体から取得済み。
  assert.deepEqual(Array.from(filterMintPokemonList([checked], 1, improved)), [checked]);
});

test('きのみ・食材・スキル厳選度だけが上がっても対象にしない', () => {
  for (const key of ['berry', 'food', 'skill']) {
    const rows = [row(0, false, evaluation(key, 0.5)), row(0, true, evaluation(key, 0.9), true)];
    const improved = getMintImprovedBoxIndexSet(rows);
    assert.equal(improved.has(0), false, key);
    assert.deepEqual(Array.from(filterMintPokemonList(rows, 3, improved)), [rows[0]]);
    assert.deepEqual(Array.from(filterMintPokemonList(rows, 1, improved)), [rows[0]]);
  }
});
