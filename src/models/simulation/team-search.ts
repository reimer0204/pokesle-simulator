import type { CookingType, SimulatedPokemon as Member } from '@/type';
import type { TeamScoreWeights } from './team-score';

export const searchPresets = {
  fast: { label: '高速', seeds: 30, width: 10, rounds: 3, pairs: 0 },
  standard: { label: '標準', seeds: 100, width: 30, rounds: 6, pairs: 30 },
  high: { label: '高精度', seeds: 300, width: 80, rounds: 10, pairs: 45 },
  highest: { label: '超高精度', seeds: 1000, width: 200, rounds: 15, pairs: 60 },
};

type Settings = {
  searchPrecision: string;
  resultNum: number;
  refineCooking?: boolean;
  scoreWeights: TeamScoreWeights;
  day?: number | null;
  cookingNum?: number;
  initialCookingPowerUp?: number;
  require: {
    typeNum: Record<string, number>;
    specialtyNum: Record<string, number>;
    suiminExp: number;
    dayHelpRate: number;
    nightHelpRate: number;
  };
};

export type SearchInput = {
  settings: Settings;
  candidates: Member[];
  fixed: Member[];
  recipes: CookingType[];
  stock: Record<string, number>;
  potSize: number;
  campTicket: boolean;
};

type Team = { ids: number[]; score: number };
type Evaluate = (ids: Uint32Array) => Promise<Float64Array>;

function preset(settings: Settings) {
  return (
    searchPresets[settings.searchPrecision as keyof typeof searchPresets] ?? searchPresets.standard
  );
}

// 固定枠が多い場合など、近傍探索よりも列挙が安いなら候補を絞らない。
export function useFullSearch(count: number, slots: number, settings: Settings) {
  if (slots <= 1 || count < slots) return true;
  let combinations = 1;
  for (let i = 1; i <= slots; i++) combinations = (combinations * (count - i + 1)) / i;
  const { width, rounds, seeds } = preset(settings);
  const budget = (seeds + width * (rounds - 1)) * slots * (count - slots);
  return combinations <= Math.max(20000, settings.resultNum, budget);
}

function hasBonus(p: Member, name: string) {
  return Number(p.subSkillNameList.includes(name));
}

// 同じボックス個体の通常・いつ育・進化先は別の候補だが、同じチームには入れない。
function canAdd(members: Member[], p: Member) {
  for (const other of members) {
    if (other.box!.index === p.box!.index) return false;
    if (
      other.base.legend &&
      p.base.legend &&
      !(other.base.name === 'ラティアス' && p.base.name === 'ラティオス') &&
      !(other.base.name === 'ラティオス' && p.base.name === 'ラティアス')
    )
      return false;
  }
  return true;
}

function requirements(settings: Settings) {
  const { typeNum, specialtyNum, suiminExp } = settings.require;
  const rules: { count: number; matches: (p: Member) => boolean }[] = [];
  for (const [type, count] of Object.entries(typeNum)) {
    if (count > 0) rules.push({ count, matches: (p) => p.base.type === type });
  }
  for (const [specialty, count] of Object.entries(specialtyNum)) {
    if (count > 0) rules.push({ count, matches: (p) => p.base.specialty === specialty });
  }
  if (suiminExp > 0)
    rules.push({
      count: suiminExp,
      matches: (p) => p.subSkillNameList.includes('睡眠EXPボーナス'),
    });
  return rules;
}

function recipeContribution(
  input: SearchInput,
  recipe: CookingType,
  members: Member[],
  meals: number,
) {
  const { stock, settings } = input;
  const days = settings.day == null ? 7 : 1;
  const needs = recipe.foodList
    .map(({ name, num }) => ({
      name,
      num,
      shortage:
        num * meals -
        (stock[name] ?? 0) -
        members.reduce((sum, p) => sum + (p[name] ?? 0) * days, 0),
    }))
    .filter((f) => f.shortage > 0);
  const pot =
    (input.potSize * (settings.day === 6 ? 2 : 1) +
      (settings.initialCookingPowerUp ?? 0) +
      members.reduce((sum, p) => sum + (p.cookingPowerUpEffect ?? 0), 0)) *
    (input.campTicket ? 1.5 : 1);
  return (p: Member) => {
    let coverage = 0;
    for (const f of needs)
      coverage += Math.min(f.shortage, (p[f.name] ?? 0) * days) / (f.num * meals);
    if (pot < recipe.foodNum && p.cookingPowerUpEffect > 0) coverage += 1;
    return coverage;
  };
}

function initialTeams(input: SearchInput, slots: number, rules: ReturnType<typeof requirements>) {
  const { settings, candidates, fixed, recipes } = input;
  const { energy, cooking, shard, candy } = settings.scoreWeights;
  const { seeds } = preset(settings);
  const fixedByBox = new Map(fixed.map((p) => [p.box!.index, p]));
  // 同条件ならWorker数に依存せず、同じ出発点を再現する。
  let state = 123456789;
  const random = () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 4294967296;
  };
  const scale = Math.max(1, ...candidates.map((p) => Math.abs(p.score)));
  const normalized = (fn: (p: Member) => number) => {
    const values = candidates.map((p) => fn(p) || 0);
    const max = Math.max(1, ...values);
    return values.map((x) => x / max);
  };
  const directions = {
    total: candidates.map((p) => p.score / scale),
    energy: normalized((p) => p.bEpD + p.skillEnergyPerDay),
    food: normalized((p) => p.fEpD),
    support: normalized(
      (p) => p.supportEnergyPerDay + p.otherHeal + p.cookingChanceEffect + p.cookingPowerUpEffect,
    ),
    shard: normalized((p) => p.shard + p.supportShardPerDay),
    candy: normalized((p) => p.skillCandy),
  };
  const plans: (keyof typeof directions | 'type' | 'random')[] = [
    'total',
    'total',
    'total',
    'support',
    'type',
    'random',
    'random',
  ];
  if (energy) plans.push('energy', 'energy');
  if (cooking && recipes.length) plans.push('food', 'food', 'food', 'food', 'food', 'food');
  if (shard) plans.push('shard', 'shard');
  if (candy) plans.push('candy');
  const teams: number[][] = [];
  const seen = new Set<string>();
  let recipeIndex = 0;
  for (let attempt = 0; teams.length < seeds && attempt < seeds * 4; attempt++) {
    const plan = plans[attempt % plans.length];
    const recipe = plan === 'food' ? recipes[recipeIndex++ % recipes.length] : undefined;
    const secondRecipe =
      recipe && recipeIndex % 3 === 0 ? recipes[recipeIndex % recipes.length] : undefined;
    const meals = settings.day == null ? 21 : Math.max(1, settings.cookingNum ?? 3);
    const goal = secondRecipe ? Math.ceil(meals / 2) : recipeIndex % 2 === 0 ? 1 : meals;
    // 進化前後でタイプや伝説判定が異なる場合も初期候補を一つに決め打ちしない。
    if (fixedByBox.size !== fixed.length) {
      const variant = fixed[attempt % fixed.length];
      fixedByBox.set(variant.box!.index, variant);
    }
    const members = [...fixedByBox.values()];
    const ids: number[] = [];
    for (let slot = 0; slot < slots; slot++) {
      const unmet = rules.filter((r) => members.filter(r.matches).length < r.count);
      const coverage = recipe && recipeContribution(input, recipe, members, goal);
      const secondary =
        secondRecipe && meals > goal
          ? recipeContribution(input, secondRecipe, members, meals - goal)
          : undefined;
      let best = -Infinity;
      let choice = -1;
      for (let i = 0; i < candidates.length; i++) {
        const p = candidates[i];
        if (!canAdd(members, p)) continue;
        let value = directions.total[i];
        if (plan === 'random') value = random();
        else if (plan === 'type') {
          if (!members.length) value = random();
          else if (members.some((m) => m.base.type === p.base.type)) value += 1;
        } else if (coverage)
          value += 2 * coverage(p) + (secondary?.(p) ?? 0) + 0.1 * directions.food[i];
        else if (plan !== 'total') value += directions[plan][i];
        if (plan === 'shard') value += hasBonus(p, 'ゆめのかけらボーナス');
        if (
          (plan === 'support' || settings.require.dayHelpRate || settings.require.nightHelpRate) &&
          slot === 0 &&
          p.otherHeal
        )
          value += 1;
        // 先に必須条件を満たし、残りの枠で各方針のスコアを優先する。
        for (const rule of unmet) if (rule.matches(p)) value += 10;
        if (attempt >= plans.length) value += random() * (attempt % 2 ? 0.5 : 1);
        if (value > best) {
          best = value;
          choice = i;
        }
      }
      if (choice === -1) break;
      ids.push(choice);
      members.push(candidates[choice]);
    }
    if (ids.length !== slots) continue;
    ids.sort((a, b) => a - b);
    const key = ids.join(',');
    if (!seen.has(key)) {
      teams.push(ids);
      seen.add(key);
    }
  }
  return teams;
}

// 上位の一部を保証し、残りは4匹が共通するチームの占有を抑える。最終順位には適用しない。
function diverseTeams(ranked: Team[], width: number) {
  const selected: Team[] = [];
  const groups = new Map<string, number>();
  for (const team of ranked) {
    const keys = team.ids.map((_, i) => team.ids.filter((_, j) => i !== j).join(','));
    if (selected.length >= Math.ceil(width / 3) && keys.some((key) => (groups.get(key) ?? 0) >= 2))
      continue;
    selected.push(team);
    for (const key of keys) groups.set(key, (groups.get(key) ?? 0) + 1);
    if (selected.length >= width) break;
  }
  return selected;
}

function* singleChanges(teams: Team[], count: number) {
  for (const { ids } of teams) {
    for (let slot = 0; slot < ids.length; slot++) {
      for (let i = 0; i < count; i++) {
        if (ids.includes(i)) continue;
        const next = ids.slice();
        next[slot] = i;
        yield next;
      }
    }
  }
}

function* pairChanges(input: SearchInput, teams: Team[], size: number, bestWith: Float64Array) {
  const { candidates, recipes, fixed, settings } = input;
  const all = candidates.map((_, i) => i);
  const promising = all.slice().sort((a, b) => bestWith[b] - bestWith[a]);
  const support = all.filter((i) => {
    const p = candidates[i];
    return (
      p.otherHeal ||
      p.cookingPowerUpEffect ||
      p.cookingChanceEffect ||
      p.base.skill.name.includes('スキルコピー') ||
      p.subSkillNameList.includes('おてつだいボーナス')
    );
  });
  for (const { ids } of teams.slice(0, 10)) {
    for (let a = 0; a < ids.length; a++)
      for (let b = a + 1; b < ids.length; b++) {
        const rest = ids.filter((_, i) => i !== a && i !== b);
        const core = [...fixed, ...rest.map((i) => candidates[i])];
        const pool = new Set<number>();
        function include(list: number[], limit: number) {
          for (const i of list) {
            if (pool.size >= limit) break;
            if (!ids.includes(i)) pool.add(i);
          }
        }
        include(promising, Math.floor(size / 3));
        include(support, Math.floor(size / 2));
        if (settings.scoreWeights.cooking) {
          for (const recipe of recipes.slice(0, 5)) {
            const coverage = recipeContribution(
              input,
              recipe,
              core,
              settings.day == null ? 21 : Math.max(1, settings.cookingNum ?? 3),
            );
            const values = candidates.map(coverage);
            include(
              all
                .filter((i) => values[i] > 0)
                .sort((i, j) => values[j] - values[i])
                .slice(0, 2),
              size,
            );
          }
        }
        include(
          all.filter((i) => core.some((p) => p.base.type === candidates[i].base.type)),
          Math.floor(size * 0.9),
        );
        include(all, size);
        const list = [...pool];
        for (let i = 0; i < list.length; i++)
          for (let j = 0; j < i; j++) yield [...rest, list[i], list[j]];
      }
  }
}

export async function searchTeams(
  input: SearchInput,
  evaluate: Evaluate,
  progress: (value: number) => void,
) {
  const { settings, candidates, fixed } = input;
  const { width, rounds, pairs } = preset(settings);
  const fixedCount = new Set(fixed.map((p) => p.box!.index)).size;
  const slots = 5 - fixedCount;
  if (slots < 1 || candidates.length < slots) return [];
  const resultCount = Math.max(settings.resultNum, settings.refineCooking ? 100 : 0);
  const rules = requirements(settings);
  const full = useFullSearch(candidates.length, slots, settings);
  const bestWith = new Float64Array(candidates.length).fill(-Infinity);
  const seen = new Set<number | string>();
  const numeric = candidates.length ** slots <= Number.MAX_SAFE_INTEGER;
  const retain = Math.max(resultCount, width * 8);
  let ranked: Team[] = [];
  const phases = full ? 1 : 1 + rounds + (pairs ? 2 : 0);
  let phase = 0;
  // 全編成の詳細を保持せず、評価済みキーと上位スコアだけを再利用する。
  async function scan(source: Iterable<number[]>, estimate: number) {
    let batch: number[][] = [];
    let scanned = 0;
    async function flush() {
      if (!batch.length) return;
      const scores = await evaluate(Uint32Array.from(batch.flat()));
      for (let i = 0; i < batch.length; i++) {
        const score = scores[i];
        if (!Number.isFinite(score)) continue;
        const ids = batch[i];
        for (const id of ids) bestWith[id] = Math.max(bestWith[id], score);
        ranked.push({ ids, score });
      }
      ranked.sort((a, b) => b.score - a.score);
      ranked.length = Math.min(ranked.length, retain);
      batch = [];
    }
    for (const ids of source) {
      if (++scanned % 16384 === 0) {
        await flush();
        progress((phase + Math.min(scanned / estimate, 1)) / phases);
      }
      ids.sort((a, b) => a - b);
      const key = numeric ? ids.reduce((n, i) => n * candidates.length + i, 0) : ids.join(',');
      if (!full && seen.has(key)) continue;
      const members: Member[] = [];
      for (const id of ids) {
        if (!canAdd(members, candidates[id])) break;
        members.push(candidates[id]);
      }
      if (members.length !== slots) continue;
      // 固定個体に複数の候補がある場合は、Workerで全パターンの可否を判定する。
      if (fixed.length === fixedCount) {
        members.push(...fixed);
        if (rules.some((r) => members.filter(r.matches).length < r.count)) continue;
      }
      if (!full) seen.add(key);
      batch.push(ids);
    }
    await flush();
    progress(++phase / phases);
  }

  if (full) {
    function* combinations(start: number, prefix: number[]): Generator<number[]> {
      if (prefix.length === slots) {
        yield prefix;
        return;
      }
      for (let i = start; i <= candidates.length - slots + prefix.length; i++) {
        yield* combinations(i + 1, [...prefix, i]);
      }
    }
    let count = 1;
    for (let i = 1; i <= slots; i++) count = (count * (candidates.length - i + 1)) / i;
    await scan(combinations(0, []), count);
    return ranked.slice(0, resultCount).map((team) => team.ids);
  }

  const seeds = initialTeams(input, slots, rules);
  await scan(seeds, seeds.length);
  const starts = seeds.map((ids) => ({ ids, score: -Infinity }));
  let beam = starts;
  for (let round = 0; round < rounds && beam.length; round++) {
    await scan(singleChanges(beam, candidates.length), beam.length * slots * candidates.length);
    const next = diverseTeams(ranked, width);
    if (next.every((team) => beam.includes(team))) break;
    beam = next;
  }
  if (pairs && slots >= 2) {
    const leaders = ranked.length ? diverseTeams(ranked, width) : starts;
    const best = ranked[0];
    await scan(
      pairChanges(input, leaders, pairs, bestWith),
      (Math.min(10, leaders.length) * slots * (slots - 1) * pairs * (pairs - 1)) / 4,
    );
    if (ranked[0] !== best) {
      const next = diverseTeams(ranked, width);
      await scan(singleChanges(next, candidates.length), next.length * slots * candidates.length);
    }
  }
  progress(1);
  return ranked.slice(0, resultCount).map((team) => team.ids);
}
