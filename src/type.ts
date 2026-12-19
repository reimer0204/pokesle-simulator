import type { Cooking } from './data/food_and_cooking';
import type { SkillCategory } from './data/skill';

type FoodName =
  | 'ふといながねぎ'
  | 'あじわいキノコ'
  | 'とくせんエッグ'
  | 'ほっこりポテト'
  | 'とくせんリンゴ'
  | 'げきからハーブ'
  | 'マメミート'
  | 'モーモーミルク'
  | 'あまいミツ'
  | 'ピュアなオイル'
  | 'あったかジンジャー'
  | 'あんみんトマト'
  | 'リラックスカカオ'
  | 'おいしいシッポ'
  | 'ワカクサ大豆'
  | 'ワカクサコーン'
  | 'めざましコーヒー'
  | 'ずっしりカボチャ'
  | 'つやつやアボカド';
export type CookingTypeName = 'カレー' | 'サラダ' | 'デザート';

interface CookingType {
  name: string;
  type: CookingTypeName;
  energy: number;
  foodList: { name: FoodName; num: number }[];
  rawEnergy?: number;
  lv?: number;
  lv1?: number;
  lv2?: number;
  lv3?: number;
  lv4?: number;
  rate: number;
  recipeLvBonus: number;
  eventFoodRate?: number;
  fixEnergy: number;
  fixAddEnergy: number;
  enable?: boolean;
  foodNum: number;
  maxEnergy: number;
  addEnergy: number;
  maxAddEnergy: number;
}

interface NatureType {
  name: string;
  good?: string;
  weak?: string;
  goodShort?: string;
  weakShort?: string;
}

interface FoodType {
  name: FoodName;
  energy: number;
  img: any;
  bestTypeRate?: { [key: string]: number };
  bestRate: number;
  bestCooking: Cooking;
  maxEnergy_カレー: number;
  maxEnergy_サラダ: number;
  maxEnergy_デザート: number;
  maxEnergy: number;
}

interface BerryType {
  name: string;
  energy: number;
  type: string;
  typeColor: string;
  img: any;
  colorOrder: number;
}

interface SkillType {
  name: string;
  category: SkillCategory;
  effect: any[];
  metronome?: boolean;
  copyable?: boolean;
  team?: boolean;
  success?: number;
  evaluateEnergy?: number[];
  reactivateTrials?: number[];
  genki?: boolean;
  shard?: boolean;
  energyOnly?: boolean;
  foodList?: FoodType[];
  skillSpecialtyOnly?: boolean;
  selfHeal?: boolean;
  isMetronomeSkill?: boolean;
  plusMinusPair?: boolean;
  specification?: import('./models/simulation/skills/skill-specification-types').SkillSpecificationFactory;
}

interface SubSkillType {
  id: number;
  name: string;
  rarity: number;
  short: string;
  short2: string;
  katakana: string;
  next: string | null;
  inputSort: number;
}

interface PokemonBoxType {
  name: string;
  lv: number;
  skillLv?: number;
  foodList: [FoodName, FoodName, FoodName];
  subSkillList: [string, string, string, string, string];
  nature: string;
  shiny?: boolean;
  fix?: number;
  sleepTime?: number;
  training?: number;
  nextExp?: number;
  memo?: string;
  favorite?: boolean;
  candyBoostTarget?: boolean;
  useMint?: boolean;
  index: number;
}

interface PokemonType {
  name: string;
  no: number;
  order: number;
  berry: BerryType;
  specialty: 'きのみ' | '食材' | 'スキル' | 'オール';
  skill: SkillType;
  type: string;
  evolveLv: number;
  remainEvolveLv: number;
  foodNameList: FoodName[];
  bag: number;
  help: number;
  exp: number;
  legend: boolean;
  kaihou: boolean;
  foodList: {
    name: FoodName;
    numList: (number | null)[];
  }[];
  foodRate: number;
  skillRate: number;
  afterList: string[];
  seed?: string;
  isLast?: boolean;
  candyName: string;
  requireSleep: { [key: string]: boolean };
  evolveCandyMap: { [key: string]: number };
  fieldList: { name: string; type: string }[];

  evolve: {
    before?: string | null;
    lv?: number | null;
    candy: number | null;
    itemList: string[];
    sleep?: number | null;
  };

  foodNumListMap: { [key: string]: (number | null)[] };

  ふといながねぎ: number;
  あじわいキノコ: number;
  とくせんエッグ: number;
  ほっこりポテト: number;
  とくせんリンゴ: number;
  げきからハーブ: number;
  マメミート: number;
  モーモーミルク: number;
  あまいミツ: number;
  ピュアなオイル: number;
  あったかジンジャー: number;
  あんみんトマト: number;
  リラックスカカオ: number;
  おいしいシッポ: number;
  ワカクサ大豆: number;
  ワカクサコーン: number;
  めざましコーヒー: number;
}

type FoodNames = { [key in FoodName]: number };

interface EvaluateResultInfo {
  name?: string;
  rate: number;
  ratio: number;
  score: number;
  value: number;
  pureMint?: EvaluateResultInfo;
}
interface EvaluateDiagnosticResult {
  berryEnergy: number;
  foodNumMap: Partial<FoodNames>;
  skillActivationNum: number;
  pureMint?: EvaluateDiagnosticResult;
}
interface EvaluateResult {
  [type: number | string]: {
    [key: string]: {
      energy: EvaluateResultInfo;
      berry: EvaluateResultInfo;
      food: EvaluateResultInfo;
      skill: EvaluateResultInfo;
      specialty: EvaluateResultInfo;
      foodNumList: number[];
      diagnostic?: EvaluateDiagnosticResult;
    };
  };
}
type EvaluateResultKey = 'energy' | 'berry' | 'food' | 'skill' | 'specialty' | 'foodNumList';

interface EventBonus {
  target: {
    types: Record<string, boolean>;
    specialties: Record<string, boolean>;
  };
  berry: number;
  food: number;
  skillRate: number;
  skillLv: number;
  bag: number;
  bagRate: number;
}

/**
 * ポケモンのシミュレーション結果
 * @property bEpH4Spt - きのみエナジー/手伝い(サポート計算用)
 */
interface SimulatedPokemon extends FoodNames {
  box?: PokemonBoxType;
  base: PokemonType;
  lv: number;
  foodList: SimulatedFood[];
  foodProbList?: {
    name: string;
    num: number;
    energy: number;
    weight: number;
  }[];
  skillLv: number;
  eventBonusList: EventBonus[];
  sleepTime: number;
  fixable?: boolean;
  beforeName?: string;
  afterList: string[];

  useShard: number;
  useCandy: number;

  subSkillList?: SubSkillType[];
  subSkillNameList: string[];
  nextSubSkillList?: boolean[];
  nature: NatureType;
  skillWeightList: {
    skill: SkillType;
    weight: number;
    skillLv?: number;
    copy?: SimulatedPokemon;
  }[];
  selfHealList: { effect: number; time: number; night?: boolean }[];
  otherHealList: { effect: number; time: number; night?: boolean }[];

  cookingPowerUpEffect: number;
  cookingChanceEffect: number;
  supportEnergyPerDay: number;
  supportShardPerDay: number;
  shard: number;
  skillCandy: number;

  // 個体から算出できる結果
  berryNum: number;
  berryEnergy: number;
  berryRate: number;

  /** きのみエナジー/手伝い(サポート計算用) */
  bEpH4Spt: number;
  bEpH: number;
  foodRate: number;
  foodNum: number;
  fEpH: number;
  pickupEnergyPerHelp: number;
  bag: number;
  bagFullHelpNum: number;
  fixedSkillLv: number;
  skillRate: number;
  skillCeil: number;
  ceilSkillRate: number;
  natureGenkiMultiplier: number;

  // チームによって決まる
  speedBonus: number;
  speed: number;
  baseDayHelpNum: number;
  morningHealGenki: number;
  // selfMorningHealEffect?: number;
  // selfDayHealEffect?: number;
  // otherMorningHealEffect?: number;
  // otherDayHealEffect?: number;
  selfHeal: number;
  otherHeal: number;

  // 回復量によって決まる
  morningHealEffect: number;
  dayHealEffect: number;
  healEffect: number;
  dayHelpNum: number;
  nightHelpNum: number;
  dayHelpRate: number;
  nightHelpRate: number;
  averageHelpRate: number;
  normalDayHelpNum: number;
  normalNightHelpNum: number;
  normalHelpNum: number;
  berryHelpNum: number;
  bEpD: number;
  berryNumPerDay: number;
  fEpD: number;
  foodNumPerDay: number;
  pickupEnergyPerDay: number;
  skillPerDay: number;
  skillEnergy: number;
  skillEnergyMap: { [key: string]: number };
  burstBonus: number;
  skillEnergyPerDay: number;
  energyPerDay: number;

  // 厳選度
  evaluateResult: EvaluateResult;

  tmpScore?: number;
  score: number;
  foodCombination?: string;

  hitCheckList?: any[];
}

interface SimulatedFood {
  name: FoodName;
  num: number;
  baseNum: number;
  energy: number;
}

export type {
  FoodName,
  CookingType,
  FoodType,
  SubSkillType,
  SkillType,
  BerryType,
  NatureType,
  PokemonType,
  PokemonBoxType,
  SimulatedPokemon,
  EvaluateResultInfo,
  EvaluateDiagnosticResult,
  EvaluateResult,
  EvaluateResultKey,
};

/*
interface EvaluateResultInfo {
  rate: number, ratio: number, score: number, value: number,
  pureMint?: EvaluateResultInfo
}
interface EvaluateResult {
  [type: number | string]: {
    [key: string]: {
      energy: EvaluateResultInfo,
      berry: EvaluateResultInfo,
      food: EvaluateResultInfo,
      skill: EvaluateResultInfo,
    }
  }
};
type EvaluateResultKey = 'energy' | 'berry' | 'food' | 'skill'
*/
