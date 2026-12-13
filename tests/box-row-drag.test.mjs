import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import vm from 'node:vm';
import ts from 'typescript';
import { ref, shallowRef } from 'vue';

const script = ts.transpileModule(
  readFileSync(new URL('../src/models/pokemon-box/use-box-row-drag.ts', import.meta.url), 'utf8'),
  { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } },
).outputText;

function load(globals = {}) {
  const model = {};
  vm.runInNewContext(script, {
    exports: model,
    require: () => ({ ref, shallowRef, onBeforeUnmount() {} }),
    AbortController,
    ...globals,
  });
  return model;
}

const { getBoxDropTarget } = load();
const rows = (indices) =>
  indices.map((index, i) => ({ index, top: 20 + i * 20, bottom: 40 + i * 20 }));

test('元の位置とその両隣の境界では線を出さず、昇順・降順で前後を判定する', () => {
  for (const direction of [1, -1]) {
    const page = rows(direction === 1 ? [0, 1, 2] : [2, 1, 0]);
    for (const y of [35, 45, 55, 65]) assert.equal(getBoxDropTarget(page, y, 1, direction), null);
    assert.equal(getBoxDropTarget(page, 21, 1, direction).offset, -direction);
    assert.equal(getBoxDropTarget(page, 100, 1, direction).offset, direction);
  }
});

test('同一個体の複数行の間には挿入しない', () => {
  const page = rows([3, 4, 4, 4, 5]);
  assert.equal(getBoxDropTarget(page, 61, 0, 1).line, 40);
  assert.equal(getBoxDropTarget(page, 79, 0, 1).line, 100);
});

test('ページ切り替え後もドラッグを継続し、ドロップ時だけ保存順を更新する', () => {
  let indices = [9, 8, 7];
  const moves = [];
  const table = Object.assign(new EventTarget(), {
    setPointerCapture() {},
    contains: () => true,
    querySelector: () => panel,
  });
  const panel = Object.assign(new EventTarget(), {
    clientWidth: 300,
    clientHeight: 160,
    scrollTop: 0,
    getBoundingClientRect: () => ({ top: 0, left: 0, right: 300 }),
    querySelector: () => ({ getBoundingClientRect: () => ({ bottom: 20 }) }),
    querySelectorAll: () =>
      rows(indices).map((row) => ({
        dataset: { boxIndex: row.index },
        closest: () => ({ getBoundingClientRect: () => row }),
      })),
  });
  const link = {
    classList: { contains: () => false },
    click: () => {
      indices = [6, 5, 4];
    },
  };
  const model = load({
    window: new EventTarget(),
    document: { elementFromPoint: (_, y) => ({ closest: () => (y > 160 ? link : null) }) },
    requestAnimationFrame: (fn) => fn(),
    cancelAnimationFrame() {},
  });
  const drag = model.useBoxRowDrag((...args) => moves.push(args));
  const pointer = { pointerId: 1, clientX: 20, clientY: 30, button: 0, isPrimary: true };
  const send = (type, clientY) =>
    table.dispatchEvent(Object.assign(new Event(type), pointer, { clientY }));
  drag.startDrag({ ...pointer, currentTarget: { closest: () => table } }, 9, -1);
  send('pointermove', 155);
  assert.ok(panel.scrollTop > 0);
  send('pointermove', 180);
  assert.equal(panel.scrollTop, 0);
  assert.equal(drag.lineStyle.value, null);
  assert.equal(drag.draggingIndex.value, 9);
  send('pointermove', 56);
  assert.equal(drag.lineStyle.value.top, '59px');
  assert.deepEqual(moves, []);
  send('pointerup', 56);
  assert.deepEqual(moves, [[9, -4]]);
  assert.equal(drag.draggingIndex.value, null);
  assert.equal(drag.lineStyle.value, null);
  send('pointerup', 56);
  assert.equal(moves.length, 1);
});
