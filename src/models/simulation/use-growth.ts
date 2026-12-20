import { computed, onBeforeUnmount, ref, shallowRef, watch } from 'vue';
import Pokemon from '../../data/pokemon';
import Exp from '../../data/exp';
import Nature from '../../data/nature';
import config from '../config';
import PokemonBox from '../pokemon-box/pokemon-box';
import MultiWorker from '../multi-worker';
import ProgressCounter from '../progress-counter';
import BoxWorker from '../pokemon-box/pokemon-box-worker?worker';
import TeamWorker from './team-simulator?worker';
import EvaluateTable from './evaluate-table';
import { growthConditions, growthReport } from './growth';
import type { Analysis } from './strength';
import type { PokemonBoxType, SimulatedPokemon } from '@/type';

export type GrowthProps = {
  box: PokemonBoxType[];
  analysis: Analysis;
  options: { simulation: object };
};
type Candidate = { p: PokemonBoxType; rating: number | null; hit: boolean; after: string[] };

function evolution(p: PokemonBoxType, name: string, lv: number) {
  let target = Pokemon.map[name];
  while (target.name !== p.name && target.evolve.before && (target.evolve.lv ?? 0) > lv) {
    target = Pokemon.map[target.evolve.before];
  }
  const skillLv =
    p.skillLv == null
      ? undefined
      : Math.min(
          target.skill.effect.length,
          p.skillLv + target.evolveLv - Pokemon.map[p.name].evolveLv,
        );
  return { ...p, name: target.name, lv, skillLv };
}

function costs(p: PokemonBoxType, plan: PokemonBoxType) {
  const base = Pokemon.map[plan.name];
  const evolutionCandy = base.evolveCandyMap[p.name] ?? 0;
  const held = config.candy.bag[base.candyName] ?? 0;
  const info = Exp.calcRequireInfo({ ...p, training: plan.lv }, Nature.map[p.nature], config);
  const boost = Number(info.boostCandyNum),
    shard = Number(info.boostCandyShard);
  return {
    boost,
    shard,
    evolutionCandy,
    held,
    normal: Number(info.normalCandyNum),
    shortage: Math.max(0, boost + evolutionCandy - held),
  };
}

type RecordRow = { plan: PokemonBoxType; report: ReturnType<typeof growthReport> };
export function useGrowth(props: GrowthProps) {
  const limit = ref(50),
    threshold = ref(95),
    checklist = ref(true),
    evolve = ref(true);
  const levels = ref([30, 50, 60]);
  const individual = ref(false);
  const candidates = shallowRef<Candidate[]>([]);
  const selected = ref<number[]>([]);
  const rated = ref(false);
  const busy = ref(false),
    message = ref(''),
    progress = ref(0);
  const results = shallowRef<RecordRow[]>([]);
  const sort = ref('育成価値');
  const attainable = ref(false);
  const targets = computed(() => candidates.value.filter(({ p }) => p.lv < limit.value));
  function applyFilter() {
    selected.value = targets.value
      .filter(
        (c) =>
          !rated.value || (c.rating ?? 0) * 100 >= threshold.value || (checklist.value && c.hit),
      )
      .map((c) => c.p.index);
  }
  watch([limit, threshold, checklist], applyFilter);
  const plans = computed(() => {
    const indexes = new Set(selected.value);
    return targets.value
      .filter(({ p }) => indexes.has(p.index))
      .flatMap(({ p, after }) => {
        const targets = new Set(levels.value);
        if (individual.value && p.training) targets.add(p.training);
        return [...targets]
          .filter((lv) => Number.isInteger(lv) && lv > p.lv && lv <= Exp.list.length)
          .flatMap((lv) => {
            const names = evolve.value && after.length ? after : [p.name];
            const byName = new Map<string, PokemonBoxType>();
            for (const name of names) {
              const plan = evolution(p, name, lv);
              byName.set(plan.name, plan);
            }
            return [...byName.values()];
          });
      });
  });
  watch(plans, () => {
    results.value = [];
  });
  const ranking = computed(() =>
    results.value
      .map(({ plan, report }) => {
        const p = props.box[plan.index];
        const cost = costs(p, plan);
        const efficiency = cost.boost > 0 ? (report.value * 100) / cost.boost : 0;
        const shardEfficiency = cost.shard > 0 ? (report.value * 100000) / cost.shard : 0;
        const weight =
          (
            {
              平均改善率: report.average,
              弱点改善率: report.weak,
              育成後採用率: report.trainedUsage,
              新規採用率: report.added,
              アメ100個あたり: efficiency,
              かけら10万個あたり: shardEfficiency,
            } as Record<string, number>
          )[sort.value] ?? report.value;
        return { plan, report, p, cost, efficiency, shardEfficiency, weight };
      })
      .filter((row) => !attainable.value || !row.cost.shortage)
      .sort((a, b) => b.weight - a.weight || a.cost.boost - b.cost.boost),
  );

  let pool: MultiWorker | undefined;
  let runId = 0;
  function stop() {
    runId++;
    pool?.reject();
    pool?.close();
    pool = undefined;
    busy.value = false;
    message.value = '';
  }
  onBeforeUnmount(stop);
  async function execute(task: (token: number) => Promise<void>) {
    if (busy.value) return;
    const token = ++runId;
    busy.value = true;
    progress.value = 0;
    try {
      await task(token);
    } catch (error) {
      if (token === runId) message.value = String(error || '育成候補の計算に失敗しました。');
    } finally {
      if (token === runId) {
        pool?.close();
        pool = undefined;
        busy.value = false;
      }
    }
  }

  function prepare() {
    return execute(async (token) => {
      message.value = '厳選度とチェックリストを確認しています';
      const settings = config.clone();
      settings.simulation.fix = false;
      settings.simulation.bagOverOperation = false;
      settings.checkListEnabled = true;
      const table = await EvaluateTable.load(settings);
      if (token !== runId) return;
      pool = new MultiWorker(BoxWorker, Math.min(settings.workerNum, props.box.length));
      const list: SimulatedPokemon[] = await PokemonBox.simulation(
        props.box,
        pool,
        table,
        settings,
        new ProgressCounter(),
        true,
        false,
      );
      if (token !== runId) return;
      candidates.value = list
        .map((p) => {
          const best = p.evaluateResult?.max?.best;
          return {
            p: props.box[p.box!.index],
            rating: best ? Math.max(best.energy.score, best.specialty.score) : null,
            hit: !!p.hitCheckList?.length,
            after: p.afterList,
          };
        })
        .sort((a, b) => a.p.index - b.p.index);
      rated.value = candidates.value.some((c) => c.rating != null);
      applyFilter();
      message.value = '';
    });
  }

  function compare() {
    return execute(async (token) => {
      const work = plans.value;
      if (!work.length) return;
      results.value = [];
      const conditions = growthConditions(props.analysis);
      const meals = [...new Set(conditions.map((c) => c.meal))].map((meal) => ({
        meal,
        rows: conditions.filter((c) => c.meal === meal),
      }));
      const ordered = meals.flatMap((m) => m.rows);
      const threads = Math.min(config.workerNum, work.length);
      pool = new MultiWorker(TeamWorker, threads);
      // 全候補の条件別スコアを保持せず、小分けで集計して解放する。
      for (let start = 0; start < work.length; start += threads * 4) {
        const batch = work.slice(start, start + threads * 4);
        const scores: Float64Array[][] = batch.map(() => []);
        for (const [i, { meal, rows }] of meals.entries()) {
          message.value =
            '育成比較 ' +
            (start + 1) +
            '～' +
            (start + batch.length) +
            ' / ' +
            work.length +
            '件　' +
            meal;
          const parts: Float64Array[][] = await pool.call(
            {
              set: (v: number) =>
                (progress.value = (start + (batch.length * (i + v)) / meals.length) / work.length),
            },
            (id: number, n: number) => ({
              type: 'growth',
              conditions: rows,
              plans: batch.slice(
                Math.floor((batch.length * id) / n),
                Math.floor((batch.length * (id + 1)) / n),
              ),
              config: {
                ...props.options,
                simulation: { ...props.options.simulation, cookingType: meal },
              },
              boxPokemonList: props.box,
              fixedPokemonList: [],
              targetPokemonList: [],
            }),
            null,
            Math.min(threads, batch.length),
          );
          if (token !== runId) return;
          parts.flat().forEach((s, j) => scores[j].push(s));
        }
        results.value = [
          ...results.value,
          ...batch.map((plan, j) => ({ plan, report: growthReport(scores[j], ordered) })),
        ];
      }
      message.value = '育成比較完了';
    });
  }
  return {
    busy,
    progress,
    message,
    stop,
    prepare,
    compare,
    limit,
    threshold,
    checklist,
    evolve,
    individual,
    levels,
    candidates,
    rated,
    targets,
    selected,
    applyFilter,
    plans,
    ranking,
    sort,
    attainable,
    results,
  };
}
