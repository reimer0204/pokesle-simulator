import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import vm from 'node:vm';
import ts from 'typescript';
import * as Vue from 'vue';

function load(path, dependencies = {}, globals = {}) {
  const exports = {};
  vm.runInNewContext(
    ts.transpileModule(readFileSync(new URL(path, import.meta.url), 'utf8'), {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
    }).outputText,
    {
      ...globals,
      exports,
      require: (name) => {
        assert.ok(name in dependencies, name);
        return dependencies[name];
      },
    },
  );
  return exports;
}
const columns = load('../src/models/pokemon-box/box-column-settings.ts');
const model = load('../src/models/pokemon-box/box-display-presets.ts', {
  './box-column-settings': columns,
});
const { useBoxDisplayPresets } = load('../src/models/pokemon-box/use-box-display-presets.ts', {
  vue: Vue,
  './box-display-presets': model,
  './box-column-settings': columns,
});
const plain = (value) => JSON.parse(JSON.stringify(value));
const create = model.createDefaultBoxDisplayPresets;

test('初期4プリセットはPCで個別列、スマートフォンでボックス情報を表示し、保存後は画面幅に依存しない', () => {
  const mobileColumns = load(
    '../src/models/pokemon-box/box-column-settings.ts',
    {},
    {
      matchMedia: () => ({ matches: true }),
    },
  );
  const mobileModel = load('../src/models/pokemon-box/box-display-presets.ts', {
    './box-column-settings': mobileColumns,
  });
  for (const mobile of [false, true]) {
    const state = (mobile ? mobileModel : model).createDefaultBoxDisplayPresets();
    for (const { settings } of state.list) {
      assert.equal(settings.columns.fixedThrough, mobile ? 'boxInfo' : 'name');
      for (const { field, key } of columns.boxInfoFields) {
        assert.equal(columns.isBoxColumnVisible(settings.columns, field), !mobile, field);
        assert.equal(columns.isBoxColumnVisible(settings.columns, key), mobile, key);
      }
    }
    state.list[0].settings.columns.visibility['boxInfo.name'] = !mobile;
    const restored = (mobile ? model : mobileModel).normalizeBoxDisplayPresets(plain(state));
    assert.deepEqual(plain(restored), plain(state));
  }
});

function setup(t) {
  const scope = Vue.effectScope();
  t.after(() => scope.stop());
  const config = Vue.reactive({
    pokemonList: {
      displayPresets: create(),
      candy: false,
      cleaning: { shinyLock: true, mintCalculation: 0 },
      candyBoostIncludeNormal: false,
    },
    candy: { boostMultiply: 2, boostShard: 5 },
  });
  const preset = scope.run(() => useBoxDisplayPresets(config));
  return { config, ...preset };
}

test('初期4プリセットは設定を共有せず、旧端末の表示・ミント・倍率設定を引き継ぐ', () => {
  const state = create({
    pokemonList: { candy: true, cleaning: { shinyLock: false, mintCalculation: 2 } },
    candy: { boostMultiply: 3, boostShard: 6 },
  });
  assert.deepEqual(
    Array.from(state.list, (p) => p.name),
    ['通常', 'ボックス整理', 'アメブ', 'まっしろミント'],
  );
  assert.equal(state.list[0].settings.candy, true);
  assert.equal(state.list[1].settings.mintCalculation, 2);
  assert.equal(state.list[1].settings.shinyLock, false);
  assert.equal(state.list[2].settings.boostMultiply, 3);
  state.list[0].settings.boostShard = 9;
  assert.equal(state.list[1].settings.boostShard, 6);
});

test('追加は現在の設定をコピーし、空白名を拒否し、新しいプリセットを選ぶ', () => {
  const state = create();
  state.list[0].settings.favorite = true;
  assert.equal(model.addBoxDisplayPreset(state, '  比較用  '), true);
  const added = model.getSelectedBoxDisplayPreset(state);
  assert.equal(added.name, '比較用');
  assert.equal(added.settings.favorite, true);
  added.settings.favorite = false;
  assert.equal(state.list[0].settings.favorite, true);
  assert.equal(model.addBoxDisplayPreset(state, '  '), false);
  assert.equal(state.list.length, 5);
  added.settings.columns.actions.select = false;
  added.settings.columns.visibility.lv = false;
  added.settings.columns.groupOrder.reverse();
  assert.equal(state.list[0].settings.columns.actions.select, true);
  assert.equal(state.list[0].settings.columns.visibility.lv, undefined);
  assert.equal(state.list[0].settings.columns.groupOrder[0], 'pokedex');
});

test('並べ替えでも選択IDと設定を保持し、端の移動は無視する', () => {
  const state = create();
  state.selectedId = 'candyBoost';
  model.moveBoxDisplayPreset(state, 'candyBoost', -1);
  assert.equal(state.list[1].id, 'candyBoost');
  assert.equal(state.selectedId, 'candyBoost');
  assert.equal(model.getSelectedBoxDisplayPreset(state).settings.candySummary, true);
  const before = JSON.stringify(state);
  model.moveBoxDisplayPreset(state, 'normal', -1);
  assert.equal(JSON.stringify(state), before);
});

test('選択中の削除は隣へ移り、最後の1件は削除しない', () => {
  const state = create();
  state.selectedId = 'candyBoost';
  model.deleteBoxDisplayPreset(state, 'candyBoost');
  assert.equal(state.selectedId, 'pureMint');
  model.deleteBoxDisplayPreset(state, 'pureMint');
  assert.equal(state.selectedId, 'cleaning_detail');
  model.deleteBoxDisplayPreset(state, 'normal');
  model.deleteBoxDisplayPreset(state, 'cleaning_detail');
  assert.equal(state.list.length, 1);
});

test('再アクセス時に名前・順番・選択・詳細設定を復元する', () => {
  const state = create();
  model.addBoxDisplayPreset(state, '保存用');
  const selected = model.getSelectedBoxDisplayPreset(state);
  selected.settings.pokedex = true;
  selected.settings.boostShard = 8;
  model.moveBoxDisplayPreset(state, selected.id, -1);
  const restored = model.normalizeBoxDisplayPresets(plain(state));
  assert.deepEqual(plain(restored), plain(state));
});

test('一覧・サマリーのソートと各絞り込みを独立してコピーし、再アクセス後に復元する', () => {
  const state = create();
  const table = state.list[0].settings.table;
  table.sort = [
    { key: 'lv', direction: -1 },
    { key: 'index', direction: 1 },
  ];
  table.summarySort = [{ key: 'num', direction: -1 }];
  table.keyword = '食材 OR おてボ';
  table.seed = 'イーブイ';
  table.filters = { lv: { min: 10, max: 60 }, berryName: ['オレン', 'モモン'] };
  table.filters.hitCheckList = { checklist: false, shiny: true };
  table.filters.natureName = ['すなお', 'いじっぱり'];
  model.addBoxDisplayPreset(state, '複製');
  const copy = model.getSelectedBoxDisplayPreset(state).settings.table;
  copy.sort[0].direction = 1;
  copy.filters.berryName.pop();
  copy.filters.lv.min = 20;
  copy.filters.hitCheckList.shiny = false;
  copy.filters.natureName.pop();
  copy.seed = null;
  copy.pokemon = 'ブースター';
  assert.equal(table.sort[0].direction, -1);
  assert.equal(table.filters.berryName.length, 2);
  assert.equal(table.filters.lv.min, 10);
  assert.equal(table.filters.hitCheckList.shiny, true);
  assert.equal(table.filters.natureName.length, 2);
  assert.deepEqual(plain(model.normalizeBoxDisplayPresets(plain(state))), plain(state));
});

test('旧共通ソートを個別に引き継ぎ、明示的な解除と不正フィルタを区別する', () => {
  const legacy = { sortableTable: { pokemonList2: { sort: [{ key: 'index', direction: -1 }] } } };
  const state = create();
  delete state.list[0].settings.table;
  delete state.list[1].settings.table;
  state.list[2].settings.table.filters = { lv: { min: 80, max: 40 }, berryName: 'invalid' };
  const restored = model.normalizeBoxDisplayPresets(state, legacy);
  restored.list[0].settings.table.sort[0].direction = 1;
  assert.equal(restored.list[1].settings.table.sort[0].direction, -1);
  assert.deepEqual(plain(restored.list[2].settings.table.sort), []);
  assert.deepEqual(plain(restored.list[2].settings.table.filters), {});
});

test('不正な保存データ・重複ID・存在しない選択IDは安全な状態へ戻す', () => {
  assert.deepEqual(plain(model.normalizeBoxDisplayPresets({ list: [] })), plain(create()));
  const valid = create().list[0];
  const state = model.normalizeBoxDisplayPresets({
    selectedId: 'missing',
    list: [valid, valid, null, { id: 'bad', name: ' ' }],
  });
  assert.equal(state.list.length, 1);
  assert.equal(state.selectedId, valid.id);
});

test('選択切り替えで共有設定を混在させず、編集内容は対象プリセットだけに保存する', (t) => {
  const { state, settings, config } = setup(t);
  Object.assign(settings.value, {
    candy: true,
    shinyLock: false,
    mintCalculation: 2,
    boostMultiply: 4,
    boostShard: 9,
  });
  columns.setBoxColumnGroupVisible(
    settings.value.columns,
    'candy',
    true,
    columns.candyColumnKeys.map((key) => ({ key })),
  );
  const before = plain(settings.value);
  state.value.selectedId = 'cleaning_detail';
  assert.equal(config.pokemonList.candy, false);
  assert.equal(config.pokemonList.cleaning.shinyLock, true);
  assert.equal(config.pokemonList.cleaning.mintCalculation, 1);
  assert.equal(config.candy.boostMultiply, 2);
  assert.equal(config.candy.boostShard, 5);
  settings.value.favorite = false;
  state.value.selectedId = 'normal';
  assert.deepEqual(plain(settings.value), before);
  assert.equal(config.candy.boostMultiply, 4);
  assert.equal(config.candy.boostShard, 9);
});

test('既存の表示設定側からの変更も現在のプリセットへ反映する', (t) => {
  const { config, settings, state } = setup(t);
  config.pokemonList.candy = true;
  config.candy.boostMultiply = 3;
  config.candy.boostShard = 7;
  assert.equal(settings.value.candy, true);
  assert.equal(settings.value.boostMultiply, 3);
  assert.equal(settings.value.boostShard, 7);
  state.value.selectedId = 'pureMint';
  assert.equal(settings.value.candy, false);
  assert.equal(settings.value.boostMultiply, 2);
});

test('リセットは追加・変更・選択を初期化し、共有設定も初期値へ戻す', (t) => {
  const { state, settings, config } = setup(t);
  model.addBoxDisplayPreset(state.value, '追加');
  settings.value.boostMultiply = 4;
  Object.assign(state.value, create());
  assert.deepEqual(plain(state.value), plain(create()));
  assert.equal(config.candy.boostMultiply, 2);
});

test('厳選度上昇の新しい条件をプリセットと共有設定の両方で保存・復元する', (t) => {
  const { state, settings, config } = setup(t);
  settings.value.mintCalculation = 3;
  assert.equal(config.pokemonList.cleaning.mintCalculation, 3);
  config.pokemonList.candy = true;
  assert.equal(settings.value.mintCalculation, 3);
  state.value.selectedId = 'candyBoost';
  assert.equal(settings.value.mintCalculation, 1);
  state.value.selectedId = 'normal';
  assert.equal(settings.value.mintCalculation, 3);
  const restored = model.normalizeBoxDisplayPresets(plain(state.value));
  assert.equal(model.getSelectedBoxDisplayPreset(restored).settings.mintCalculation, 3);
  assert.equal(
    create({ pokemonList: { cleaning: { mintCalculation: 3 } } }).list[0].settings.mintCalculation,
    3,
  );
});

test('旧ミント比較を4つ目の選択肢へ移行し、OFFでも選択を保存する', (t) => {
  const legacy = plain(create());
  Object.assign(legacy.list[0].settings, { pureMint: true, mintComparison: false });
  const migrated = model.normalizeBoxDisplayPresets(legacy);
  assert.equal(migrated.list[0].settings.mintCalculation, 4);
  assert.equal(migrated.list[0].settings.mintComparison, true);
  assert.equal('pureMint' in migrated.list[0].settings, false);
  assert.equal(create().list[3].settings.mintCalculation, 4);
  assert.equal(create().list[3].settings.mintComparison, true);

  const { state, settings, config } = setup(t);
  settings.value.mintCalculation = 4;
  settings.value.mintComparison = false;
  assert.equal(config.pokemonList.cleaning.mintCalculation, 4);
  config.pokemonList.candy = true;
  assert.equal(settings.value.mintCalculation, 4);
  const restored = model.normalizeBoxDisplayPresets(plain(state.value));
  assert.equal(restored.list[0].settings.mintCalculation, 4);
  assert.equal(restored.list[0].settings.mintComparison, false);
});
