import type { FieldItem } from '../../data/field';

export const meals = ['カレー', 'サラダ', 'デザート'];
export type Group = { id: string; berries: string[]; orders: string[][] };
export type Metrics = {
  energy: number;
  berry: number;
  cooking: number;
  remain: number;
  skill: number;
  recipes: Record<string, number>;
};
export type Row = Metrics & {
  id: string;
  berries: string[];
  meal: string;
  score: number;
  members: number[];
  teams: { ids: number[]; score: number }[];
  without: number[];
  candidates: number[];
  matching: number;
  uncertainty: number;
};
export type Focus = Group & { reason: string };
export const mean = (values: number[]) =>
  values.length ? values.reduce((a, b) => a + b, 0) / values.length : 0;

// EXの先頭枠のみ追加補正がある。残り2枠の順序では重複させない。
export function enumerateGroups(field: FieldItem): Group[] {
  if (field.berryList) {
    const berries = field.berryList;
    return [{ id: berries.join('/'), berries, orders: [berries] }];
  }
  const [first, second, third] = field.berryOptionList!;
  const groups = new Map<string, Group>();
  for (const a of first)
    for (const b of second)
      for (const c of third) {
        if (a === b || a === c || b === c) continue;
        const berries = [a, b, c].sort();
        const id = berries.join('/');
        const group = groups.get(id) ?? { id, berries, orders: [] as string[][] };
        if (!group.orders.length || (field.ex && !group.orders.some((order) => order[0] === a))) {
          group.orders.push([a, b, c]);
        }
        groups.set(id, group);
      }
  return [...groups.values()];
}

// スコアの大小だけでなく、料理ごとの落ち込み、一致戦力、探索の改善余地を別々に評価。
export function prioritize(groups: Group[], rows: Row[], count: number): Focus[] {
  const byGroup = new Map<string, Row[]>();
  for (const row of rows) {
    if (!byGroup.has(row.id)) byGroup.set(row.id, []);
    byGroup.get(row.id)!.push(row);
  }
  const average = mean(rows.map((r) => r.score)) || 1;
  const types = [...new Set(rows.map((r) => r.meal))];
  const reference = types.map(
    (type) => mean(rows.filter((r) => r.meal === type).map((r) => r.score)) || 1,
  );
  const pool = groups.map((group) => {
    const list = byGroup.get(group.id)!;
    const ratio = mean(list.map((r) => r.score)) / average;
    const frequencies = new Map<number, number>();
    for (const r of list)
      for (const i of r.members) frequencies.set(i, (frequencies.get(i) ?? 0) + 1);
    return {
      group,
      ratio,
      members: [...frequencies]
        .sort((a, b) => b[1] - a[1])
        .slice(0, 5)
        .map(([i]) => i),
      meals: types.map(
        (type, i) => mean(list.filter((r) => r.meal === type).map((r) => r.score)) / reference[i],
      ),
      gap: mean(list.map((r) => r.matching)) / 5,
      uncertainty: mean(list.map((r) => r.uncertainty)),
      similarity: 0,
    };
  });
  const selected: Focus[] = [];
  const limit = Math.min(count, pool.length);
  function pick(reason: string, cost: (item: (typeof pool)[number]) => number, n: number) {
    while (n-- > 0 && selected.length < limit) {
      let best = Infinity,
        index = 0;
      pool.forEach((item, i) => {
        const priority = cost(item) + (selected.length < 3 ? 0 : item.similarity * 0.12);
        if (priority < best) {
          best = priority;
          index = i;
        }
      });
      const [chosen] = pool.splice(index, 1);
      selected.push({ ...chosen.group, reason });
      for (const item of pool) {
        const overlap =
          item.group.berries.filter((b) => chosen.group.berries.includes(b)).length / 2;
        const common = item.members.filter((i) => chosen.members.includes(i)).length / 5;
        item.similarity = Math.max(item.similarity, 0.7 * overlap + 0.3 * common);
      }
    }
  }
  pick('総合スコア', (x) => x.ratio, Math.ceil(limit / 3));
  types.forEach((type, i) =>
    pick(type, (x) => x.meals[i], Math.round((limit * 0.3) / types.length)),
  );
  pick('一致戦力', (x) => x.gap + x.ratio * 0.3, Math.round(limit * 0.2));
  pick('探索の再確認', (x) => -x.uncertainty, limit);
  return selected;
}

export const budgets = {
  高速: [9, 16, 28, 48, 90],
  標準: [20, 35, 60, 100, 200],
  高精度: [40, 75, 130, 240, 500],
};
export async function analyzeGroups(
  groups: Group[],
  precision: keyof typeof budgets,
  count: number,
  run: (groups: Group[], budget: number, phase: string) => Promise<Row[]>,
) {
  const [first, ...rest] = budgets[precision];
  const baseline = await run(groups, first, '全組み合わせ');
  // 全体集計用の同精度の結果は残し、再評価のたびに全組を選出対象に戻す。
  const current = new Map<string, Row[]>();
  function update(rows: Row[]) {
    const changed = new Set<string>();
    for (const row of rows) {
      if (!changed.has(row.id)) current.set(row.id, []);
      current.get(row.id)!.push(row);
      changed.add(row.id);
    }
  }
  update(baseline);
  for (const [i, size] of [200, 80, 40].entries()) {
    if (groups.length <= size || size <= count) continue;
    const chosen = prioritize(groups, [...current.values()].flat(), size);
    update(await run(chosen, rest[i], '候補の再探索'));
  }
  const focus = prioritize(groups, [...current.values()].flat(), count);
  const detailed = await run(focus, rest[3], '重点分析');
  return { baseline, focus, detailed };
}
export type Analysis = Awaited<ReturnType<typeof analyzeGroups>>;
