import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import vm from 'node:vm';
import ts from 'typescript';
import { parse } from '@vue/compiler-sfc';

const model = {};
vm.runInNewContext(
  ts.transpileModule(
    readFileSync(
      new URL('../src/models/pokemon-box/box-column-settings.ts', import.meta.url),
      'utf8',
    ),
    {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
    },
  ).outputText,
  { exports: model },
);
const plain = (value) => JSON.parse(JSON.stringify(value));

// 画面の実際の列定義を使用し、追加した列の設定漏れも検出する。
const { descriptor } = parse(
  readFileSync(new URL('../src/pages/index.vue', import.meta.url), 'utf8'),
);
const source = ts.createSourceFile(
  'index.ts',
  descriptor.scriptSetup.content,
  ts.ScriptTarget.Latest,
  true,
);
const declaration = source.statements
  .filter(ts.isVariableStatement)
  .flatMap((statement) => [...statement.declarationList.declarations])
  .find((item) => item.name.getText(source) === 'availableColumnList');
const expression = ts.transpileModule(`columns = ${declaration.initializer.getText(source)}`, {
  compilerOptions: { target: ts.ScriptTarget.ES2022 },
}).outputText;
const context = {
  computed: (getter) => getter(),
  config: { pokemonList: {}, selectEvaluate: { levelList: { 30: true, 60: true } } },
  Food: { list: [{ name: 'とくせんリンゴ', img: 'apple' }] },
  Berry: { list: [] },
};
vm.runInNewContext(expression, context);
const columns = context.columns;

test('全列を設定対象に含め、厳選度と元値を分野ごとの同じグループにまとめる', () => {
  assert.equal(new Set(columns.map((c) => c.key)).size, columns.length);
  const groups = new Set(model.boxColumnGroups.map(([id]) => id));
  for (const column of columns) {
    if (column.key !== 'edit')
      assert.ok(groups.has(model.getBoxColumnGroup(column.key)), column.key);
  }
  for (const type of ['energy', 'specialty', 'berry', 'food', 'skill']) {
    for (const suffix of [
      'percentile_max',
      'percentile_30',
      'value_30',
      'percentile_60',
      'value_60',
    ]) {
      const key = `${type}_${suffix}`;
      assert.ok(columns.some((c) => c.key === key));
      assert.equal(model.getBoxColumnGroup(key), `${type}Evaluate`);
    }
  }
});

test('旧プリセット・共通表示設定・ヘッダーの非表示状態を引き継ぐ', () => {
  const settings = model.createBoxColumnSettings(
    { pokedex: true, cleaningNotes: true, favorite: true, candy: true },
    {
      pokemonList: {
        evaluateList: 3,
        selectEnergy: true,
        memo: true,
        foodInfo: true,
        simulatedInfo: true,
        fixScore: true,
      },
      sortableTable: { pokemonList2: { hiddenColumn: ['lv'] } },
    },
  );
  assert.equal(settings.fixedThrough, 'score');
  assert.equal(settings.actions.favorite, true);
  for (const key of [
    'pokemonNo',
    'hitCheckList',
    'candy',
    'energy_value_30',
    'berry_percentile_max',
    'speed',
    'とくせんリンゴ',
    'memo',
  ])
    assert.equal(model.isBoxColumnVisible(settings, key), true, key);
  assert.equal(model.isBoxColumnVisible(settings, 'specialty_percentile_max'), false);
  assert.equal(model.isBoxColumnVisible(settings, 'lv'), false);
});

test('グループ移動で最大・各レベル・元値をまとめて動かし、グループ内の順番は維持する', () => {
  const settings = model.resetBoxColumnSettings();
  settings.groupOrder = [
    'energyEvaluate',
    ...settings.groupOrder.filter((id) => id !== 'energyEvaluate'),
  ];
  const ordered = model.orderBoxColumns(columns, settings);
  assert.equal(ordered[0].key, 'edit');
  const expected = columns.filter((c) => c.key.startsWith('energy_')).map((c) => c.key);
  assert.deepEqual(
    Array.from(ordered.slice(1, 1 + expected.length), (c) => c.key),
    Array.from(expected),
  );
});

test('非表示列・非表示の境界・グループ移動・固定なしを考慮して固定数を決める', () => {
  const settings = model.resetBoxColumnSettings();
  const list = ['edit', 'index', 'name', 'lv', 'score'].map((key) => ({ key }));
  assert.equal(model.countFixedBoxColumns(list, settings), 3);
  settings.visibility.index = false;
  settings.visibility.name = false;
  assert.equal(model.countFixedBoxColumns(list, settings), 1);
  settings.fixedThrough = 'score';
  assert.equal(model.countFixedBoxColumns(list, settings), 3);
  settings.fixedThrough = null;
  assert.equal(model.countFixedBoxColumns(list, settings), 0);
  settings.fixedThrough = 'removed';
  assert.equal(model.countFixedBoxColumns(list, settings), 0);
});

test('先頭列を全てOFFにすると列自体を隠し、アメ列の一部だけONでも倍率UIを有効にする', () => {
  const settings = model.createBoxColumnSettings();
  for (const key of Object.keys(settings.actions)) settings.actions[key] = false;
  assert.equal(model.isBoxColumnVisible(settings, 'edit'), false);
  settings.actions.favorite = true;
  assert.equal(model.isBoxColumnVisible(settings, 'edit'), true);
  assert.equal(model.hasCandyColumns(settings), false);
  settings.visibility.bestBoostCandyNum = true;
  assert.equal(model.hasCandyColumns(settings), true);
  model.setBoxColumnGroupVisible(settings, 'candy', false, columns);
  assert.equal(model.hasCandyColumns(settings), false);
});

test('リセット後は全列ONで標準順となり、保存・復元しても設定を維持する', () => {
  const settings = model.resetBoxColumnSettings();
  assert.ok(columns.every((column) => model.isBoxColumnVisible(settings, column.key)));
  assert.ok(Object.values(settings.actions).every(Boolean));
  assert.deepEqual(plain(model.normalizeBoxColumnSettings(plain(settings))), plain(settings));
  const malformed = model.normalizeBoxColumnSettings({
    groupOrder: ['name', 'name', 'unknown'],
    actions: { edit: 'false' },
    visibility: { lv: false, name: 'true' },
  });
  assert.equal(malformed.groupOrder[0], 'name');
  assert.equal(new Set(malformed.groupOrder).size, model.boxColumnGroups.length);
  assert.equal(malformed.actions.edit, true);
  assert.equal(malformed.visibility.lv, false);
  assert.equal(malformed.visibility.name, undefined);
});
