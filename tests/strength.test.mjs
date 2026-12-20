import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
import ts from 'typescript';

const source = readFileSync(
  new URL('../src/models/simulation/strength.ts', import.meta.url),
  'utf8',
);
const model = {};
vm.runInNewContext(
  ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText,
  { exports: model },
);
const all = Array.from({ length: 18 }, (_, i) => String(i));
const field = { ex: true, berryOptionList: [all, all, all] };
const groups = model.enumerateGroups(field);

test('EXは先頭一致を区別し、後ろ2枠の順序のみが異なる条件は重複させない', () => {
  assert.equal(groups.length, 816);
  assert.ok(groups.every((g) => new Set(g.orders.map((o) => o[0])).size === 3));
  assert.equal(groups.flatMap((g) => g.orders).length * 3, 7344);
  const beach = model.enumerateGroups({ ex: true, berryOptionList: [all.slice(0, 3), all, all] });
  assert.equal(beach.length, 361);
  assert.equal(beach.flatMap((g) => g.orders).length, 408);
  assert.equal(model.enumerateGroups({ ...field, ex: false }).flatMap((g) => g.orders).length, 816);
  assert.equal(model.enumerateGroups({ berryList: all.slice(0, 3) }).length, 1);
});

test('全組を同じ精度で集計し、重点分析では30組を重複なく配分する', async () => {
  const sizes = [];
  const report = await model.analyzeGroups(groups, '標準', 30, async (batch, budget) => {
    sizes.push(batch.length);
    return batch.flatMap((g) =>
      model.meals.map((meal) => ({
        id: g.id,
        meal,
        score: budget + Number(g.berries[0]),
        matching: 1,
        uncertainty: 0,
        members: [1, 2, 3, 4, 5],
      })),
    );
  });
  assert.deepEqual(sizes, [816, 200, 80, 40, 30]);
  assert.equal(new Set(report.focus.map((g) => g.id)).size, 30);
  assert.ok(report.baseline.every((row) => row.score < 40));
  assert.ok(report.detailed.every((row) => row.score >= 200));
  assert.deepEqual(
    [...new Set(report.focus.map((g) => g.reason))].map(
      (reason) => report.focus.filter((g) => g.reason === reason).length,
    ),
    [10, 3, 3, 3, 6, 5],
  );
});
