import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import vm from 'node:vm';
import ts from 'typescript';

const source = readFileSync(
  new URL('../src/models/pokemon-box/box-simulation-queue.ts', import.meta.url),
  'utf8',
);
const errors = [];
const exports = {};
vm.runInNewContext(
  ts.transpile(source, { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 }),
  { exports, console: { error: (...args) => errors.push(args) } },
);
const { BoxSimulationQueue } = exports;
const tick = () => new Promise((resolve) => setImmediate(resolve));
const pool = () => ({ call: async () => [], reject() {}, close() {} });

test('読込・Worker・結果反映の途中の要求を1件にまとめ、最新の設定を反映する', async () => {
  const stages = Array.from({ length: 3 }, () => Promise.withResolvers());
  const runs = [];
  const applied = [];
  let value = 1;
  const queue = new BoxSimulationQueue(
    () => ({ ...pool(), call: () => stages[1].promise }),
    async (worker, setConfig) => {
      runs.push([value, setConfig]);
      await stages[0].promise;
      await worker.call();
      await stages[2].promise;
      if (queue.canApplyResult) applied.push(value);
    },
  );
  queue.request();
  queue.request();
  await tick();
  for (const stage of stages) {
    value++;
    queue.request(value === 3);
    queue.request();
    await tick();
    assert.deepEqual(runs, [[1, true]]);
    assert.equal(queue.busy, true);
    stage.resolve();
    await tick();
  }
  assert.equal(await queue.waitUntilIdle(), true);
  assert.deepEqual(runs, [
    [1, true],
    [4, true],
  ]);
  assert.deepEqual(applied, [4]);
  queue.request();
  await queue.waitUntilIdle();
  assert.deepEqual(runs.at(-1), [4, false]);
  queue.close();
});

test('読込中に離脱すると旧画面のWorker呼出と予約を破棄し、再入場は読込完了を待つ', async () => {
  const loading = Promise.withResolvers();
  const events = [];
  const old = new BoxSimulationQueue(
    () => ({ ...pool(), call: () => events.push('old worker') }),
    async (worker) => {
      events.push('load');
      await loading.promise;
      await worker.call();
    },
  );
  old.request();
  await tick();
  old.request();
  old.close();
  const next = new BoxSimulationQueue(pool, async () => events.push('next'));
  next.request();
  await tick();
  assert.deepEqual(events, ['load']);
  loading.resolve();
  await next.waitUntilIdle();
  assert.deepEqual(events, ['load', 'next']);
  assert.equal(await old.waitUntilIdle(), false);
  assert.equal(errors.length, 0);
  next.close();
});

test('Worker応答待ちの離脱と計算失敗の後も次の一覧を開始できる', async () => {
  const task = Promise.withResolvers();
  let terminated = false;
  const old = new BoxSimulationQueue(
    () => ({
      call: () => task.promise,
      reject: () => task.reject(),
      close: () => (terminated = true),
    }),
    (worker) => worker.call(),
  );
  old.request();
  await tick();
  old.close();
  assert.equal(terminated, true);
  let created = 0;
  const runs = [];
  const next = new BoxSimulationQueue(
    () => {
      created++;
      return pool();
    },
    async (_, setConfig) => {
      runs.push(setConfig);
      if (runs.length === 1) throw new Error('test');
    },
  );
  next.request();
  await next.waitUntilIdle();
  next.request();
  await next.waitUntilIdle();
  assert.deepEqual(runs, [true, true]);
  assert.equal(created, 2);
  assert.equal(errors.length, 1);
  next.close();
});
