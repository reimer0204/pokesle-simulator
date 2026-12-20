import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
import ts from 'typescript';

const source = readFileSync(new URL('../src/models/simulation/growth.ts', import.meta.url), 'utf8');
const growth = {};
vm.runInNewContext(
  ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText,
  { exports: growth },
);

test('重点分析の同じ先頭・料理のみ差し替え、条件は重複させない', () => {
  const row = { berries: ['A', 'B', 'C'], meal: 'サラダ', teams: [1, 2], without: [4] };
  const conditions = growth.growthConditions({
    baseline: [row, { ...row, berries: ['B', 'A', 'C'] }, { ...row, meal: 'カレー' }],
    detailed: [{ ...row, teams: [3, 4, 5], without: [6] }],
  });
  assert.equal(conditions.length, 3);
  assert.deepEqual(
    conditions.map((c) => c.teams),
    [[3, 4, 5], [1], [1]],
  );
  assert.deepEqual(
    conditions.map((c) => c.without),
    [[6], [4], [4]],
  );
});

test('下位20%を育成後に選び直し、平均・弱点・採用率を別々に計算する', () => {
  const conditions = Array.from({ length: 5 }, (_, i) => ({
    berries: ['A', 'B', 'C'],
    meal: String(i),
  }));
  const result = growth.growthReport(
    [
      Float64Array.of(100, 300, 0, 1, 150, 150, 0, 0),
      Float64Array.of(200, 200, 1, 1, 250, 250, 1, 0, 300, 300, 0, 0),
    ],
    conditions,
  );
  assert.equal(result.usage, 0.4);
  assert.equal(result.trainedUsage, 0.4);
  assert.equal(result.added, 0.2);
  assert.equal(result.average, 0.2);
  assert.equal(result.weak, 0.5);
  assert.equal(result.value, 0.38);
  assert.equal(result.best, 'A・B・C / 0');
});

test('全条件同点は改善なしとし、不正な編成や欠落は集計しない', () => {
  const conditions = [{ berries: ['A', 'B', 'C'], meal: 'カレー' }];
  const report = growth.growthReport([Float64Array.of(0, 0, 0, 0)], conditions);
  assert.equal(report.value, 0);
  assert.equal(report.best, '–');
  assert.throws(() => growth.growthReport([], conditions));
  assert.throws(() => growth.growthReport([Float64Array.of(0, NaN, 0, 0)], conditions));
});
