import PokemonSimulator from './pokemon-simulator';
import Pokemon from '../../data/pokemon';
import { calculateCandidateScore, teamShardRate } from './team-score';
import { getFieldSetting, getResearchShardRate } from '../field-setting';
import type { CookingType, PokemonBoxType, SimulatedPokemon } from '@/type';
import type { Group, Metrics, Row } from './strength';
import type { GrowthCondition } from './growth';

// 料理ごとに、個体の不一致・通常一致・先頭一致で変わるパラメータを一度だけ作る。
function profiles(config: any, box: PokemonBoxType[], recipes: CookingType[]) {
  const simulator = new PokemonSimulator(config, PokemonSimulator.MODE_ABOUT);
  const bonus = getFieldSetting(config).bonus;
  const rate = teamShardRate(
    config.teamSimulation.day, getResearchShardRate(config),
    config.simulation.eventBonus.research?.shard ?? 1, config.simulation.researchRankMax,
  );
  return box.flatMap((item) => {
    const berry = Pokemon.map[item.name].berry.name;
    const orders = [[], ['', berry], [berry]];
    const states = orders.map((berries) => {
      config.simulation.berryList = berries;
      return simulator.fromBox(item);
    });
    const variants = [states];
    const p = states[0];
    if (
      config.simulation.bagOverOperation &&
      (['きのみ', 'オール'].includes(p.base.specialty) ||
        p.subSkillNameList.includes('きのみの数S'))
    ) {
      variants.push(
        states.map((member) => ({
          ...member,
          bagOverOperation: true,
          bag: -100,
          foodRate: 0,
          skillRate: 0,
          ceilSkillRate: 0,
        })),
      );
    }
    return variants.map((variant) =>
      variant.map((member, state) => {
        config.simulation.berryList = orders[state];
        simulator.calcStatus(
          member,
          Number(member.subSkillNameList.includes('おてつだいボーナス')),
          Number(member.subSkillNameList.includes('げんき回復ボーナス')),
        );
        simulator.calcTeamHeal([member]);
        simulator.calcHelp(member, { boxPokemonList: box });
        const score = calculateCandidateScore(
          config.teamSimulation.scoreWeights,
          member.bEpD + member.skillEnergyPerDay,
          member.fEpD,
          bonus,
          member.shard,
          member.skillCandy,
          rate,
        );
        // チーム計算で個体の集計値が上書きされるため、候補選びの指標は分けて保存する。
        const ranks = [
          score,
          member.bEpD,
          member.skillEnergyPerDay,
          member.otherHeal,
          member.fEpD,
          ...recipes.map((recipe) =>
            recipe.foodList.reduce(
              (sum, f) => sum + Math.min(1, (member[f.name] ?? 0) / (3 * f.num)),
              0,
            ),
          ),
        ];
        return { member, berry, ranks, matching: state > 0 };
      }),
    );
  });
}

type Profile = ReturnType<typeof profiles>[number][number];
function stateOf(berry: string, berries: string[]) {
  return berry === berries[0] ? 2 : berries.includes(berry) ? 1 : 0;
}
type Evaluate = (team: number[], detail?: Metrics) => number;

function search(pool: Profile[], evaluate: Evaluate, budget: number) {
  const ranks = pool[0].ranks.map((_, k) =>
    pool
      .map((_, i) => i)
      .sort((a, b) => pool[b].ranks[k] - pool[a].ranks[k] || pool[b].ranks[0] - pool[a].ranks[0]),
  );
  const results: { ids: number[]; score: number }[] = [];
  const seen = new Set<string>();
  let best: (typeof results)[number] | undefined;
  function check(ids: number[]) {
    if (ids.length !== 5 || results.length >= budget) return;
    ids.sort((a, b) => a - b);
    const key = ids.join(',');
    if (seen.has(key)) return;
    seen.add(key);
    const score = evaluate(ids);
    if (!Number.isFinite(score)) return;
    const result = { ids, score };
    results.push(result);
    if (!best || score > best.score) best = result;
  }
  function fill(priority: number[]) {
    const ids: number[] = [];
    for (const i of priority) {
      const p = pool[i].member;
      if (ids.some((j) => pool[j].member.box!.index === p.box!.index)) continue;
      if (
        p.base.legend &&
        ids.some(
          (j) =>
            pool[j].member.base.legend &&
            !['ラティアス/ラティオス', 'ラティオス/ラティアス'].includes(
              p.base.name + '/' + pool[j].member.base.name,
            ),
        )
      )
        continue;
      ids.push(i);
      if (ids.length === 5) break;
    }
    check(ids);
  }
  // 総合、きのみ、スキル、回復、食材、レシピ別の初期編成。
  fill(ranks[0]);
  for (const rank of ranks.slice(1)) {
    fill([...rank.slice(0, rank === ranks[3] ? 1 : 3), ...ranks[0]]);
  }
  if (!best) {
    fill(
      ranks[0].filter(
        (i) =>
          !pool[i].member.base.legend ||
          ['ラティアス', 'ラティオス'].includes(pool[i].member.base.name),
      ),
    );
  }
  if (!best)
    throw new Error('編成可能な5匹がいません。伝説のポケモンの組み合わせを確認してください。');
  const initial = best.score;
  const alternatives = [
    ...new Set(ranks[0].slice(0, 8).concat(...ranks.map((r) => r.slice(0, 3)), ranks[0])),
  ];
  // 改善した編成を次の交代の起点にする。重点探索では2匹の同時交代も試す。
  for (let round = 0; round < 4 && results.length < budget; round++) {
    const start: (typeof results)[number] = best;
    if (round > 0) {
      for (const rank of ranks.slice(1)) {
        const pair = rank.filter((i) => !start.ids.includes(i)).slice(0, 2);
        for (let i = 0; i < 5; i++)
          check([...start.ids.filter((_, j) => j !== i && j !== (i + 1) % 5), ...pair]);
      }
    }
    // 大きなボックスでも1匹交代だけで予算を使い切らず、2匹交代へ進む。
    for (const i of round === 0 ? alternatives.slice(0, 14) : alternatives) {
      if (results.length >= budget) break;
      if (best.ids.includes(i)) continue;
      for (let j = 0; j < 5; j++) check(best.ids.map((id, k) => (k === j ? i : id)));
    }
    if (round && start === best) break;
  }
  const metrics = {} as Metrics;
  evaluate(best.ids, metrics);
  const members = (ids: number[]) => ids.map((i) => pool[i].member.box!.index);
  const threshold = best.score * 0.99;
  const candidates = new Set(
    results.filter((t) => t.score >= threshold).flatMap((t) => members(t.ids)),
  );
  // 育成比較で同じ個体・いつ育状態を復元する。別の編成も交代の起点に残す。
  const teams = [best];
  for (const t of results.sort((a, b) => b.score - a.score)) {
    if (teams.every((team) => team.ids.filter((i) => t.ids.includes(i)).length <= 3)) teams.push(t);
    if (teams.length === 3) break;
  }
  return {
    ...metrics,
    score: best.score,
    members: members(best.ids),
    teams,
    // 育成で進化して役割が変わっても、元の個体を含まない既知の編成を選べる。
    without: members(best.ids).map(
      (index) =>
        results.find((team) => team.ids.every((i) => pool[i].member.box!.index !== index))?.score ??
        -Infinity,
    ),
    candidates: [...candidates],
    matching: best.ids.filter((i) => pool[i].matching).length,
    uncertainty: (best.score - initial) / Math.max(1, best.score),
  };
}

export function analyzeStrength(
  config: any,
  box: PokemonBoxType[],
  groups: Group[],
  budget: number,
  recipes: CookingType[],
  target: SimulatedPokemon[],
  evaluate: Evaluate,
) {
  const data = profiles(config, box, recipes.filter((r) => r.foodNum > 0).slice(0, 3));
  const available = new Set(data.map((p) => p[0].berry));
  const cache = new Map<string, ReturnType<typeof search>>();
  const rows: Row[] = [];
  for (const [index, group] of groups.entries()) {
    for (const berries of group.orders) {
      config.simulation.berryList = berries;
      const key = berries.map((b) => (available.has(b) ? b : '')).join('/');
      let result = cache.get(key);
      if (!result) {
        const pool = data.map((states) => {
          const berry = states[0].berry;
          return states[stateOf(berry, berries)];
        });
        pool.forEach(({ member }, i) => (target[i] = member));
        result = search(pool, evaluate, budget);
        cache.set(key, result);
      }
      rows.push({ ...result, id: group.id, berries, meal: config.simulation.cookingType });
    }
    if (index % 5 === 0) postMessage({ status: 'progress', body: (index + 1) / groups.length });
  }
  return rows;
}

// 基準編成の各枠に育成対象を入れ、同じ仲間4匹で育成前も試す。
// 最初の探索で見逃した強い組み合わせを育成の効果として数えない。
export function compareGrowth(
  config: any,
  box: PokemonBoxType[],
  conditions: GrowthCondition[],
  plans: PokemonBoxType[],
  target: SimulatedPokemon[],
  evaluate: Evaluate,
) {
  const data = profiles(config, box, []);
  const byIndex = new Map<number, typeof data>();
  for (const states of data) {
    const index = states[0].member.box!.index;
    if (!byIndex.has(index)) byIndex.set(index, []);
    byIndex.get(index)!.push(states);
  }
  const ids = [0, 1, 2, 3, 4];
  // 条件間で同じ仲間・同じきのみ補正の組を再利用する。
  const contexts = conditions.map(({ berries, teams, without }) => ({
    berries,
    without,
    teams: teams.map((team) => ({
      ...team,
      states: team.ids.map((i) => stateOf(data[i][0].berry, berries)),
    })),
  }));
  return plans.map((plan, planIndex) => {
    const original = box[plan.index];
    const before = byIndex.get(plan.index)!;
    const after = profiles(config, [plan], []);
    const cache = new Map<string, number>();
    const scores = new Float64Array(conditions.length * 4);
    for (const [i, { berries, teams, without }] of contexts.entries()) {
      config.simulation.berryList = berries;
      const activeSlot = teams[0].ids.findIndex(
        (id) => data[id][0].member.box!.index === plan.index,
      );
      let fallback = activeSlot < 0 ? teams[0].score : without[activeSlot];
      let oldScore = -Infinity;
      let newScore = -Infinity;
      for (const team of teams) {
        const slot = team.ids.findIndex((id) => data[id][0].member.box!.index === plan.index);
        if (slot < 0) fallback = Math.max(fallback, team.score);
        for (const j of slot < 0 ? ids : [slot]) {
          const mates = team.ids.filter((_, k) => k !== j);
          const states = team.states.filter((_, k) => k !== j);
          const prefix = mates.map((id, k) => id * 3 + states[k]).join(',') + ':';
          function bestWith(variants: typeof data, trained: boolean) {
            const state = stateOf(variants[0][0].berry, berries);
            const key = prefix + (trained ? 3 + state : state);
            let best = cache.get(key);
            if (best !== undefined) return best;
            best = -Infinity;
            box[plan.index] = trained ? plan : original;
            mates.forEach((id, k) => (target[k] = data[id][states[k]].member));
            for (const variant of variants) {
              target[4] = variant[state].member;
              best = Math.max(best, evaluate(ids));
            }
            cache.set(key, best);
            return best;
          }
          oldScore = Math.max(oldScore, bestWith(before, false));
          newScore = Math.max(newScore, bestWith(after, true));
        }
      }
      // 同点では元の採用状態を保ち、同じスコアの交代を新規採用にしない。
      const wasActive = activeSlot >= 0;
      const active = (score: number) =>
        Number(score > fallback || (wasActive && score === fallback));
      scores.set(
        [
          Math.max(fallback, oldScore),
          Math.max(fallback, newScore),
          active(oldScore),
          active(newScore),
        ],
        4 * i,
      );
      if (i % 100 === 0)
        postMessage({ status: 'progress', body: (planIndex + i / contexts.length) / plans.length });
    }
    box[plan.index] = original;
    return scores;
  });
}
