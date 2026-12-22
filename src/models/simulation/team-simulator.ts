import { alternativeMeals, type Meal } from './team-meals';
import { getFieldSetting, getResearchShardRate } from '../field-setting';
import { calculatePreparationScore, calculateTeamResearch, calculateTeamScore, teamShardRate } from './team-score';
import PokemonSimulator from './pokemon-simulator';
import { calcAdditionalSkillPerDay } from './skill-reactivation';

import { Food, Cooking } from '../../data/food_and_cooking';
import Field from '../../data/field.ts';
import Skill from '../../data/skill';
import NightCapPikachu from '../../data/nightcap_pikachu';
import type { CookingType, PokemonBoxType, SimulatedPokemon } from '@/type';
import HelpRate from '../help-rate';
import { analyzeStrength, compareGrowth } from './strength-search';
import type { Metrics } from './strength';

// 自動探索では候補と計算キャッシュをWorker内に保持し、各回は候補の添字だけを渡す。
let evaluateBatch: ((indices: Uint32Array, finish: boolean) => void) | undefined;
let borderScore = 0;
self.addEventListener('message', async (event) => {
  const { type, ...body } = event.data;

  try {
    if (type === 'searchBatch') {
      if (!evaluateBatch) throw new Error('探索が初期化されていません。');
      evaluateBatch(body.indices, body.finish);
      if (body.finish) evaluateBatch = undefined;
      return;
    }
    if (type == 'border') {
      borderScore = Math.max(borderScore, body.border);
      return;
    }

    if (type == 'simulate' || type === 'strength' || type === 'growth') {
      evaluateBatch = undefined;
      let bestResult: { score: number }[] = [];
      borderScore = -1;
      let {
        targetNum,
        pickup,
        topList,
        pattern,
        fixedPokemonList,
        targetPokemonList,
        boxPokemonList,
        config,
      } = body as {
        config: any;
        targetNum: number;
        pickup: number;
        topList: number[];
        pattern: number;
        fixedPokemonList: SimulatedPokemon[];
        targetPokemonList: SimulatedPokemon[];
        boxPokemonList: PokemonBoxType[];
      };
      const resultNum = Math.max(1, config.teamSimulation.resultNum ?? 10);
      const helpRate = new HelpRate(config);
      const researchShardRate = config.simulation.eventBonus.research?.shard ?? 1;
      const fieldBonus = getFieldSetting(config).bonus;
      const researchShardPerEnergy = getResearchShardRate(config);
      const rate = teamShardRate(
        config.teamSimulation.day, researchShardPerEnergy, researchShardRate, config.simulation.researchRankMax,
      );

      const boxNoMap: { [key: number]: SimulatedPokemon[] } = {};
      for (let pokemon of fixedPokemonList) {
        if (boxNoMap[pokemon.box!.index] === undefined) {
          boxNoMap[pokemon.box!.index] = [];
        }
        boxNoMap[pokemon.box!.index].push(pokemon);
      }
      let fixedCombinationList: SimulatedPokemon[][] = [[]];
      for (let combination of Object.values(boxNoMap)) {
        const nextFixedCombinationList: SimulatedPokemon[][] = [];
        for (let fixedCombination of fixedCombinationList) {
          for (let pokemon of combination) {
            nextFixedCombinationList.push([...fixedCombination, pokemon]);
          }
        }
        fixedCombinationList = nextFixedCombinationList;
      }

      const freeCandy = config.candy.bag.s * 3 + config.candy.bag.m * 20 + config.candy.bag.l * 100;

      // 全組み合わせを配列へ保持せず、同じ列挙順で逐次処理する。
      // 候補数が多いときの開始遅延とWorkerのメモリ使用量を抑えるため。
      function* getCombinations() {
        if (pickup <= 0) {
          if (topList.includes(0)) yield [];
          return;
        }

        for (let top of topList) {
          let combination = [top, ...new Array(pickup - 1).fill(0).map((_, i) => i + top + 1)];
          let combinationLimit = new Array(pickup)
            .fill(0)
            .map((_, i) => (i > 0 ? targetNum - pickup + i : top));
          combinationLoop: while (true) {
            yield [...combination];

            for (let i = pickup - 1; i >= 0; i--) {
              combination[i]++;
              if (combination[i] > combinationLimit[i]) {
                if (i == 0) {
                  break combinationLoop;
                }
              } else {
                for (let j = i + 1; j < pickup; j++) {
                  combination[j] = combination[j - 1] + 1;
                }
                break;
              }
            }
          }
        }
      }

      let nightCapPikachu: SimulatedPokemon | null = null;
      if (config.teamSimulation.nightCapPikachu > 0) {
        nightCapPikachu = NightCapPikachu.get(config.teamSimulation.nightCapPikachu);

        if (
          (config.simulation.field == 'ワカクサ本島'
            ? config.simulation.berryList
            : Field.map[config.simulation.field].berryList
          )?.includes('ウブ')
        ) {
          nightCapPikachu!.bEpD *= 2;
        }
      }

      // 料理チャンス結果計算用キャッシュ
      let cookingChangeCache = new Map();

      // 料理を良い順にソートしておく
      let cookingList = Cooking.evaluateLvList(config);
      let cookingListMap: { [key: string]: CookingType[] } = {
        カレー: cookingList
          .filter((c) => c.type == 'カレー' && (c.enable || c.foodNum == 0))
          .sort((a, b) => b.fixAddEnergy - a.fixAddEnergy),
        サラダ: cookingList
          .filter((c) => c.type == 'サラダ' && (c.enable || c.foodNum == 0))
          .sort((a, b) => b.fixAddEnergy - a.fixAddEnergy),
        デザート: cookingList
          .filter((c) => c.type == 'デザート' && (c.enable || c.foodNum == 0))
          .sort((a, b) => b.fixAddEnergy - a.fixAddEnergy),
      };
      let targetCookingList = config.simulation.cookingType
        ? cookingListMap[config.simulation.cookingType]
        : cookingList
            .filter((c) => c.enable || c.foodNum == 0)
            .sort((a, b) => b.fixAddEnergy - a.fixAddEnergy);
      const cookingTimingList: { week: number; i: number }[] = [];
      if (config.teamSimulation.day != null) {
        for (let i = 0; i < (config.teamSimulation.cookingNum ?? 3); i++) {
          cookingTimingList.push({
            week: (config.teamSimulation.day + Math.floor(i / 3)) % 7,
            i: i % 3,
          });
        }
      } else {
        for (let i = 0; i < 21; i++) {
          cookingTimingList.push({ week: Math.floor(i / 3), i: i % 3 });
        }
      }

      let foodCommonRate =
        config.teamSimulation.day == null
          ? ((2 * 0.1 + 0.9) * 6 + (3 * 0.3 + 0.7)) / 7
          : config.teamSimulation.day == 6
            ? 1.3
            : 1.1;
      if (config.teamSimulation.initialCookingChange) {
        foodCommonRate = 0;
        let length = config.teamSimulation.day != null ? 3 : 21;
        let noSuccessRate = 1;
        for (let i = 0; i < length; i++) {
          let success =
            (i >= 18 || config.teamSimulation.day == 6 ? 0.3 : 0.1) +
            config.teamSimulation.initialCookingChange * noSuccessRate;
          noSuccessRate *= 1 - success;
          foodCommonRate += success;
        }
        foodCommonRate /= length;
      }
      foodCommonRate *= config.simulation.cookingWeight;
      const foodEnergyMap: Record<string, number> = {};
      for (const cooking of cookingList) {
        for (const cookingFood of cooking.foodList) {
          foodEnergyMap[cookingFood.name] = Math.max(
            foodEnergyMap[cookingFood.name] || 0,
            Food.map[cookingFood.name].energy *
              cooking.rate *
              cooking.recipeLvBonus *
              (cooking.eventFoodRate ?? 1) *
              foodCommonRate,
          );
        }
      }

      // シミュレーター用意
      let simulator = new PokemonSimulator(config, PokemonSimulator.MODE_TEAM);

      // 対象のポケモンをすべてシミュレーターの初期化にかけておく
      // for(let pokemon of fixedPokemonList) simulator.memberToInfo(pokemon);
      // for(let pokemon of targetPokemonList) simulator.memberToInfo(pokemon);

      let count = 0;
      let dayLength = config.teamSimulation.day != null ? 1 : 7;
      let food0Map = { ...Object.fromEntries(Food.list.map((f) => [f.name, 0])) };
      let defaultFoodNum = { ...food0Map, ...config.foodDefaultNum };
      const requiredTypeNum = Object.entries<number>(config.teamSimulation.require.typeNum).filter(
        ([, num]) => num > 0,
      );
      const totalPattern = Math.max((pattern ?? 0) * fixedCombinationList.length, 1);

      function evaluateTeam(
        fixedPokemonList: SimulatedPokemon[],
        combination: number[] | Uint32Array,
        saveResult: boolean,
        metrics?: Metrics,
      ) {
        const pokemonList = [...fixedPokemonList];
        for (let index of combination) {
          pokemonList.push(targetPokemonList[index]);
        }

        let berryEnergy = 0;
        let skillEnergy = 0;
        let totalCookingEnergy = 0;
        let skillCandy = 0;
        let helpBonusCount = 0;
        let genkiBonusCount = 0;
        let shardBonusCount = 0;
        let suiminExpBonusCount = 0;
        let researchExpBonusCount = 0;
        let cookingPowerUpEffectList = new Array(21).fill(0);
        let totalCookingPowerUpEffect = 0;
        let totalCookingChanceEffect = 0;
        let foodNum: Record<string, number> = { ...defaultFoodNum };
        let useFoodNum = { ...food0Map };
        let addFoodNum = { ...food0Map };
        let skillShard = 0;
        let typeSetMap: { [key: string]: Set<string> } = {};
        let typeCountMap: { [key: string]: number } = {};
        let noDuplicateCheck = new Set();
        let legendNum = 0;
        let useTotalShard = 0;
        let useCandies: { [key: string]: number } = {};
        let specialtyBerry = 0;
        let specialtyFood = 0;
        let specialtySkill = 0;

        for (let pokemon of pokemonList) {
          helpBonusCount += pokemon.subSkillNameList.includes('おてつだいボーナス') ? 1 : 0;
          genkiBonusCount += pokemon.subSkillNameList.includes('げんき回復ボーナス') ? 1 : 0;
          shardBonusCount += pokemon.subSkillNameList.includes('ゆめのかけらボーナス') ? 1 : 0;
          suiminExpBonusCount += pokemon.subSkillNameList.includes('睡眠EXPボーナス') ? 1 : 0;
          legendNum += pokemon.base.legend as unknown as number;
          useTotalShard += pokemon.useShard;
          useCandies[pokemon.base.candyName] =
            (useCandies[pokemon.base.candyName] ?? 0) + pokemon.useCandy;
          if (
            useCandies[pokemon.base.candyName] >
            (config.candy.bag[pokemon.base.candyName] ?? 0) + freeCandy * 5
          ) {
            return -Infinity;
          }

          if (pokemon.base.specialty == 'きのみ') specialtyBerry++;
          if (pokemon.base.specialty == '食材') specialtyFood++;
          if (pokemon.base.specialty == 'スキル') specialtySkill++;

          researchExpBonusCount +=
            config.simulation.researchRankMax &&
            pokemon.subSkillNameList.includes('リサーチEXPボーナス')
              ? 1
              : 0;

          if (typeSetMap[pokemon.base.type] === undefined)
            typeSetMap[pokemon.base.type] = new Set();
          typeSetMap[pokemon.base.type].add(pokemon.base.name);
          typeCountMap[pokemon.base.type] = (typeCountMap[pokemon.base.type] ?? 0) + 1;

          // 通常といつ育モードは同じPTに入らない
          if (!noDuplicateCheck.has(pokemon.box!.index)) {
            noDuplicateCheck.add(pokemon.box!.index);
          } else {
            return -Infinity;
          }
        }

        // 睡眠EXPボーナスが指定値に満たない場合は不採用
        if (suiminExpBonusCount < config.teamSimulation.require.suiminExp) {
          return -Infinity;
        }

        // 各とくいの匹数が指定値に満たない場合は不採用
        if (specialtyBerry < config.teamSimulation.require.specialtyNum['きのみ']) {
          return -Infinity;
        }
        if (specialtyFood < config.teamSimulation.require.specialtyNum['食材']) {
          return -Infinity;
        }
        if (specialtySkill < config.teamSimulation.require.specialtyNum['スキル']) {
          return -Infinity;
        }

        // タイプの匹数が指定されているならチェック
        for (const [type, requiredNum] of requiredTypeNum) {
          if ((typeCountMap[type] ?? 0) < requiredNum) {
            return -Infinity;
          }
        }

        // 伝説は2匹以上入れられない
        // ただし2匹でもラティアスとラティオスの組み合わせはOK
        if (
          legendNum >= 2 &&
          !(
            legendNum === 2 &&
            pokemonList.some((pokemon) => pokemon.base.name == 'ラティアス') &&
            pokemonList.some((pokemon) => pokemon.base.name == 'ラティオス')
          )
        ) {
          return -Infinity;
        }

        // 仮定計算をしていて所持ゆめのかけらを超える場合は不採用
        if (
          config.simulation.fix &&
          config.simulation.fixResourceMode != 0 &&
          config.candy.shard &&
          useTotalShard > config.candy.shard
        ) {
          return -Infinity;
        }

        // 個々の評価
        // let totalOtherMorningHealEffect = 0;
        // let totalOtherDayHealEffect = 0;
        for (let pokemon of pokemonList) {
          simulator.calcStatus(pokemon, helpBonusCount, genkiBonusCount, pokemonList);
          // totalOtherMorningHealEffect += pokemon.otherMorningHealEffect;
          // totalOtherDayHealEffect += pokemon.otherDayHealEffect;
        }

        helpRate.calcTeamHeal(pokemonList);

        const baseSkillPerDayMap = new Map<SimulatedPokemon, number>(
          pokemonList.map((pokemon) => [pokemon, simulator.calcSkillPerDay(pokemon)]),
        );
        const additionalSkillPerDayMap = calcAdditionalSkillPerDay(
          pokemonList,
          baseSkillPerDayMap,
          config.simulation.skillRate,
        );

        for (let pokemon of pokemonList) {
          simulator.calcHelp(
            pokemon,
            // totalOtherMorningHealEffect,
            // totalOtherDayHealEffect,
            {
              pokemonList: pokemonList,
              boxPokemonList: boxPokemonList,
              helpBoostCount: typeSetMap[pokemon.base.type].size,
              // 追加効果は再発動した対象のスキルとして出力へ反映する。
              additionalSkillPerDay: additionalSkillPerDayMap.get(pokemon) ?? 0,
            },
          );

          // げんきによるお手伝い効率が指定値を下回ったら不採用
          if (
            pokemon.dayHelpRate * 100 < config.teamSimulation.require.dayHelpRate ||
            pokemon.nightHelpRate * 100 < config.teamSimulation.require.nightHelpRate
          ) {
            return -Infinity;
          }

          berryEnergy += pokemon.bEpD * dayLength;
          skillEnergy += pokemon.skillEnergyPerDay * dayLength;
          skillShard += pokemon.shard * dayLength;
          skillCandy += pokemon.skillCandy * dayLength;

          for (let food of Food.list) {
            addFoodNum[food.name] += pokemon[food.name] ?? 0;
          }

          pokemon.shard *= dayLength;
          pokemon.skillCandy *= dayLength;
          pokemon.skillPerDay *= dayLength;

          // 料理パワーアップを発動回数に応じて振り分けておく
          let skillNum = Math.floor(
            pokemon.skillPerDay /
              (pokemon.base.skill.name == 'ゆびをふる' ? Skill.metronomeTarget.length : 1),
          );
          for (let i = 0; i < skillNum; i++) {
            cookingPowerUpEffectList[Math.floor((i / skillNum) * 3 * dayLength)] +=
              pokemon.cookingPowerUpEffect;
          }
          totalCookingPowerUpEffect += pokemon.cookingPowerUpEffect * skillNum;

          // 料理チャンスの効果量を加算
          totalCookingChanceEffect += pokemon.cookingChanceEffect;
        }
        if (config.teamSimulation.initialCookingPowerUp) {
          cookingPowerUpEffectList[0] += config.teamSimulation.initialCookingPowerUp;
        }

        if (nightCapPikachu) {
          pokemonList.push(nightCapPikachu);

          for (let food of Food.list) {
            addFoodNum[food.name] += nightCapPikachu[food.name] ?? 0;
          }
        }

        // ここまでの計算結果は日給なのでそれぞれ7倍する
        if (config.teamSimulation.day == null) {
          totalCookingChanceEffect *= 7;
          for (let food of Food.list) {
            addFoodNum[food.name] *= 7;
          }
        }
        for (let food of Food.list) {
          foodNum[food.name] += addFoodNum[food.name];
        }

        // 料理
        // なべのサイズ、食材が足りていて、エナジーが最も高い料理を21回分計算
        // 最終エナジーを評価する場合は日曜優先で良い料理を作成、そうでなければ月曜から作成
        const selectedCookingList: Meal[] = [];
        let cookingCount = 0;
        let cookingList: {
          cooking: CookingType;
          energy: number;
          successPower: number;
          addEnergy: number;
          potSize: number;
        }[] = [];
        let remainFoodEnergy = 0;
        // 料理の配点が0でも、かけらの計算には料理分のエナジーが必要。
        const weights = config.teamSimulation.scoreWeights;
        const needCooking =
          saveResult ||
          weights.cooking ||
          weights.shard;
        if (needCooking && config.simulation.cookingWeight > 0) {
          for (let { week, i } of cookingTimingList) {
            let potSize = Math.round(
              ((week == 6 ? config.simulation.potSize * 2 : config.simulation.potSize) +
                cookingPowerUpEffectList[cookingCount]) *
                (config.simulation.campTicket ? 1.5 : 1),
            );

            // いい料理を検索
            let bestCooking = null;
            for (let cooking of targetCookingList) {
              if (
                cooking.foodNum <= potSize &&
                cooking.foodList.every(({ name, num }) => foodNum[name] >= num)
              ) {
                bestCooking = { cooking, potSize, sunday: week == 6, index: week * 3 + i };

                // 食材を減らす
                for (const { name, num } of cooking.foodList) {
                  foodNum[name] -= num;
                  useFoodNum[name] += num;
                }
                break;
              }
            }

            if (bestCooking) selectedCookingList.push(bestCooking);
            cookingCount++;
          }

          // 料理チャンスによる倍率を計算
          let chanceWeekEffect = cookingChangeCache.get(totalCookingChanceEffect);
          if (chanceWeekEffect == null) {
            chanceWeekEffect = Cooking.getChanceWeekEffect(
              totalCookingChanceEffect,
              config.teamSimulation.day,
              config.teamSimulation.initialCookingChange,
            );
            cookingChangeCache.set(totalCookingChanceEffect, chanceWeekEffect);
          }

          const success = ({ index, sunday }: Meal) =>
            chanceWeekEffect.successProbabilityList[
              config.teamSimulation.day == null ? index : index % 3
            ] *
              (sunday ? 2 : 1) +
            1;

          const calculateMeals = (meals: Meal[], stock: Record<string, number>) => {
            const remainFoodList = Object.entries(stock)
              .map(([name, num]) => ({
                name,
                num,
                energy: Food.map[name as keyof typeof Food.map].energy,
              }))
              .sort((a, b) => b.energy - a.energy);
            let total = 0;
            const list = meals.map((meal) => {
              const { cooking, potSize } = meal;
              let potRemain = potSize - cooking.foodNum;
              let addFoodPower = 0;
              if (config.teamSimulation.day == null && config.simulation.remainFoodMode == 0) {
                while (potRemain > 0 && remainFoodList.length) {
                  const food = remainFoodList[0];
                  const num = Math.min(potRemain, food.num);
                  potRemain -= num;
                  food.num -= num;
                  addFoodPower +=
                    food.energy * (food.name == config.simulation.eventBonus?.food ? 1.5 : 1) * num;
                  if (food.num <= 0) remainFoodList.shift();
                }
              }
              const successPower = success(meal);
              const energy =
                (cooking.fixEnergy + addFoodPower) * successPower * config.simulation.cookingWeight;
              total += energy;
              return { cooking, energy, successPower, addEnergy: addFoodPower, potSize };
            });
            const remain =
              config.simulation.remainFoodMode == 1
                ? remainFoodList.reduce(
                    (sum, { name }) =>
                      sum +
                      (foodEnergyMap[name] ?? 0) *
                        (addFoodNum[name] ?? 0) *
                        config.simulation.remainFoodRate,
                    0,
                  )
                : 0;
            return { list, total, remain };
          };

          let plan = calculateMeals(selectedCookingList, foodNum);
          if (
            saveResult &&
            !body.foodPreparation &&
            config.teamSimulation.searchMode === 'auto' &&
            config.teamSimulation.refineCooking &&
            selectedCookingList.length > 1
          ) {
            // 通常の献立を必ず残し、追加食材や残り食材まで計算して改善した場合だけ採用する。
            const stock = { ...defaultFoodNum };
            for (const food of Food.list) stock[food.name] += addFoodNum[food.name];
            const alternative = alternativeMeals(
              selectedCookingList,
              targetCookingList,
              stock,
              success,
            );
            if (alternative) {
              const other = calculateMeals(alternative.meals, alternative.stock);
              if (other.total + other.remain > plan.total + plan.remain) {
                plan = other;
                foodNum = alternative.stock;
                for (const food of Food.list) useFoodNum[food.name] = 0;
                for (const { cooking } of alternative.meals) {
                  for (const food of cooking.foodList) useFoodNum[food.name] += food.num;
                }
              }
            }
          }
          cookingList = plan.list;
          totalCookingEnergy = plan.total;
          remainFoodEnergy = plan.remain;
        }

        const nonCookingEnergy = berryEnergy + skillEnergy;
        const rawEnergy = nonCookingEnergy + remainFoodEnergy + totalCookingEnergy;
        const energy = (rawEnergy * (100 + fieldBonus)) / 100;

        if (isNaN(energy)) {
          console.error({
            pokemonList,
            fieldBonus: fieldBonus,
            cookingList,
          });
          throw '計算ロジックに誤りが見つかりました';
        }

        const research = calculateTeamResearch(
          energy,
          config.teamSimulation.day,
          config.teamSimulation.dailyEnergy ?? 0,
          researchShardPerEnergy,
          researchShardRate,
          config.simulation.researchRankMax,
          shardBonusCount,
          researchExpBonusCount,
        );
        const breakdown = calculateTeamScore(
          weights, nonCookingEnergy, totalCookingEnergy, fieldBonus,
          research.energyShard + research.researchExp + research.bonusShard + skillShard,
          skillCandy, rate, remainFoodEnergy,
        );
        const score = body.foodPreparation
          ? calculatePreparationScore(energy, research, skillShard, config.simulation.shardWeight)
          : breakdown.score;

        if (metrics) {
          Object.assign(metrics, { energy, berry: berryEnergy, cooking: totalCookingEnergy,
            remain: remainFoodEnergy, skill: skillEnergy, recipes: {} });
          for (const { cooking } of cookingList) {
            metrics.recipes[cooking.name] = (metrics.recipes[cooking.name] ?? 0) + 1;
          }
        } else if (saveResult && borderScore < score) {
          let result = JSON.parse(
            JSON.stringify({
              energy,
              rawEnergy,
              berryEnergy,
              skillEnergy,
              cookingList,
              ...research,
              ...breakdown,
              candyWeight: weights.candy,
              shardWeight: weights.shard,
              skillShard,
              skillCandy,
              score,
              shardBonusCount,
              researchExpBonusCount,
              // baseScoreList: pokemonList.map(pokemon => (pokemon['きのみ期待値/日'] + pokemon['自己完結スキル期待値/日']) * helpBonus + pokemon['手伝期待値/回'] * otesapo / 5),
              pokemonList: pokemonList.map(({ skillWeightList, ...pokemon }) => ({
                // スキルコピーの参照先がチーム内のポケモンを指すため、結果をJSON化する前に計算用リストを除外する。
                ...pokemon,
                otherHealList: undefined,
                selfHealList: undefined,
              })),
              useFoodNum,
              addFoodNum,
              defaultFoodNum,
              foodNum,
              cookingPowerUpEffectList,
              remainFoodEnergy,
            }),
          );

          for (let pokemon of result.pokemonList) {
            if (config.teamSimulation.day == null) {
              pokemon.bEpD *= dayLength;
              pokemon.skillEnergyPerDay *= dayLength;
              for (let food of Food.list) {
                pokemon[food.name] = (pokemon[food.name] ?? 0) * 7;
              }
            }
            pokemon.skillCandy ??= 0;
            pokemon.shardBonus =
              pokemon.shard +
              (pokemon.subSkillNameList?.includes('ゆめのかけらボーナス')
                ? result.todayShard * 0.06
                : 0) +
              (pokemon.subSkillNameList?.includes('リサーチEXPボーナス')
                ? result.todayResearchExp * 0.09
                : 0);
          }

          bestResult.push(result);
          bestResult = bestResult.sort((a, b) => b.score - a.score).slice(0, resultNum);

          if (bestResult.length >= resultNum) {
            borderScore = bestResult.at(-1)!.score;
          }
        }

        return score;
      }

      if (type === 'growth') {
        const scores = compareGrowth(config, boxPokemonList, body.conditions, body.plans,
          targetPokemonList, (ids) => evaluateTeam([], ids, false));
        postMessage({ status: 'success', body: scores });
        return;
      }
      if (type === 'strength') {
        const rows = analyzeStrength(config, boxPokemonList, body.groups, body.budget,
          targetCookingList, targetPokemonList, (ids, metrics) => evaluateTeam([], ids, !!metrics, metrics));
        postMessage({ status: 'success', body: rows });
        return;
      }
      if (body.search) {
        evaluateBatch = (indices, finish) => {
          const scores = new Float64Array(indices.length / pickup);
          for (let i = 0; i < scores.length; i++) {
            const combination = indices.subarray(i * pickup, (i + 1) * pickup);
            // 固定個体の通常・いつ育等は全パターンを評価し、探索には最良値を返す。
            let best = -Infinity;
            for (const fixed of fixedCombinationList) {
              best = Math.max(best, evaluateTeam(fixed, combination, finish));
            }
            scores[i] = best;
          }
          postMessage({ status: 'success', body: finish ? bestResult : scores });
        };
        evaluateBatch(body.indices, false);
        return;
      }

      for (const fixed of fixedCombinationList) {
        for (const combination of getCombinations()) {
          evaluateTeam(fixed, combination, true);
          if (++count % 1000 == 0) {
            postMessage({
              status: 'progress',
              body: {
                progress: (count / totalPattern) * 0.9 + 0.1,
                bestResult,
              },
            });
          }
        }
      }

      postMessage({
        status: 'progress',
        body: {
          progress: 1,
          bestResult,
        },
      });
      postMessage({
        status: 'success',
        body: bestResult,
      });
    }
  } catch (e) {
    console.error(e);
    postMessage({
      status: 'error',
      body: e instanceof Error ? e.message : String(e),
    });
  }
});

export default {};
