import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import vm from 'node:vm';
import ts from 'typescript';

function loadApi(pokemonList = []) {
  const exports = {};
  const source = readFileSync(
    new URL('../src/models/ocr/pokemon-status-image-reader.ts', import.meta.url),
    'utf8',
  );
  vm.runInNewContext(
    ts
      .transpileModule(
        `${source}\nexport { parseData, splitSubSkillLine, setSubSkillRarity, findColoredSubSkillRegions, estimatePokemon };`,
        {
          compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2023 },
        },
      )
      .outputText.replaceAll('import.meta.env.BASE_URL', "'/'"),
    {
      exports,
      require(name) {
        if (name === '@/data/skill') return { default: { list: [{ name: 'げんきチャージS' }] } };
        if (name === '@/data/nature')
          return { default: { list: [{ name: 'なまいき' }, { name: 'おくびょう' }], map: {} } };
        if (name === '@/data/sub-skill')
          return {
            default: {
              list: [
                { name: '食材確率アップM', rarity: 2 },
                { name: '最大所持数アップS', rarity: 1 },
                { name: '最大所持数アップM', rarity: 2 },
                { name: '最大所持数アップL', rarity: 2 },
              ],
            },
          };
        if (name === '@/data/pokemon') return { default: { list: pokemonList } };
        return {};
      },
    },
  );
  return exports;
}

function parse(primary, fallback = primary, canvas) {
  const api = loadApi();
  const segments = fallback.flatMap(api.splitSubSkillLine);
  if (canvas) api.setSubSkillRarity(segments, canvas);
  return api.parseData('', fallback, [], primary, fallback, segments);
}

const line = (text, y0, x0 = 200) => ({ text, x0, y0, x1: x0 + 300, y1: y0 + 30 });

test('Lvの右隣の別OCR行から名前を読み取り、別の高さの文字は使わない', () => {
  const level = { ...line('Lv.15', 250, 230), x1: 305 };
  const result = parse([level, line('リオル', 250, 335), line('おくびぴびょう', 2070)]);
  assert.equal(result.name, 'リオル');
  assert.equal(result.nature, 'おくびょう');
  assert.equal(parse([level, line('リオル', 500, 335)]).name, null);
  assert.equal(
    parse([line('Lv.15 ニックネーム', 250), line('別の文字', 250, 600)]).name,
    'ニックネーム',
  );
});

test('表示名に姿の名称がなくても食材とスキルからヒスイのすがたを選ぶ', () => {
  const base = {
    name: 'ウインディ',
    help: 2500,
    bag: 21,
    skill: { name: 'おてつだいサポートS' },
    foodNumListMap: { げきからハーブ: [1, 2, 4] },
  };
  const hisui = {
    ...base,
    name: 'ウインディ(ヒスイのすがた)',
    help: 2600,
    bag: 22,
    skill: { name: 'おてつだいカバーS' },
    foodNumListMap: { あじわいキノコ: [null, 2, 4] },
  };
  const api = loadApi([base, hisui]);
  const result = {
    name: 'ウインディ',
    lv: 30,
    subSkillList: [],
    nature: null,
    helpTime: '40分49秒',
    bag: 22,
    mainSkillName: 'おてつだいカバーS',
  };
  const foods = [
    { matchList: [], num: null },
    {
      matchList: [{ name: 'あじわいキノコ', score: 1 }],
      num: 2,
    },
  ];
  assert.equal(api.estimatePokemon(result, foods).name, hisui.name);
  const identical = { ...base, name: 'ウインディ(別のすがた)' };
  assert.equal(
    loadApi([base, identical]).estimatePokemon(
      { ...result, mainSkillName: null, helpTime: null, bag: null },
      [],
    ),
    null,
  );
});

test('メインスキル名と同じ行の右側にあるLvを読み取る', () => {
  const result = parse([
    line('Lv.31 エルフーン', 250),
    line('Lv.60', 320, 870),
    line('げんきチャージS', 1045),
    line('Lv.1', 1045, 900),
    line('なまいき', 2070),
  ]);
  assert.equal(result.lv, 31);
  assert.equal(result.mainSkillLv, 1);
});

test('元画像でLvが欠けても二値化画像から同じ位置の値を補う', () => {
  const primary = [line('Lv.31 エルフーン', 250), line('げんきチャージS', 1045)];
  const result = parse(primary, [...primary, line('Lv.60', 320), line('Lv.2', 1045, 900)]);
  assert.equal(result.mainSkillLv, 2);
});

test('文字のない画像で例外を起こさず未読にする', () => {
  const result = parse([]);
  assert.equal(result.mainSkillLv, null);
  assert.equal(result.lv, null);
});

test('全文OCRで文字が欠けても左右の金枠を個別に検出する', () => {
  const width = 1080;
  const height = 2424;
  const data = new Uint8ClampedArray(width * height * 4).fill(255);
  for (const left of [80, 570]) {
    for (let y = 1318; y < 1415; y++) {
      for (let x = left; x < left + 430; x++) {
        const i = (y * width + x) * 4;
        data[i + 1] = 230;
        data[i + 2] = 95;
      }
    }
  }
  const regions = loadApi().findColoredSubSkillRegions({
    width,
    height,
    getContext: () => ({ getImageData: () => ({ data }) }),
  });
  assert.equal(regions.length, 2);
  assert.ok(regions.every((region) => region.y >= 1318 && region.y < 1322));
  assert.ok(regions[0].x < width / 2 && regions[1].x > width / 2);
});

test('横並びの青枠Mと白枠Sの色を領域ごとに判定する', () => {
  const data = new Uint8ClampedArray(1080 * 1800 * 4).fill(255);
  for (let y = 1290; y < 1350; y++) {
    for (let x = 70; x < 520; x++) {
      const i = (y * 1080 + x) * 4;
      data[i] = 220;
      data[i + 1] = 245;
    }
  }
  const result = parse(
    [
      line('Lv.31 エルフーン', 250),
      line('げんきチャージS', 1045),
      { ...line('食材確率アップM   最大所持数アップS', 1300, 80), x1: 1000 },
    ],
    undefined,
    { width: 1080, height: 1800, getContext: () => ({ getImageData: () => ({ data }) }) },
  );
  assert.deepEqual(Array.from(result.subSkillList), ['食材確率アップM', '最大所持数アップS']);
});
