import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import vm from 'node:vm';
import ts from 'typescript';
import { parse } from '@vue/compiler-sfc';

// 実際の画面の集計を、進化先・いつ育・ミントで行が増える入力で検証する。
const { descriptor } = parse(
  readFileSync(new URL('../src/pages/index.vue', import.meta.url), 'utf8'),
);
const script = ts.createSourceFile(
  'index.ts',
  descriptor.scriptSetup.content,
  ts.ScriptTarget.Latest,
  true,
);
const declaration = script.statements
  .filter(ts.isVariableStatement)
  .flatMap((statement) => [...statement.declarationList.declarations])
  .find((item) => item.name.getText(script) === 'cleaningDetailSummaryList');
const expression = ts.transpileModule(`summary = ${declaration.initializer.getText(script)}`, {
  compilerOptions: { target: ts.ScriptTarget.ES2022 },
}).outputText;

function summarize(rows, shinyLock = true) {
  const seed = { name: '種ポケ', no: 1 };
  const last = ['進化先A', '進化先B'].map((name, i) => ({
    name,
    no: i + 2,
    seed: seed.name,
    isLast: true,
  }));
  const context = {
    computed: (getter) => ({
      get value() {
        return getter();
      },
    }),
    simulatedPokemonList: { value: rows },
    config: { pokemonList: { cleaning: { shinyLock } } },
    Pokemon: { list: last, map: Object.fromEntries([seed, ...last].map((p) => [p.name, p])) },
  };
  vm.runInNewContext(expression, context);
  return context.summary.value;
}
const row = (
  index,
  { mint = false, hit = false, shiny = false, afterList = ['進化先A', '進化先B'] } = {},
) => ({
  box: { index, useMint: mint, shiny },
  hitCheckList: hit ? [{}] : [],
  afterList,
});

test('進化仮定・いつ育で増えた表示行を全員・進化先別とも重複計上しない', () => {
  const summary = summarize([row(0), row(0, { hit: true }), row(1), row(1)]);
  for (const item of summary) {
    assert.equal(item.num, 2);
    assert.equal(item.checklistHitNum, 1);
    assert.equal(item.cleaningCandidateNum, 1);
    assert.equal(item.mintCandidateNum, 0);
  }
});

test('ミント比較と色違い保護を組み合わせても元個体ごとの整理候補を保つ', () => {
  const rows = [
    row(0, { hit: true }),
    row(0, { mint: true, hit: true }),
    row(1),
    row(1),
    row(1, { mint: true, hit: true }),
    row(1, { mint: true, hit: true }),
    row(2, { shiny: true }),
    row(3),
  ];
  for (const item of summarize(rows)) {
    assert.equal(item.num, 4);
    assert.equal(item.checklistHitNum, 1);
    assert.equal(item.cleaningCandidateNum, 1);
    assert.equal(item.mintCandidateNum, 1);
  }
  assert.equal(summarize(rows, false)[0].cleaningCandidateNum, 2);
});
