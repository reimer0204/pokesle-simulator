import type { CookingType } from '@/type';

export type Meal = { cooking: CookingType; potSize: number; index: number; sunday: boolean };
type Plan = { meals: Meal[]; stock: Record<string, number>; energy: number };

// 鍋容量と大成功倍率はチーム計算で確定済み。残り食材の異なる献立を複数残す。
export function alternativeMeals(
  original: Meal[],
  recipes: CookingType[],
  stock: Record<string, number>,
  success: (meal: Meal) => number,
) {
  let plans: Plan[] = [{ meals: [], stock, energy: 0 }];
  const foods = Object.keys(stock);
  for (const meal of original) {
    const next = new Map<string, Plan>();
    const rate = success(meal);
    for (const plan of plans) {
      for (const cooking of recipes) {
        if (
          cooking.foodNum > meal.potSize ||
          !cooking.foodList.every((f) => plan.stock[f.name] >= f.num)
        )
          continue;
        const left = { ...plan.stock };
        for (const f of cooking.foodList) left[f.name] -= f.num;
        const energy = plan.energy + cooking.fixEnergy * rate;
        const key = foods.map((name) => left[name]).join(',');
        if ((next.get(key)?.energy ?? -Infinity) >= energy) continue;
        next.set(key, { meals: [...plan.meals, { ...meal, cooking }], stock: left, energy });
      }
    }
    plans = [...next.values()].sort((a, b) => b.energy - a.energy).slice(0, 12);
    if (!plans.length) return;
  }
  return plans[0];
}
