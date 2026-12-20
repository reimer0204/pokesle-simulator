import { computed, onBeforeUnmount, ref, shallowRef, watch } from 'vue';
import Field from '../../data/field';
import defaults from '../../data/default-config';
import config from '../config';
import Version from '../version';
import PokemonBox from '../pokemon-box/pokemon-box';
import MultiWorker from '../multi-worker';
import TeamSimulator from './team-simulator?worker';
import { analyzeGroups, enumerateGroups, meals, type Analysis, type budgets } from './strength';
import { strengthCache } from './strength-report';
import type { PokemonBoxType } from '@/type';

export function useStrengthAnalysis() {
  const field = ref('ワカクサ本島EX');
  const ex = ref(config.simulation.fieldEx);
  const precision = ref<keyof typeof budgets>('標準');
  const limit = ref(30);
  const selected = ref([...meals]);
  const groups = computed(() => enumerateGroups(Field.map[field.value]));
  const count = computed(
    () => groups.value.reduce((n, g) => n + g.orders.length, 0) * selected.value.length,
  );
  const box: PokemonBoxType[] = PokemonBox.list.map(
    ({ original, ...p }: PokemonBoxType & { original: unknown }) => p,
  );
  const result = shallowRef<Analysis>();
  const running = ref(false);
  const status = ref('');
  const progress = ref(0);
  let worker: MultiWorker | undefined;
  let generation = 0;
  function stop() {
    generation++;
    worker?.reject();
    worker?.close();
    worker = undefined;
    running.value = false;
    status.value = '';
  }
  onBeforeUnmount(stop);

  const input = computed(() => {
    const settings = config.clone();
    const simulation = {
      ...settings.simulation,
      field: field.value,
      fieldEx: ex.value,
      berryList: [],
      fix: false,
      shardWeight: 0,
      sundayPrepare: false,
      eventBonusList: [],
      eventBonus: defaults.simulation.eventBonus,
    };
    const teamSimulation = {
      ...defaults.teamSimulation,
      scoreWeights: settings.teamSimulation.scoreWeights,
      dailyEnergy: settings.teamSimulation.dailyEnergy,
      nightCapPikachu: settings.teamSimulation.nightCapPikachu,
    };
    const options = {
      simulation,
      teamSimulation,
      sleepTime: settings.sleepTime,
      checkFreq: settings.checkFreq,
      selectEvaluate: settings.selectEvaluate,
      foodDefaultNum: {},
      candy: { bag: { s: 0, m: 0, l: 0 } },
    };
    const types = meals.filter((name) => selected.value.includes(name));
    const key = JSON.stringify([
      3,
      Version.HISTORY,
      Version.EVALUATE,
      options,
      box,
      types,
      precision.value,
      limit.value,
    ]);
    return { key, options, types };
  });
  watch(
    () => input.value.key,
    async (key) => {
      stop();
      result.value = undefined;
      const token = generation;
      try {
        const saved = await strengthCache(key);
        if (
          token === generation &&
          saved?.baseline?.length === count.value &&
          saved.focus &&
          saved.detailed
        ) {
          result.value = saved;
          status.value = '前回の分析結果を表示しています';
        }
      } catch {
        /* 保存できない環境でも分析は可能 */
      }
    },
    { immediate: true },
  );

  async function start() {
    if (running.value || !count.value || box.length < 5) return;
    const token = ++generation;
    const { key, options, types } = input.value;
    running.value = true;
    progress.value = 0;
    status.value = '個体性能を計算しています';
    const threads = Math.max(1, Math.min(config.workerNum, groups.value.length));
    try {
      const pool = (worker = new MultiWorker(TeamSimulator, threads));
      const analysis = await analyzeGroups(
        groups.value,
        precision.value,
        limit.value,
        async (batch, budget, label) => {
          const rows = [];
          for (const [i, cookingType] of types.entries()) {
            if (token !== generation) throw new Error('中止');
            status.value =
              label +
              '（' +
              batch.length +
              '組） ' +
              cookingType +
              ' ' +
              (i + 1) +
              ' / ' +
              types.length;
            progress.value = i / types.length;
            const parts = await pool.call(
              { set: (v: number) => (progress.value = (i + v) / types.length) },
              (id: number, n: number) => ({
                type: 'strength',
                groups: batch.filter((_, j) => j % n === id),
                budget,
                config: { ...options, simulation: { ...options.simulation, cookingType } },
                boxPokemonList: box,
                fixedPokemonList: [],
                targetPokemonList: [],
              }),
              null,
              Math.min(batch.length, threads),
            );
            rows.push(...parts.flat());
          }
          return rows;
        },
      );
      if (token !== generation) return;
      result.value = analysis;
      status.value = '分析完了';
      try {
        await strengthCache(key, analysis);
      } catch {
        if (token === generation) status.value = '分析完了（端末に保存できませんでした）';
      }
    } catch (error) {
      if (token === generation) status.value = String(error || '分析に失敗しました。');
    } finally {
      if (token === generation) {
        worker?.close();
        worker = undefined;
        running.value = false;
      }
    }
  }
  return {
    input,
    field,
    ex,
    precision,
    limit,
    selected,
    groups,
    count,
    box,
    result,
    running,
    status,
    progress,
    start,
    stop,
  };
}
