import assert from 'node:assert/strict';
import { test } from 'node:test';
import { build } from 'esbuild';

test('特殊ポケモンの性格制限を重み・全パーセンタイル・混在時の進捗へ反映する', async () => {
  const { outputFiles } = await build({
    entryPoints: ['src/models/simulation/evaluate-simulator.ts'],
    bundle: true,
    write: false,
    format: 'cjs',
    platform: 'node',
    plugins: [
      {
        name: 'simulator-stub',
        setup(builder) {
          builder.onLoad({ filter: /[\\/]pokemon-simulator\.ts$/ }, () => ({
            contents: `export default class Simulator {
            fromEvaluate(pokemon) { return { name: pokemon.name }; }
            selectEvaluate(pokemon, subSkills, nature) {
              record(pokemon.name, nature?.name ?? null);
              return {
                nature,
                energyPerDay: 100,
                averageHelpRate: 1,
                pickupEnergyPerHelp: 10,
                berryNumPerDay: 20,
                foodNumPerDay: 30,
                skillPerDay: 4,
              };
            }
            selectEvaluateToScore() { return 100; }
          }`,
            loader: 'js',
          }));
        },
      },
    ],
  });

  let handleMessage;
  const messages = [];
  const natureCalls = new Map();
  const module = { exports: {} };
  new Function('module', 'exports', 'self', 'postMessage', 'record', outputFiles[0].text)(
    module,
    module.exports,
    {
      addEventListener: (type, handler) => {
        handleMessage = handler;
      },
    },
    (message) => messages.push(message),
    (name, nature) => {
      if (!natureCalls.has(name)) natureCalls.set(name, []);
      natureCalls.get(name).push(nature);
    },
  );

  const makePokemon = (name, no) => ({
    name,
    no,
    kaihou: no === 151 || no === 491,
    foodNameList: ['マメミート'],
    foodList: [{ name: 'マメミート', numList: [2, 4, 6] }],
  });
  const pokemonList = [
    ...Array.from({ length: 12 }, (_, index) => makePokemon(`ミュウ${index}`, 151)),
    makePokemon('ダークライ', 491),
    makePokemon('通常', 1),
  ];
  await handleMessage({
    data: {
      config: { selectEvaluate: { supportBorder: 50 } },
      lv: 60,
      pokemonList,
      foodCombinationList: ['000'],
      scoreForHealerEvaluate: 0,
      scoreForSupportEvaluate: 0,
      subSkillCombinationList: Array.from({ length: 50 }, () => ({ s: [], 0: [1] })),
    },
  });

  for (const pokemon of pokemonList) {
    const calls = natureCalls.get(pokemon.name);
    if (pokemon.no === 151 || pokemon.no === 491) {
      const expected = pokemon.no === 151 ? 'きまぐれ' : 'てれや';
      assert.deepEqual(calls, Array(50).fill(expected));
    } else {
      assert.equal(calls.length, 21 * 50);
      assert.equal(new Set(calls).size, 21);
      assert.equal(calls.filter((nature) => nature === null).length, 50);
    }
  }
  const progress = messages.filter((message) => message.status === 'progress');
  assert.equal(progress.length, 1);
  assert.equal(progress[0].body, 1000 / ((12 + 1 + 21) * 50));
  const { result } = messages.find((message) => message.status === 'success').body;
  for (const pokemon of pokemonList) {
    const percentile = result[pokemon.name]['000'];
    for (const key of ['energy', 'berry', 'food', 'skill', 'food1', 'food2', 'food3']) {
      assert.equal(percentile[key].length, 101, `${pokemon.name}: ${key}`);
      if (pokemon.no === 151 || pokemon.no === 491) {
        assert.ok(
          percentile[key].every(
            (entry) => entry.nature === (pokemon.no === 151 ? 'きまぐれ' : 'てれや'),
          ),
        );
      }
    }
  }
});
