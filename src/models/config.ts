import { reactive, watchEffect } from 'vue';
import defaultConfig from '../data/default-config';
import mergeObject from './utils/merge-object';
import { getSyncConfig, validateSyncConfig } from './config-sync';
import SubSkill from '@/data/sub-skill';
import { migrateEvaluateConfig } from './evaluate-setting';
import { migrateFieldSettings } from './field-setting';
import { normalizeBoxDisplayPresets } from './pokemon-box/box-display-presets';
import {
  migrateCheckListPokemonCondition,
  migratePokemonTargetFriendPoint,
  needsCheckListPokemonConditionMigration,
} from './pokemon-target';

const EVALUATE_SETTING_MIGRATION_VERSION = 20260919;
const CHECK_LIST_POKEMON_TARGET_MIGRATION_VERSION = 20260928;

let config = reactive({
  ...JSON.parse(JSON.stringify(defaultConfig)),
  clone() {
    return JSON.parse(JSON.stringify(this));
  },
  save(newConfig) {
    if (newConfig) {
      mergeObject(this, newConfig);
    }

    try {
      localStorage.setItem(
        'config',
        JSON.stringify({
          ...this,
        }),
      );
    } catch (e) {
      // ignore
    }
  },
});

function migrateConfig(cookieConfig: any) {
  const savedConfigVersion = Number(cookieConfig.v) || 0;
  const weights = cookieConfig.teamSimulation?.scoreWeights;
  if (weights && typeof weights === 'object') {
    // 旧単価の0や1も新しい割合とは区別して移行する。
    if (savedConfigVersion < 20261222) {
      weights.shard = defaultConfig.teamSimulation.scoreWeights.shard;
    } else if (Number.isFinite(weights.shard)) {
      weights.shard = Math.min(1, Math.max(0, weights.shard));
    }
  }
  if (cookieConfig.teamSimulation?.searchPrecision === 'highest') {
    cookieConfig.teamSimulation.searchPrecision = 'high';
  }
  // 廃止したEXメインきのみは、現行版で保存し直した設定にも残っている。
  delete cookieConfig.simulation?.fieldExMainBerry;
  migrateFieldSettings(cookieConfig);
  if (cookieConfig.selectEvaluate?.silverSeedUse != null) {
    cookieConfig.selectEvaluate.silverSeed = Object.fromEntries(
      SubSkill.list
        .filter((x) => x.next != null)
        .map((x) => [x.name, cookieConfig.selectEvaluate.silverSeedUse]),
    );
  }
  if (cookieConfig.pokemonList?.cleaning?.mintCalculation == null) {
    cookieConfig.pokemonList ??= {};
    cookieConfig.pokemonList.cleaning ??= {};
    cookieConfig.pokemonList.cleaning.mintCalculation = cookieConfig.pokemonList.cleaning.useMint
      ? 2
      : 0;
  }
  cookieConfig.pokemonList ??= {};
  if (typeof cookieConfig.pokemonList.subSkillShort === 'boolean') {
    cookieConfig.pokemonList.subSkillShort = Number(cookieConfig.pokemonList.subSkillShort);
  }
  cookieConfig.pokemonList.displayPresets = normalizeBoxDisplayPresets(
    cookieConfig.pokemonList.displayPresets,
    cookieConfig,
  );
  if (savedConfigVersion < EVALUATE_SETTING_MIGRATION_VERSION) {
    migrateEvaluateConfig(cookieConfig.selectEvaluate);
    migrateEvaluateConfig(cookieConfig.tmpEvaluate);
  }
  migratePokemonTargetFriendPoint(cookieConfig.selectEvaluate?.ruleList);
  migratePokemonTargetFriendPoint(cookieConfig.tmpEvaluate?.ruleList);
  if (
    savedConfigVersion < CHECK_LIST_POKEMON_TARGET_MIGRATION_VERSION ||
    needsCheckListPokemonConditionMigration(cookieConfig.summary?.checklist)
  ) {
    migrateCheckListPokemonCondition(cookieConfig.summary?.checklist);
  }
  cookieConfig.v = Math.max(savedConfigVersion, defaultConfig.v);
  if (typeof cookieConfig.simulation?.fixSkillSeed === 'boolean') {
    cookieConfig.simulation.fixSkillSeed = Number(cookieConfig.simulation.fixSkillSeed);
  }
  return cookieConfig;
}

export function prepareSyncedConfig(value: any) {
  if (value.v > defaultConfig.v)
    throw new Error('新しいバージョンの設定です。アプリを更新してください。');
  const incoming = getSyncConfig(migrateConfig(getSyncConfig(value)));
  validateSyncConfig(incoming, {
    ...defaultConfig,
    simulation: { ...defaultConfig.simulation, fixSkillSeed: 0 },
  });
  const next = config.clone();
  mergeObject(next, incoming);
  if (
    next.sleepTime !== config.sleepTime ||
    next.checkFreq !== config.checkFreq ||
    JSON.stringify(next.selectEvaluate) !== JSON.stringify(config.selectEvaluate)
  ) {
    // テーブル本体は端末のIndexedDBにあるため、条件変更時は再生成が必要。
    next.version.evaluateTable = null;
  }
  return next;
}

try {
  const cookieConfig = JSON.parse(localStorage.getItem('config'));
  mergeObject(config, migrateConfig(cookieConfig));
} catch (e) {
  // NOP
}

watchEffect(() => {
  config.save();
});

export default config;
