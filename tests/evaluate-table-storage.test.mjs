import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import vm from 'node:vm';
import ts from 'typescript';

const exports = {};
vm.runInNewContext(
  ts.transpileModule(
    readFileSync(
      new URL('../src/models/simulation/evaluate-table-storage.ts', import.meta.url),
      'utf8',
    ),
    { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } },
  ).outputText,
  { exports, Date: { now: () => 1000 } },
);
const {
  restoreEvaluateTable,
  saveEvaluateTable,
  setEvaluateTableGeneratedAt,
  readEvaluateTableGeneratedAt,
} = exports;
const record = { name: 'テスト', lv: 30, foodCombination: '00', energy: [0, 1] };

test('生成時刻の照合はメタデータ1件だけを読み、基準表全体を取得しない', async () => {
  for (const row of [undefined, { generatedAt: 1234 }]) {
    const db = {
      transaction: () => ({
        objectStore: () => ({
          get(key) {
            assert.equal(key, '__generatedAt');
            const request = { result: row };
            queueMicrotask(() => request.onsuccess());
            return request;
          },
          getAll() {
            throw new Error('基準テーブル全体は読まない');
          },
        }),
      }),
    };
    assert.equal(await readEvaluateTableGeneratedAt(db), row?.generatedAt ?? 0);
  }
});

// 書き込み完了・中断まで公開状態を変えないトランザクション境界を再現する。
function createDatabase() {
  let saved = new Map();
  const state = { fail: false };
  return {
    state,
    records: () => [...saved.values()],
    transaction() {
      const staged = new Map(saved);
      const transaction = {
        error: new Error('書き込み失敗'),
        objectStore: () => ({
          get(key) {
            const request = { result: staged.get(key) };
            queueMicrotask(() => {
              try {
                request.onsuccess();
                if (state.fail) transaction.onabort();
                else {
                  saved = staged;
                  transaction.oncomplete();
                }
              } catch (error) {
                transaction.error = error;
                transaction.onabort();
              }
            });
            return request;
          },
          clear: () => staged.clear(),
          add: (row) => staged.set(row.keyPath, row),
        }),
      };
      return transaction;
    },
  };
}

test('生成時刻は基準テーブルと一緒に保存・復元し、再生成時に必ず更新する', async () => {
  const db = createDatabase();
  assert.equal(await saveEvaluateTable(db, [record]), 1000);
  const first = restoreEvaluateTable(db.records());
  assert.equal(first.generatedAt, 1000);
  assert.deepEqual(Object.keys(first), ['テスト']);
  assert.deepEqual(Array.from(first.テスト[30]['00'].energy), [0, 1]);
  assert.equal(await saveEvaluateTable(db, [{ ...record, energy: [0, 2] }]), 1001);
  assert.equal(restoreEvaluateTable(db.records()).generatedAt, 1001);
});

test('保存失敗時は基準値と生成時刻を両方維持する', async () => {
  const db = createDatabase();
  await saveEvaluateTable(db, [record]);
  db.state.fail = true;
  await assert.rejects(saveEvaluateTable(db, [{ ...record, energy: [0, 9] }]), /書き込み失敗/);
  const table = restoreEvaluateTable(db.records());
  assert.equal(table.generatedAt, 1000);
  assert.deepEqual(Array.from(table.テスト[30]['00'].energy), [0, 1]);
});

test('生成時刻のない旧テーブルも利用でき、メタデータをポケモン列挙へ混ぜない', () => {
  const old = restoreEvaluateTable([record]);
  assert.equal(old.generatedAt, 0);
  assert.equal(JSON.stringify(setEvaluateTableGeneratedAt({}, 2000)), '{}');
  assert.throws(() => restoreEvaluateTable([{ keyPath: '__generatedAt', generatedAt: '不正' }]));
});
