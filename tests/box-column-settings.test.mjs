import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import vm from 'node:vm';
import ts from 'typescript';
import { parse } from '@vue/compiler-sfc';
import { computed, ref } from 'vue';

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
const averages = {};
vm.runInNewContext(
  ts.transpileModule(
    readFileSync(new URL('../src/models/pokemon-box/evaluation-average.ts', import.meta.url), 'utf8'),
    { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } },
  ).outputText,
  { exports: averages },
);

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
  ...averages,
  cleaningNotesColumn: model.cleaningNotesColumn,
  NatureSelect: {},
  markRaw: value => value,
  computed: (getter) => getter(),
  config: { pokemonList: {}, selectEvaluate: { levelList: { 30: true, 60: true } } },
  Food: { list: [{ name: 'とくせんリンゴ', img: 'apple' }] },
  Berry: { list: [] },
};
vm.runInNewContext(expression, context);
const columns = context.columns;

test('5分野の最大の直後に平均・相乗平均を置き、既存プリセットでも初期非表示', () => {
  const settings = model.normalizeBoxColumnSettings({ visibility: {}, groupVisibility: {} });
  for (const type of ['energy', 'specialty', 'berry', 'food', 'skill']) {
    const index = columns.findIndex(c => c.key === type + '_percentile_max');
    for (const [offset, suffix] of [[1, 'average'], [2, 'geometricMean']]) {
      const key = columns[index + offset].key;
      assert.equal(key, type + '_percentile_' + suffix);
      assert.equal(model.isBoxColumnVisible(settings, key), false);
      assert.equal(model.isBoxColumnVisible(model.createBoxColumnSettings(), key), false);
      settings.visibility[key] = true;
      assert.equal(model.isBoxColumnVisible(model.normalizeBoxColumnSettings(settings), key), true);
    }
  }
});

test('進化先別に有効レベルを集計し、平均ごとの最良値でソートする', () => {
  const average = columns.find(c => c.key === 'energy_percentile_average');
  const geometric = columns.find(c => c.key === 'energy_percentile_geometricMean');
  const row = { evaluateResult: {
    max: { A: {}, B: {}, best: {} },
    30: { A: { energy: { score: 1 } }, B: { energy: { score: 0.6 } } },
    50: { A: { energy: { score: 0 } } },
    60: { A: { energy: { score: 0.25 } }, B: { energy: { score: 0.6 } } },
  } };
  for (const column of [average, geometric]) {
    assert.equal(column.convert({}), undefined);
  }
  assert.equal(average.convert(row), 0.625);
  assert.equal(geometric.convert(row), 0.6);
  assert.equal(geometric.average(row).byName.A.score, 0.5);
  row.evaluateResult[30].A.energy = { score: 0, pureMint: { score: 1 } };
  row.evaluateResult[60].A.energy.pureMint = { score: 0.81 };
  assert.equal(geometric.average(row).byName.A.score, 0);
  assert.equal(geometric.convert(row), 0.9);
});

test('アメブ集計は同じ個体の全行に反映し、対象の通常個体だけを一度ずつ数える', () => {
  const summarySource = source.statements.filter(node =>
    (ts.isVariableStatement(node) && node.declarationList.declarations[0].name.getText(source) === 'candyBoostSummary') ||
    (ts.isFunctionDeclaration(node) && node.name?.text === 'setCandyBoostTarget')
  ).map(node => node.getText(source)).join('\n');
  const row = (index, useMint = false) => ({
    box: { index, useMint }, base: { candyName: 'A' }, boostCandyNum: 10, boostCandyShard: 100,
  });
  const simulatedPokemonList = ref([row(0, true), row(0), row(0), row(1), row(2)]);
  const config = { pokemonList: { candyBoostIncludeNormal: false }, candy: { bag: { A: 12 } } };
  const { summary, setTarget } = vm.runInNewContext(
    ts.transpileModule(summarySource, { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText +
      '\n({ summary: candyBoostSummary, setTarget: setCandyBoostTarget })',
    { computed, config, simulatedPokemonList, PokemonBox: { setCandyBoostTarget() {} } },
  );
  assert.equal(summary.value.candy, 0);
  setTarget(0, true);
  assert.ok(simulatedPokemonList.value.slice(0, 3).every(row => row.box.candyBoostTarget));
  assert.equal(summary.value.candy, 10);
  setTarget(1, true);
  assert.deepEqual(plain(summary.value), { shard: 200, candy: 20, shortage: 8, s: 3, m: 1, l: 1 });
  setTarget(0, false);
  assert.equal(summary.value.shortage, 0);
  assert.equal(summary.value.shard, 100);
});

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

test('ボックス情報は独立した7項目で、どれか1つでも選ぶと1列として表示・固定できる', () => {
  const settings = model.createBoxColumnSettings();
  assert.deepEqual(
    Array.from(model.boxInfoFields, (c) => c.name),
    ['No', '名前', 'Lv', 'メモ', '食材構成', 'サブスキル', '性格'],
  );
  assert.equal(model.isBoxColumnVisible(settings, 'boxInfo'), false);
  const ordered = model.orderBoxColumns(columns, settings);
  assert.equal(ordered.filter((c) => c.key === 'boxInfo').length, 1);
  settings.fixedThrough = 'boxInfo';
  for (const { key, field } of model.boxInfoFields) {
    const original = model.isBoxColumnVisible(settings, field);
    settings.visibility[key] = true;
    assert.equal(model.isBoxColumnVisible(settings, 'boxInfo'), true);
    assert.equal(model.countFixedBoxColumns(ordered, settings), 3);
    assert.equal(model.isBoxColumnVisible(settings, field), original);
    settings.visibility[key] = false;
    assert.equal(model.isBoxColumnVisible(settings, 'boxInfo'), false);
  }
});

test('ボックス情報の一括切り替えは通常列と独立し、同時表示を保存できる', () => {
  const settings = model.createBoxColumnSettings();
  for (const enabled of [true, false]) {
    model.setBoxColumnGroupVisible(settings, 'boxInfo', enabled, columns);
    for (const { key } of model.boxInfoFields)
      assert.equal(model.isBoxColumnVisible(settings, key), enabled);
    assert.equal(model.isBoxColumnVisible(settings, 'name'), true);
    assert.equal(model.isBoxColumnVisible(settings, 'memo'), true);
    assert.deepEqual(plain(model.normalizeBoxColumnSettings(plain(settings))), plain(settings));
  }
  settings.visibility['boxInfo.name'] = true;
  model.setBoxColumnGroupVisible(settings, 'name', false, columns);
  assert.equal(model.isBoxColumnVisible(settings, 'boxInfo.name'), true);
  assert.equal(model.isBoxColumnVisible(settings, 'name'), false);
});

test('旧1列設定の表示内容・並び順・固定範囲を引き継ぎ、通常列と重複させない', () => {
  const old = model.createBoxColumnSettings();
  old.groupOrder = old.groupOrder.filter((id) => id !== 'boxInfo');
  delete old.groupVisibility.boxInfo;
  old.fixedThrough = 'subSkill';
  old.visibility.natureName = false;
  const settings = model.normalizeBoxColumnSettings({ ...old, combineBoxInfo: true });
  assert.equal(settings.fixedThrough, 'boxInfo');
  assert.equal(settings.groupOrder.indexOf('boxInfo'), old.groupOrder.indexOf('name'));
  assert.equal(model.isBoxColumnVisible(settings, 'lv'), true);
  assert.equal(model.isBoxColumnVisible(settings, 'boxInfo.lv'), false);
  for (const { key, field } of model.boxInfoFields) {
    if (field === 'lv') continue;
    assert.equal(model.isBoxColumnVisible(settings, key), model.isBoxColumnVisible(old, field));
    assert.equal(model.isBoxColumnVisible(settings, field), false);
  }
  const separate = model.normalizeBoxColumnSettings({ ...old, combineBoxInfo: false });
  assert.equal(model.isBoxColumnVisible(separate, 'boxInfo'), false);
  assert.equal(model.isBoxColumnVisible(separate, 'name'), true);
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

test('アメブ集計対象は通常アメの直前に置き、旧プリセットの通常アメ表示を初回だけ引き継ぐ', () => {
  const index = columns.findIndex(column => column.key === 'normalCandyNum');
  assert.equal(columns[index - 1].key, 'candyBoostTarget');
  for (const visible of [true, false]) {
    const old = model.createBoxColumnSettings({ candy: !visible });
    delete old.visibility.candyBoostTarget;
    old.visibility.normalCandyNum = visible;
    const settings = model.normalizeBoxColumnSettings(old);
    assert.equal(model.isBoxColumnVisible(settings, 'candyBoostTarget'), visible);
    settings.visibility.normalCandyNum = !visible;
    assert.equal(model.normalizeBoxColumnSettings(settings).visibility.candyBoostTarget, visible);
  }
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
