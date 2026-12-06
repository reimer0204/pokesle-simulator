import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import vm from 'node:vm';
import ts from 'typescript';
import { parse, compileScript } from '@vue/compiler-sfc';
import { computed, ref, watch } from 'vue';

const { descriptor } = parse(
  readFileSync(new URL('../src/pages/check-list/skill/_name.vue', import.meta.url), 'utf8'),
);
const source = ts.transpileModule(compileScript(descriptor, { id: 'test' }).content, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;

function createGraph(selectType, row, bestScore) {
  const exports = {};
  vm.runInNewContext(source, {
    exports,
    computed,
    ref,
    watch,
    require(name) {
      if (name === 'vue') return { defineComponent: (value) => value };
      if (name === 'vue-router')
        return {
          useRoute: () => ({ params: { name: 'あじわいキノコ' } }),
          useRouter: () => ({ replace() {} }),
        };
      if (name.endsWith('/skill')) {
        const skill = { name: 'あじわいキノコ' };
        return { default: { map: { [skill.name]: skill }, list: [skill] } };
      }
      if (name === 'chart.js') return { Chart: { register() {} } };
      if (name.endsWith('/config.ts')) {
        return {
          default: {
            simulation: { selectType },
            summary: { checklist: { skill: { borderLv: 30 } } },
          },
        };
      }
      if (name.endsWith('/pokemon')) {
        return { default: { map: { テスト: { skill: { name: 'あじわいキノコ' } } } } };
      }
      return { default: {} };
    },
  });
  const page = exports.default.setup(
    {
      skillCheckList: {
        dataList: row ? [{ skill: { name: 'あじわいキノコ' }, ...row }] : [],
        bestScoreMap: { あじわいキノコ: bestScore },
      },
      promisedEvaluateTable: { テスト: { 30: { AA: { skill: [0, 20] } } } },
    },
    { expose() {} },
  );
  return page.graphData.value;
}

function drawLines(graph) {
  const lines = [];
  let start;
  let end;
  const ctx = {
    save() {},
    restore() {},
    beginPath() {},
    moveTo(x, y) {
      start = [x, y];
    },
    lineTo(x, y) {
      end = [x, y];
    },
    stroke() {
      lines.push({ color: this.strokeStyle, start, end });
    },
  };
  for (const plugin of graph.plugins ?? []) {
    plugin.afterDraw({
      ctx,
      scales: { y: { getPixelForValue: (value) => 100 - value * 2 } },
      chartArea: { left: 10, right: 210 },
    });
  }
  return lines;
}

for (const [selectType, name] of [
  [0, '厳選度'],
  [1, '2段階評価'],
]) {
  test(`${name}でも基準値と最良回数を赤・青の水平線で表示する`, () => {
    assert.deepEqual(drawLines(createGraph(selectType, { border: 10, score: 15 })), [
      { color: 'red', start: [10, 80], end: [210, 80] },
      { color: 'blue', start: [10, 70], end: [210, 70] },
    ]);
  });
}

test('最良個体が未取得でも基準線を表示し、0は有効な値として扱う', () => {
  assert.deepEqual(drawLines(createGraph(0, { border: 0 })), [
    { color: 'red', start: [10, 100], end: [210, 100] },
  ]);
});

test('未取得・非有限の値に対応する線は描画しない', () => {
  for (const row of [null, { border: NaN, score: Infinity }, { border: null, score: undefined }]) {
    assert.deepEqual(drawLines(createGraph(0, row)), []);
  }
});

test('基準レベルのスキル回数を分布として表示する', () => {
  const graph = createGraph(0, { border: 10, score: 15 });
  assert.equal(graph.data.datasets.length, 1);
  assert.equal(graph.data.datasets[0].data[0].x, 0);
  assert.equal(graph.data.datasets[0].data[0].y, 0);
  assert.equal(graph.data.datasets[0].data[1].x, 100);
  assert.equal(graph.data.datasets[0].data[1].y, 20);
});

test('チェックリストが未取得でもグラフを表示し、基準未達の候補は除外する', () => {
  assert.equal(createGraph(0, null).data.datasets.length, 1);
  assert.equal(createGraph(0, { border: 21 }).data.datasets.length, 0);
});

test('厳選基準が未設定でもボックス最良値の青線と分布を表示する', () => {
  const graph = createGraph(0, null, 15);
  assert.deepEqual(drawLines(graph), [{ color: 'blue', start: [10, 70], end: [210, 70] }]);
  assert.equal(graph.data.datasets.length, 1);
  assert.equal(drawLines(createGraph(0, null, 0))[0].color, 'blue');
  assert.deepEqual(drawLines(createGraph(0, null, Infinity)), []);
});
