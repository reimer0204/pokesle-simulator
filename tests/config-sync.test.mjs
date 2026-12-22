import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import vm from 'node:vm';
import ts from 'typescript';

function loadModule(path, imports = {}, globals = {}) {
  const source = ts.transpileModule(readFileSync(new URL(path, import.meta.url), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const exports = {};
  vm.runInNewContext(source, {
    exports,
    require(name) {
      if (!(name in imports)) throw new Error(`Unexpected import: ${name}`);
      return imports[name];
    },
    ...globals,
  });
  return exports;
}

const sync = loadModule('../src/models/config-sync.ts');
const columnSettings = loadModule('../src/models/pokemon-box/box-column-settings.ts');
const presets = loadModule('../src/models/pokemon-box/box-display-presets.ts', {
  './box-column-settings': columnSettings,
});
const mergeObject = loadModule('../src/models/utils/merge-object.js').default;
const plain = (value) => JSON.parse(JSON.stringify(value));

function defaultSettings() {
  return {
    v: 20261222,
    sleepTime: 8.5,
    checkFreq: 10,
    workerNum: 4,
    initSetting: false,
    version: {
      history: 1,
      evaluateTable: 3,
      evaluateTableSleepTime: 8.5,
      evaluateTableCheckFreq: 10,
    },
    pokemonBox: {
      gs: { url: '', sheet: 'シート1', autoExport: true, syncConfig: true },
      tsv: { name: 1 },
    },
    pokemonList: {
      displayPresets: presets.createDefaultBoxDisplayPresets(),
      pageUnit: 50,
      subSkillShort: 1,
      memo: false,
      cleaning: { shinyLock: true, mintCalculation: 0 },
    },
    sortableTable: { test: { sort: [] } },
    pokemonEdit: { selectDisplayMode: 'graph' },
    simulation: { fixSkillSeed: 0, cookingSettings: { カレー: { lv: 1 } } },
    teamSimulation: {
      scoreWeights: { energy: 1, cooking: 1, shard: 0.2, candy: 200 },
      searchPrecision: 'standard',
      refineCooking: true,
      showFoodBagPhoneCapture: false,
      result: { detail: false },
      maxRankAll: 15,
      require: { dayHelpRate: 0, nightHelpRate: 0 },
    },
    selectEvaluate: { ruleList: [], silverSeed: {} },
    tmpEvaluate: { workerNum: 2, ruleList: [] },
    candy: { shard: null, bag: { s: 0 } },
    summary: { checklist: { pokemonCondition: { selectLv: 'max' } } },
  };
}

test('端末と同期設定で旧かけら単価だけを20%に移行し、移行後の割合を維持する', () => {
  for (const [v, value, expected] of [[20261123, 0, 0.2], [20261123, 1, 0.2], [20261123, 20, 0.2],
    [20261222, 0, 0], [20261222, 0.5, 0.5], [20261222, 1, 1]]) {
    const saved = defaultSettings();
    saved.v = v;
    saved.teamSimulation.scoreWeights = { energy: 0.8, cooking: 0.5, shard: value, candy: 150 };
    const { default: config } = configModule(saved);
    for (const next of [config, configModule().prepareSyncedConfig(saved)]) {
      assert.deepEqual(plain(next.teamSimulation.scoreWeights), { ...saved.teamSimulation.scoreWeights, shard: expected });
      assert.equal(next.v, 20261222);
    }
  }
});

test('旧探索精度を端末と同期設定で高精度に移行し、料理の再検討の保存値を維持する', () => {
  const saved = defaultSettings();
  saved.teamSimulation.searchPrecision = 'highest';
  saved.teamSimulation.refineCooking = false;
  const { default: config } = configModule(saved);
  const { prepareSyncedConfig } = configModule();
  for (const settings of [config, prepareSyncedConfig(saved)]) {
    assert.equal(settings.teamSimulation.searchPrecision, 'high');
    assert.equal(settings.teamSimulation.refineCooking, false);
  }
});

function configModule(saved = null, syncModule = sync) {
  return loadModule(
    '../src/models/config.ts',
    {
      vue: { reactive: (value) => value, watchEffect() {} },
      './pokemon-box/box-display-presets': loadModule(
        '../src/models/pokemon-box/box-display-presets.ts',
        { './box-column-settings': columnSettings },
      ),
      '../data/default-config': { default: defaultSettings() },
      './utils/merge-object': { default: mergeObject },
      './config-sync': syncModule,
      '@/data/sub-skill': { default: { list: [] } },
      './evaluate-setting': { migrateEvaluateConfig() {} },
      './field-setting': { migrateFieldSettings() {} },
      './pokemon-target': {
        migrateCheckListPokemonCondition() {},
        migratePokemonTargetFriendPoint() {},
        needsCheckListPokemonConditionMigration: () => false,
      },
    },
    { localStorage: { getItem: () => JSON.stringify(saved), setItem() {} } },
  );
}

test('廃止したEXメインきのみを端末の読み込み時と同期設定の検証前に除去する', () => {
  const saved = defaultSettings();
  saved.simulation.fieldExMainBerry = null;
  saved.simulation.cookingSettings.カレー.lv = 10;
  const { default: config, prepareSyncedConfig } = configModule(saved, {
    ...sync,
    validateSyncConfig(value, defaults) {
      assert.ok(!Object.hasOwn(value.simulation, 'fieldExMainBerry'));
      return sync.validateSyncConfig(value, defaults);
    },
  });
  assert.equal(config.simulation.cookingSettings.カレー.lv, 10);
  assert.ok(!Object.hasOwn(sync.getSyncConfig(config).simulation, 'fieldExMainBerry'));
  saved.simulation.cookingSettings.カレー.lv = 20;
  for (const berry of [null, '', 'オレンのみ']) {
    saved.simulation.fieldExMainBerry = berry;
    const next = prepareSyncedConfig(sync.readConfigRows(sync.createConfigRows(saved)));
    assert.equal(next.simulation.cookingSettings.カレー.lv, 20);
    assert.ok(!Object.hasOwn(next.simulation, 'fieldExMainBerry'));
  }
});

test('50,000文字超の日本語・絵文字を分割し、行順が変わっても完全に復元する', () => {
  const value = defaultSettings();
  value.selectEvaluate.ruleList = [{ memo: '日本語😀=123'.repeat(12000) }];
  const rows = sync.createConfigRows(value);
  assert.ok(rows.length > 3);
  assert.ok(rows.every((row) => row.length === 21 && row[1].length <= 20005));
  assert.deepEqual(
    plain(sync.readConfigRows([...rows].reverse())),
    plain(sync.getSyncConfig(value)),
  );
});

test('端末設定を送信せず、更新履歴と整理条件は送信する', () => {
  const data = sync.getSyncConfig(defaultSettings());
  assert.equal(data.workerNum, undefined);
  assert.equal(data.tmpEvaluate.workerNum, undefined);
  assert.equal(data.pokemonBox.gs, undefined);
  assert.deepEqual(plain(data.version), { history: 1 });
  assert.deepEqual(plain(data.pokemonList), { cleaning: { shinyLock: true, mintCalculation: 0 } });
  for (const key of ['initSetting', 'sortableTable', 'pokemonEdit'])
    assert.equal(data[key], undefined);
  assert.equal(data.teamSimulation.result, undefined);
  assert.equal(data.teamSimulation.showFoodBagPhoneCapture, undefined);
});

test('欠落・重複・改変・未知の形式を拒否し、設定行のない旧データは許可する', () => {
  const rows = sync.createConfigRows(defaultSettings());
  assert.equal(sync.readConfigRows([['ピカチュウ', 20]]), null);
  assert.throws(() => sync.readConfigRows(rows.slice(0, 1)));
  assert.throws(() => sync.readConfigRows([...rows, rows[1]]));
  const changed = plain(rows);
  changed[1][1] += 'x';
  assert.throws(() => sync.readConfigRows(changed));
  const unknown = plain(rows);
  unknown[0][1] = JSON.stringify({ ...JSON.parse(unknown[0][1]), format: 2 });
  assert.throws(() => sync.readConfigRows(unknown));
});

test('受信時にも端末値を保護し、厳選条件変更時だけテーブルを無効化する', () => {
  const { default: config, prepareSyncedConfig } = configModule();
  const remote = defaultSettings();
  remote.workerNum = 64;
  remote.tmpEvaluate.workerNum = 64;
  remote.pokemonBox.gs.url = 'https://other.invalid';
  remote.pokemonBox.gs.syncConfig = false;
  remote.pokemonList.pageUnit = 999;
  remote.pokemonList.subSkillShort = 2;
  remote.pokemonList.cleaning.mintCalculation = 2;
  remote.version.history = 999;
  remote.version.evaluateTable = 999;
  remote.candy.bag.s = 30;
  const next = prepareSyncedConfig(remote);
  assert.equal(next.workerNum, 4);
  assert.equal(next.tmpEvaluate.workerNum, 2);
  assert.deepEqual(plain(next.pokemonBox.gs), plain(config.pokemonBox.gs));
  assert.equal(next.pokemonList.pageUnit, 50);
  assert.equal(next.pokemonList.subSkillShort, 1);
  assert.equal(next.pokemonList.cleaning.mintCalculation, 2);
  assert.equal(next.version.history, 999);
  assert.equal(next.version.evaluateTable, 3);
  assert.equal(next.candy.bag.s, 30);
  remote.selectEvaluate.ruleList = [{ test: true }];
  assert.equal(prepareSyncedConfig(remote).version.evaluateTable, null);
  assert.equal(config.version.evaluateTable, 3);
  remote.workerNum = '不正でも同期対象外';
  assert.doesNotThrow(() => prepareSyncedConfig(remote));
  remote.sleepTime = '不正な値';
  assert.throws(() => prepareSyncedConfig(remote));
  remote.sleepTime = 8.5;
  remote.v++;
  assert.throws(() => prepareSyncedConfig(remote));
});

test('基準レベルの数値・maxと、数値入力の空欄を分割保存から取り込める', () => {
  const { prepareSyncedConfig } = configModule();
  const remote = defaultSettings();
  remote.summary.checklist.pokemonCondition.selectLv = 60;
  remote.sleepTime = null;
  remote.candy.bag.s = null;
  remote.candy.shard = 1234;
  remote.simulation.cookingSettings.カレー.lv = null;
  const restored = sync.readConfigRows(sync.createConfigRows(remote));
  const next = prepareSyncedConfig(restored);
  assert.equal(next.summary.checklist.pokemonCondition.selectLv, 60);
  assert.equal(next.sleepTime, null);
  assert.equal(next.candy.bag.s, null);
  assert.equal(next.candy.shard, 1234);
  assert.equal(next.simulation.cookingSettings.カレー.lv, null);
  for (const level of ['max', 'average', 'geometricMean']) {
    remote.summary.checklist.pokemonCondition.selectLv = level;
    assert.equal(prepareSyncedConfig(remote).summary.checklist.pokemonCondition.selectLv, level);
  }
});

test('不正な型や構造を拒否し、問題の項目をエラーに含める', () => {
  const { prepareSyncedConfig } = configModule();
  const remote = defaultSettings();
  remote.summary.checklist.pokemonCondition.selectLv = '不正な値';
  assert.throws(
    () => prepareSyncedConfig(remote),
    /summary\.checklist\.pokemonCondition\.selectLv/,
  );
  remote.summary.checklist.pokemonCondition.selectLv = 60;
  remote.candy.bag.s = '不正な値';
  assert.throws(() => prepareSyncedConfig(remote), /candy\.bag\.s/);
  remote.candy.bag.s = 30;
  remote.selectEvaluate.ruleList = null;
  assert.throws(() => prepareSyncedConfig(remote), /selectEvaluate\.ruleList/);
  assert.throws(() => sync.validateSyncConfig({ enabled: null }, { enabled: true }), /enabled/);
  assert.throws(() => sync.validateSyncConfig({ count: Infinity }, { count: 0 }), /count/);
  assert.throws(
    () => sync.validateSyncConfig(JSON.parse('{"nested":{"__proto__":{}}}'), {}),
    /nested\.__proto__/,
  );
  assert.throws(
    () => sync.validateSyncConfig({ candy: { shard: [] } }, { candy: { shard: null } }),
    /candy\.shard/,
  );
});

test('旧フォームの文字列数値・空欄を正規化し、受信元データと端末固有値は変更しない', () => {
  const { default: config, prepareSyncedConfig } = configModule();
  const remote = defaultSettings();
  remote.teamSimulation.require.dayHelpRate = '150';
  remote.teamSimulation.require.nightHelpRate = '';
  remote.summary.checklist.pokemonCondition.selectLv = '60';
  remote.candy.bag.s = ' 30 ';
  remote.candy.shard = '1e3';
  remote.workerNum = '64';
  const restored = sync.readConfigRows(sync.createConfigRows(remote));
  const next = prepareSyncedConfig(restored);
  assert.equal(next.teamSimulation.require.dayHelpRate, 150);
  assert.equal(next.teamSimulation.require.nightHelpRate, null);
  assert.equal(next.summary.checklist.pokemonCondition.selectLv, 60);
  assert.equal(next.candy.bag.s, 30);
  assert.equal(next.candy.shard, 1000);
  assert.equal(next.workerNum, config.workerNum);
  assert.equal(restored.teamSimulation.require.dayHelpRate, '150');
  assert.equal(config.teamSimulation.require.dayHelpRate, 0);
  for (const invalid of ['12abc', 'Infinity', '0xff', '1e999', {}, true]) {
    remote.teamSimulation.require.dayHelpRate = invalid;
    assert.throws(() => prepareSyncedConfig(remote), /teamSimulation\.require\.dayHelpRate/);
  }
});

function boxModule() {
  const { default: config, prepareSyncedConfig } = configModule();
  config.pokemonBox.gs.url = 'https://example.invalid';
  const requests = [];
  const alerts = [];
  const watchers = [];
  const timers = [];
  const state = { rows: [], accept: true };
  const { default: box } = loadModule(
    '../src/models/pokemon-box/pokemon-box.js',
    {
      vue: {
        reactive: (value) => value,
        watch: (getter, callback) => watchers.push({ getter, callback }),
      },
      '../../data/food_and_cooking': { Food: { map: {} }, Cooking: {} },
      '../../data/nature': { default: {} },
      '../../data/pokemon': { default: { map: { ピカチュウ: { kaihou: true } } } },
      '../../data/sub-skill': { default: {} },
      '../config.ts': { default: config, prepareSyncedConfig },
      '../config-sync': sync,
      './evaluate-result-cache': {},
      '../promise-locker': {
        PromiseLocker: class {
          async wait(fn) {
            return fn();
          }
        },
      },
    },
    {
      ref: (value) => ({ value }),
      localStorage: { getItem: key => state[key] ?? null, setItem(key, value) { state[key] = value; } },
      FormData,
      setTimeout: (fn) => {
        timers.push(fn);
        return timers.length;
      },
      clearTimeout() {},
      console: { error() {} },
      alert: (value) => alerts.push(value),
      confirm: () => state.accept,
      fetch: async (url, options) => {
        requests.push({ url, options });
        return { ok: true, json: async () => (options ? true : plain(state.rows)) };
      },
    },
  );
  return { config, box, state, requests, alerts, watchers, timers };
}

test('一覧と設定を同じ21列のデータとして送信し、無効時は既存の設定行を保持する', async () => {
  const { config, box, state, requests } = boxModule();
  await box.exportGoogleSpreadsheet();
  const payload = JSON.parse(requests[0].options.body.get('json'));
  assert.ok(payload.pokemonList.every((row) => row.length === 21));
  assert.ok(sync.readConfigRows(payload.pokemonList));
  state.rows = payload.pokemonList;
  config.pokemonBox.gs.syncConfig = false;
  config.candy.bag.s = 100;
  await box.exportGoogleSpreadsheet();
  assert.equal(requests[1].options, undefined);
  const preserved = JSON.parse(requests[2].options.body.get('json'));
  assert.deepEqual(preserved.pokemonList.slice(1), payload.pokemonList.slice(1));
});

test('アメブ集計対象はTSV・個体別保存・シート連携で保持し、旧行は未選択', async () => {
  const { config, box, state, requests } = boxModule();
  config.pokemonBox.gs.autoExport = false;
  config.pokemonBox.tsv = {
    name: 1, lv: 2, nature: 3, subSkillList: [7, 8, 9, 10, 11], foodList: [4, 5, 6], candyBoostTarget: 20,
  };
  const row = 'ピカチュウ\t20\tすなお';
  box.import([row, row + '\t'.repeat(17) + '1', row + '\t'.repeat(17) + '0'].join('\n'));
  const flags = () => Array.from(box.list, pokemon => pokemon.candyBoostTarget);
  assert.deepEqual(flags(), [false, true, false]);
  box.setCandyBoostTarget(0, true);
  box.setCandyBoostTarget(1, false);
  box.load();
  assert.deepEqual(flags(), [true, false, false]);
  const popup = readFileSync(new URL('../src/components/pokemon-box-tsv-popup.vue', import.meta.url), 'utf8');
  const exportText = {};
  vm.runInNewContext(popup.slice(popup.indexOf('function exportList'), popup.indexOf('function importList')) + 'exportList()', {
    config, PokemonBox: box, Pokemon: { map: {} }, exportText,
  });
  box.import(exportText.value);
  assert.deepEqual(flags(), [true, false, false]);
  await box.exportGoogleSpreadsheet();
  state.rows = JSON.parse(requests[0].options.body.get('json')).pokemonList;
  assert.ok(state.rows.every(row => row.length === 21));
  assert.equal(state.rows[1][20], 1);
  state.rows[3].pop();
  box._list = [];
  assert.equal(await box.importGoogleSpreadsheet(), true);
  assert.deepEqual(flags(), [true, false, false]);
});

test('取り込みは確認後だけ反映し、再送信せず、旧データ・無効時は設定を保持する', async () => {
  const { config, box, state, requests } = boxModule();
  const remote = defaultSettings();
  remote.candy.bag.s = 30;
  remote.teamSimulation.require.dayHelpRate = '150';
  const pokemonRow = ['ピカチュウ', 20, '', 1, '', '', '', '', '', '', '', '', 'がんばりや'];
  state.rows = [[new Date().toISOString()], pokemonRow, ...sync.createConfigRows(remote)];
  state.accept = false;
  await box.importGoogleSpreadsheet();
  assert.equal(config.candy.bag.s, 0);
  state.accept = true;
  assert.equal(await box.importGoogleSpreadsheet(), true);
  assert.equal(config.candy.bag.s, 30);
  assert.equal(config.teamSimulation.require.dayHelpRate, 150);
  assert.equal(box.list.length, 1);
  assert.ok(requests.every((request) => !request.options));
  config.candy.bag.s = 99;
  state.rows = state.rows.slice(0, 2);
  await box.importGoogleSpreadsheet();
  assert.equal(config.candy.bag.s, 99);
  config.pokemonBox.gs.syncConfig = false;
  state.rows.push(['__config_meta__', '壊れた設定']);
  await box.importGoogleSpreadsheet();
  assert.equal(config.candy.bag.s, 99);
});

test('壊れた設定ではポケモンも設定も変更せず、自動取得は更新日時を比較する', async () => {
  const { config, box, state, alerts } = boxModule();
  box._time = new Date('2026-01-01');
  state.rows = [['2025-01-01'], ['__config_meta__', '壊れた設定']];
  await box.importGoogleSpreadsheet(true);
  assert.equal(alerts.length, 0);
  state.rows[0][0] = '2027-01-01';
  await box.importGoogleSpreadsheet(true);
  assert.equal(alerts.length, 1);
  assert.equal(config.candy.bag.s, 0);
  assert.equal(box._time.toISOString(), '2026-01-01T00:00:00.000Z');
});

test('設定変更を遅延送信し、同期無効・自動送信無効・取り込み中は送信しない', async () => {
  const { config, box, watchers, timers, requests } = boxModule();
  watchers[0].callback();
  assert.equal(timers.length, 1);
  config.pokemonBox.gs.syncConfig = false;
  timers[0]();
  assert.equal(requests.length, 0);
  watchers[0].callback();
  assert.equal(timers.length, 1);
  config.pokemonBox.gs.syncConfig = true;
  config.pokemonBox.gs.autoExport = false;
  watchers[0].callback();
  assert.equal(timers.length, 1);
  config.pokemonBox.gs.autoExport = true;
  box.importingSpreadsheet = true;
  watchers[0].callback();
  assert.equal(timers.length, 1);
});

test('表示プリセット一覧・選択ID・ボックス情報と通常列の表示設定は同期で送信も上書きもしない', () => {
  const { default: config, prepareSyncedConfig } = configModule();
  const columns = config.pokemonList.displayPresets.list[0].settings.columns;
  columns.visibility['boxInfo.index'] = true;
  columns.visibility['boxInfo.name'] = true;
  columns.visibility.name = false;
  columns.actions.edit = false;
  columns.groupVisibility.candy = true;
  presets.addBoxDisplayPreset(config.pokemonList.displayPresets, '端末用');
  const local = plain(config.pokemonList.displayPresets);
  const remote = defaultSettings();
  remote.pokemonList.displayPresets.selectedId = 'candyBoost';
  remote.pokemonList.displayPresets.list[1].settings.columns.visibility['boxInfo.memo'] = true;
  assert.equal(sync.getSyncConfig(config).pokemonList.displayPresets, undefined);
  const imported = prepareSyncedConfig(remote);
  assert.deepEqual(plain(imported.pokemonList.displayPresets), local);
});
