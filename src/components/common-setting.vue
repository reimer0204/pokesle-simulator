<script setup>
import CookingSettingPopup from '../components/cooking-setting-popup.vue';
import Berry from '../data/berry';
import { createEventBonus } from '../data/default-config.ts';
import { Cooking, Food } from '../data/food_and_cooking';
import Field from '../data/field.ts';
import NightCapPikachu from '../data/nightcap_pikachu';
import globalConfig from '../models/config.ts';
import { useConfigDraft } from '../models/config-draft';
import PokemonBox from '../models/pokemon-box/pokemon-box';
import PokemonFilter from '../models/pokemon-filter';
import Popup from '../models/popup/popup.ts';
import ResourceEditPopup from './resource-edit-popup.vue';
import Skill from '@/data/skill.ts';
import InputRadio from './form/input-radio.vue';
import InputNumber from './form/input-number.vue';
import FoodIconSelect from './form/food-icon-select.vue';
import SettingSectionTitle from './design/setting-section-title.vue';

const props = defineProps({
  fix: { type: Boolean, default: false },
  disableGrowth: { type: Boolean, default: false },
  hideShardWeight: { type: Boolean, default: false },
  deferCommit: { type: Boolean, default: false },
});

const { config, begin, commit } = useConfigDraft(globalConfig);

function beginEditing() {
  if (props.deferCommit) begin();
}

function finishEditing() {
  if (props.deferCommit) commit();
}

function finishGrowthEditing() {
  if (props.deferCommit) commit();
  else emit('requireReload');
}

async function showCookingSettingPopup() {
  beginEditing();
  await Popup.show(CookingSettingPopup, { config: config.value });
  finishEditing();
}

const disabledCookingNum = computed(() => {
  return Cooking.getDisabledCookingNum(config.value);
});
const emit = defineEmits(['requireReload']);

const fixFilterResult = computed(() =>
  PokemonFilter.filter(PokemonBox.list, config.value.simulation.fixFilter),
);

function showResourceEditPopup() {
  Popup.show(ResourceEditPopup, { config: config.value });
}

function isEventBonusAllChecked(eventBonus) {
  return (
    !Object.values(eventBonus.target.types).includes(false) &&
    !Object.values(eventBonus.target.specialties).includes(false)
  );
}

function setEventBonusAllChecked(eventBonus, newValue) {
  for (const key in eventBonus.target.specialties) {
    eventBonus.target.specialties[key] = newValue;
  }
  for (const key in eventBonus.target.types) {
    eventBonus.target.types[key] = newValue;
  }
}

function addEventBonus() {
  config.value.simulation.eventBonusList.push(createEventBonus());
}

function deleteEventBonus(index) {
  config.value.simulation.eventBonusList.splice(index, 1);
}

function reset() {
  config.value.simulation.eventBonusList = [];
  config.value.simulation.eventBonus.skill.berryBurst = 1;
  config.value.simulation.eventBonus.skill.foodGet = 1;
  config.value.simulation.eventBonus.skill.shard = 1;
  config.value.simulation.eventBonus.research.shard = 1;
  config.value.simulation.eventBonus.food = null;
  resetBerryEnergyRate();
  resetSkillRate();
}

function resetSkillRate() {
  for (const skill of Skill.list) {
    config.value.simulation.skillRate[skill.name] = 1;
  }
}

const workerNum = ref(config.value.workerNum);
function saveWorkerNum() {
  config.value.workerNum = workerNum.value;
  finishEditing();
  globalConfig.save();
  location.reload();
}

const selectedField = computed(() => Field.map[config.value.simulation.field]);
const selectedFieldSetting = computed(
  () => config.value.simulation.fieldSettings[config.value.simulation.field],
);

watch(
  () => config.value.simulation.field,
  () => {
    if (selectedField.value?.berryOptionList) {
      for (let i = 0; i < 3; i++) {
        if (
          !selectedField.value.berryOptionList[i].includes(config.value.simulation.berryList[i])
        ) {
          config.value.simulation.berryList[i] = selectedField.value.berryOptionList[i][0];
        }
      }
    }
  },
);

const berryList = computed(() => {
  return Berry.list.sort((a, b) => a.colorOrder - b.colorOrder);
});
const customizedBerryList = computed(() =>
  Berry.list.filter((berry) => (config.value.simulation.berryEnergyRate[berry.name] ?? 1) != 1),
);

const eventBonusLabel = computed(() => {
  const eventBonusLabels = config.value.simulation.eventBonusList
    .map((eventBonus) => {
      const target =
        !Object.values(eventBonus.target.types).includes(false) ||
        !Object.values(eventBonus.target.specialties).includes(false)
          ? '全員'
          : [
              ...['きのみ', '食材', 'スキル'].filter(
                (specialty) => eventBonus.target.specialties[specialty],
              ),
              ...Berry.typeList
                .filter((berry) => eventBonus.target.types[berry.type])
                .map((berry) => berry.type),
            ].join(',');
      const effect = [
        eventBonus.berry != 0 ? `きのみ+${eventBonus.berry}` : null,
        eventBonus.food != 0 ? `食材+${eventBonus.food}` : null,
        eventBonus.skillRate != 1 ? `スキル確率x${eventBonus.skillRate}` : null,
        eventBonus.skillLv != 0 ? `スキルレベル+${eventBonus.skillLv}` : null,
        eventBonus.bag != 0 ? `所持数+${eventBonus.bag}` : null,
        eventBonus.bagRate != 1 ? `所持数x${eventBonus.bagRate}` : null,
      ]
        .filter((value) => value)
        .join(' ');
      return effect ? `${target}(${effect})` : null;
    })
    .filter((label) => label);

  if (config.value.simulation.cookingWeight != 1) {
    eventBonusLabels.push(`料理x${config.value.simulation.cookingWeight}`);
  }

  if (config.value.simulation.eventBonus.skill.berryBurst != 1) {
    eventBonusLabels.push(`きのバx${config.value.simulation.eventBonus.skill.berryBurst}`);
  }
  if (config.value.simulation.eventBonus.skill.foodGet != 1) {
    eventBonusLabels.push(`スキル食材x${config.value.simulation.eventBonus.skill.foodGet}`);
  }
  if (config.value.simulation.eventBonus.skill.shard != 1) {
    eventBonusLabels.push(`スキルゆめかけx${config.value.simulation.eventBonus.skill.shard}`);
  }
  if (config.value.simulation.eventBonus.research.shard != 1) {
    eventBonusLabels.push(`リサーチゆめかけx${config.value.simulation.eventBonus.research.shard}`);
  }
  if (config.value.simulation.eventBonus.food) {
    eventBonusLabels.push(`${config.value.simulation.eventBonus.food}ボーナス`);
  }

  if (customizedBerryList.value.length) {
    eventBonusLabels.push(
      'きのみ(' +
        customizedBerryList.value
          .map((berry) => `${berry.name} ${formatBerryEnergyRate(berry)}`)
          .join('、') +
        ')',
    );
  }
  for (const skill of Skill.list) {
    if (config.value.simulation.skillRate[skill.name] != 1) {
      eventBonusLabels.push(
        `${skill.name}(${config.value.simulation.skillRate[skill.name] * 100}%)`,
      );
    }
  }

  return eventBonusLabels.join(' ');
});

function formatBerryEnergyRate(berry) {
  return `${((config.value.simulation.berryEnergyRate[berry.name] ?? 1) * 100).toFixed(1)}%`;
}

function resetBerryEnergyRate() {
  for (const berry of Berry.list) {
    config.value.simulation.berryEnergyRate[berry.name] = 1;
  }
}
</script>

<template>
  <SettingButton title="フィールド" @open="beginEditing" @close="finishEditing">
    <template #label>
      <div class="inline-flex-row-center" style="gap: 0.25em">
        今週：{{ config.simulation.field }}
        <template v-if="config.simulation.field == 'ワカクサ本島'">
          (
          <template v-if="config.simulation.berryList[0]"
            ><img :src="Berry.map[config.simulation.berryList[0]]?.img" /></template
          ><template v-else>?</template>
          <template v-if="config.simulation.berryList[1]"
            ><img :src="Berry.map[config.simulation.berryList[1]]?.img" /></template
          ><template v-else>?</template>
          <template v-if="config.simulation.berryList[2]"
            ><img :src="Berry.map[config.simulation.berryList[2]]?.img" /></template
          ><template v-else>?</template>
          )
        </template>

        FB:{{ selectedFieldSetting.bonus }}

        <template v-if="Field.map[config.simulation.field]?.ex">
          <span v-if="config.simulation.fieldEx == 1" class="caution">EXきのみ</span>
          <span v-if="config.simulation.fieldEx == 2" class="caution">EX食材</span>
          <span v-if="config.simulation.fieldEx == 3" class="caution">EXスキル</span>
        </template>

        <span>
          {{ config.simulation.cookingType || 'すべて' }}
        </span>

        <span v-if="config.simulation.campTicket" class="caution">キャンチケ</span>
      </div>
    </template>

    <div class="flex-column-start-start gap-5px">
      <SettingTable>
        <tr>
          <th>フィールド</th>
          <td>
            <div style="display: grid; grid-template-columns: repeat(3, 1fr); gap: 5px 0px">
              <InputRadio
                v-for="field in Field.list.filter((x) => !x.ex)"
                v-model="config.simulation.field"
                :value="field.name"
              >
                {{ field.name }}
              </InputRadio>
            </div>
            <div
              class="mt-5px"
              style="display: grid; grid-template-columns: repeat(3, 1fr); gap: 5px 0px"
            >
              <InputRadio
                v-for="field in Field.list.filter((x) => x.ex)"
                v-model="config.simulation.field"
                :value="field.name"
              >
                {{ field.name }}
              </InputRadio>
            </div>
          </td>
        </tr>

        <tr>
          <th>フィールドボーナス</th>
          <td>
            <InputNumber
              type="number"
              class="w-40px"
              v-model="selectedFieldSetting.bonus"
              step="1"
            />
            %
          </td>
        </tr>

        <tr>
          <th>ゆめのかけら効率</th>
          <td>
            1ゆめのかけら/
            <InputNumber
              class="w-80px"
              :model-value="selectedFieldSetting.shardEfficiency"
              @update:model-value="selectedFieldSetting.shardEfficiency = Math.max(1, $event ?? 1)"
              min="1"
              step="1"
            />
            ねむけパワー
          </td>
        </tr>

        <tr>
          <th>きのみ</th>
          <td>
            <div class="flex-row-start-start">
              <div v-for="i in [0, 1, 2]" class="flex-column-start-start flex-110">
                <div class="fw-b mb-5px">
                  きのみ{{ i + 1 }}
                  <template v-if="selectedField.ex && i == 0">(メイン)</template>
                </div>
                <InputRadio
                  v-for="berry in berryList"
                  v-model="config.simulation.berryList[i]"
                  :value="berry.name"
                  :disabled="
                    (selectedField?.berryOptionList &&
                      !selectedField.berryOptionList[i].includes(berry.name)) ||
                    (selectedField?.berryList && selectedField?.berryList[i] != berry.name)
                  "
                  :override="
                    selectedField?.berryList ? selectedField?.berryList[i] == berry.name : null
                  "
                >
                  <img :src="Berry.map[berry.name]?.img" :alt="berry.name" class="w-20px" />
                  {{ berry.name }}
                </InputRadio>
              </div>
            </div>
          </td>
        </tr>
        <tr>
          <th>EX設定</th>
          <td>
            <div class="flex-column-start-start gap-3px">
              <InputRadio
                v-model="config.simulation.fieldEx"
                :value="1"
                :disabled="!selectedField?.ex"
                >きのみエナジー x2.4</InputRadio
              >
              <InputRadio
                v-model="config.simulation.fieldEx"
                :value="2"
                :disabled="!selectedField?.ex"
                >食材+1 / +2</InputRadio
              >
              <InputRadio
                v-model="config.simulation.fieldEx"
                :value="3"
                :disabled="!selectedField?.ex"
                >スキル x1.25</InputRadio
              >
            </div>
          </td>
        </tr>

        <tr>
          <th>料理の種類</th>
          <td>
            <InputSelect v-model="config.simulation.cookingType">
              <option value="カレー">カレー・シチュー</option>
              <option value="サラダ">サラダ</option>
              <option value="デザート">デザート・ドリンク</option>
              <option value="">なんでも！</option>
            </InputSelect>
          </td>
        </tr>

        <tr>
          <th>キャンプチケット</th>
          <td><InputCheckbox v-model="config.simulation.campTicket">使う</InputCheckbox></td>
        </tr>
      </SettingTable>
    </div>
  </SettingButton>

  <SettingButton title="イベントボーナス" @open="beginEditing" @close="finishEditing">
    <template #label>
      <div class="inline-flex-row-center" style="gap: 0.25em">
        <span class="inline-flex-row-center">
          イベントボーナス：
          <span v-if="eventBonusLabel" class="caution">{{ eventBonusLabel }}</span>
          <span v-else>なし</span>
        </span>
      </div>
    </template>

    <div
      v-for="(eventBonus, index) in config.simulation.eventBonusList"
      :key="index"
      class="event-bonus-setting"
    >
      <SettingTable>
        <tr>
          <th>対象</th>
          <td>
            <div>
              <InputCheckbox
                :model-value="isEventBonusAllChecked(eventBonus)"
                @update:model-value="setEventBonusAllChecked(eventBonus, $event)"
                >全て選択</InputCheckbox
              >
            </div>
            <div
              class="event-bonus-target-list display-grid gap-1em mt-1em"
              style="grid-template-columns: repeat(3, 150px)"
            >
              <InputCheckbox v-model="eventBonus.target.specialties['きのみ']"
                >きのみとくい</InputCheckbox
              >
              <InputCheckbox v-model="eventBonus.target.specialties['食材']"
                >食材とくい</InputCheckbox
              >
              <InputCheckbox v-model="eventBonus.target.specialties['スキル']"
                >スキルとくい</InputCheckbox
              >
              <InputCheckbox
                v-for="berry in Berry.typeList"
                :key="berry.type"
                v-model="eventBonus.target.types[berry.type]"
              >
                <img class="w-20px" :src="berry.img" />
                {{ berry.type }}({{ berry.name }})
              </InputCheckbox>
            </div>
          </td>
        </tr>
        <tr>
          <th>きのみ</th>
          <td><InputNumber type="number" class="w-60px" v-model="eventBonus.berry" /> 個追加</td>
        </tr>
        <tr>
          <th>食材</th>
          <td><InputNumber type="number" class="w-60px" v-model="eventBonus.food" /> 個追加</td>
        </tr>
        <tr>
          <th>スキル倍率</th>
          <td>
            <InputNumber type="number" class="w-60px" v-model="eventBonus.skillRate" step="0.1" />
            倍
          </td>
        </tr>
        <tr>
          <th>スキルレベル</th>
          <td><InputNumber type="number" class="w-60px" v-model="eventBonus.skillLv" /> Lv追加</td>
        </tr>
        <tr>
          <th>所持数</th>
          <td>
            <div class="flex-row-start-center gap-1em">
              <div>
                <InputNumber type="number" class="w-60px" v-model="eventBonus.bag" /> 個追加
              </div>
              <div><InputNumber class="w-60px" v-model="eventBonus.bagRate" :step="0.1" /> 倍</div>
            </div>
          </td>
        </tr>
        <tr>
          <td colspan="2">
            <FormButton class="important" @click="deleteEventBonus(index)"
              >このボーナスを削除</FormButton
            >
          </td>
        </tr>
      </SettingTable>
    </div>

    <FormButton @click="addEventBonus">イベントボーナスを追加</FormButton>

    <SettingTable>
      <tr>
        <th>料理</th>
        <td>
          <SettingList>
            <div>
              <label>料理評価倍率</label>
              <div class="flex-row-start-center gap-4px">
                <InputNumber class="w-80px" v-model="config.simulation.cookingWeight" step="0.1" />
                倍
              </div>
            </div>
          </SettingList>
        </td>
      </tr>
      <tr>
        <th>スキル</th>
        <td>
          <SettingTable class="w-100">
            <SettingList>
              <div>
                <label>きのみバースト</label>
                <div class="flex-row-start-center gap-4px">
                  <InputNumber
                    class="w-60px"
                    v-model="config.simulation.eventBonus.skill.berryBurst"
                    :step="0.1"
                  />
                  倍
                </div>
                <small>みかづきのいのり含む</small>
              </div>
              <div>
                <label>食材系スキル</label>
                <div class="flex-row-start-center gap-4px">
                  <InputNumber
                    class="w-60px"
                    v-model="config.simulation.eventBonus.skill.foodGet"
                    :step="0.1"
                  />
                  倍
                </div>
              </div>
              <div>
                <label>ゆめのかけら獲得量</label>
                <div class="flex-row-start-center gap-4px">
                  <InputNumber
                    class="w-60px"
                    v-model="config.simulation.eventBonus.skill.shard"
                    :step="0.1"
                    :min="0"
                  />
                  倍
                </div>
              </div>
            </SettingList>
          </SettingTable>
        </td>
      </tr>
      <tr>
        <th>リサーチ</th>
        <td>
          <SettingList>
            <div>
              <label>ゆめのかけら獲得量</label>
              <div class="flex-row-start-center gap-4px">
                <InputNumber
                  class="w-60px"
                  v-model="config.simulation.eventBonus.research.shard"
                  :step="0.1"
                  :min="0"
                />
                倍
              </div>
            </div>
          </SettingList>
          <small>スキル獲得分・リサーチEXPからの変換分には適用しません。</small>
        </td>
      </tr>
      <tr>
        <th>食材ボーナス</th>
        <td>
          <div class="flex-column-start-start gap-5px">
            <span>対象食材：{{ config.simulation.eventBonus.food ?? '未選択' }}</span>
            <FoodIconSelect
              class="w-500px"
              v-model="config.simulation.eventBonus.food"
              :food-list="Food.list.map((food) => food.name)"
              allow-unselect
            />
            <small>
              食材とくい・オールとくいは食材を拾うたびに対象食材を1個追加で獲得します。<br />
              対象食材を含むレシピと、レシピ外の追加食材として投入した対象食材のエナジーが1.5倍になります。
            </small>
          </div>
        </td>
      </tr>
      <tr>
        <th>きのみ倍率</th>
        <td>
          <div class="w-600px">
            <SettingList>
              <div v-for="berry in berryList" :key="berry.name">
                <label class="flex-row-start-center"
                  ><img class="w-20px" :src="berry.img" /> {{ berry.name }}</label
                >
                <div>
                  <InputNumber
                    class="w-60px"
                    v-model="config.simulation.berryEnergyRate[berry.name]"
                    percent
                  />
                  %
                </div>
              </div>
            </SettingList>
          </div>
        </td>
      </tr>
      <tr>
        <th>スキル回数</th>
        <td>
          <div class="w-600px">
            <template v-for="category in Skill.categoryList" :key="category.id">
              <SettingSectionTitle>{{ category.name }}</SettingSectionTitle>
              <SettingList grid class="mt-5px mb-10px">
                <div v-for="skill in category.skillList" :key="skill.name">
                  <label>{{ skill.name }}</label>
                  <div>
                    <InputNumber
                      class="w-60px"
                      v-model="config.simulation.skillRate[skill.name]"
                      percent
                    />
                    %
                  </div>
                </div>
              </SettingList>
            </template>
          </div>
        </td>
      </tr>
    </SettingTable>
    <FormButton class="mt-10px" @click="reset">リセット</FormButton>
  </SettingButton>

  <FormButton v-if="props.disableGrowth" disabled>育成仮定: しない（固定）</FormButton>
  <SettingButton v-else title="育成仮定" @open="beginEditing" @close="finishGrowthEditing">
    <template #label>
      <div class="inline-flex-row-center" :class="{ caution: props.fix }">
        育成仮定: {{ config.simulation.fix || props.fix ? 'する' : 'しない' }}
        <template v-if="config.simulation.fix"
          >(
          <template v-if="config.simulation.fixCheckList"> チェックリスト該当 </template>
          <template
            v-if="
              config.simulation.fixBorder != null || config.simulation.fixBorderSpecialty != null
            "
          >
            厳選{{ config.simulation.fixBorder ?? '-' }}%/{{
              config.simulation.fixBorderSpecialty ?? '-'
            }}%以上
          </template>
          <template v-if="config.simulation.fixResourceMode == 0">
            {{ config.simulation.fixLv }}Lv
            <template v-if="config.simulation.fixEvolve"> 進化 </template>
          </template>
          <template v-if="config.simulation.fixResourceMode == 1">リソース使用(制限なし)</template>
          <template v-else>
            リソース使用({{ config.simulation.fixLv }}Lv<template
              v-if="config.simulation.fixEvolve"
            >
              進化</template
            >)
          </template>
          <template v-if="config.simulation.fixSubSkillSeed"> 銀種</template>
          <template v-if="config.simulation.fixSkillSeed === 1"> 金種</template>
          <template v-if="config.simulation.fixSkillSeed === 2"> 金種最大</template>
          )</template
        >
      </div>
    </template>

    <SettingTable>
      <tr>
        <th>育成仮定</th>
        <td>
          <InputCheckbox v-if="!props.fix" v-model="config.simulation.fix">する</InputCheckbox>
          <InputCheckbox v-else :modelValue="true" disabled>する</InputCheckbox>
        </td>
      </tr>
      <tr>
        <th>仮定条件</th>
        <td>
          <div>
            <InputCheckbox
              v-model="config.simulation.fixCheckList"
              :disabled="!config.simulation.fix && !props.fix"
              >厳選チェックリストに該当</InputCheckbox
            >
          </div>
          <div class="mt-3px">
            エナジー厳選度
            <InputNumber
              type="number"
              class="w-50px"
              :model-value="config.simulation.fixBorder"
              @update:model-value="config.simulation.fixBorder = $event || null"
              :disabled="!config.simulation.fix && !props.fix"
              placeholder="-"
            />
            %以上のみ
          </div>
          <div class="mt-3px">
            とくい厳選度
            <InputNumber
              type="number"
              class="w-50px"
              :model-value="config.simulation.fixBorderSpecialty"
              @update:model-value="config.simulation.fixBorderSpecialty = $event || null"
              :disabled="!config.simulation.fix && !props.fix"
              placeholder="-"
            />
            %以上のみ
          </div>

          <div class="mt-3px">
            <SettingButton title="除外フィルタ">
              <template #label>
                <div class="inline-flex-row-center">
                  <template v-if="fixFilterResult.excludeList.length == 0">除外なし</template>
                  <template v-else>除外：{{ fixFilterResult.excludeList.length }}匹</template>
                </div>
              </template>

              <div class="flex-column-start-start gap-5px">
                <PokemonFilterEditor v-model="config.simulation.fixFilter" />
              </div>
            </SettingButton>
          </div>
        </td>
      </tr>
      <tr>
        <th>育成制限</th>
        <td>
          <div class="flex-column gap-5px">
            <InputRadio v-model="config.simulation.fixResourceMode" :value="0"
              >指定Lv・進化まで(アメ・ゆめかけを考慮しない)</InputRadio
            >
            <InputRadio v-model="config.simulation.fixResourceMode" :value="1"
              >アメ・ゆめかけを使えるだけ使う</InputRadio
            >
            <InputRadio v-model="config.simulation.fixResourceMode" :value="2"
              >指定Lv・進化までアメ・ゆめかけを使えるだけ使う</InputRadio
            >
            <div>
              <FormButton @click="showResourceEditPopup">アメ・ゆめのかけら管理</FormButton>
            </div>
          </div>
        </td>
      </tr>
      <tr>
        <th>Lv</th>
        <td>
          <div>
            <InputNumber
              type="number"
              class="w-40px"
              v-model="config.simulation.fixLv"
              :disabled="!config.simulation.fix || config.simulation.fixResourceMode == 1"
            />
            Lvまで育てたと仮定
          </div>
          <small>指定レベル以上のポケモンはそのままでシミュレーションします。</small>
        </td>
      </tr>
      <tr>
        <th>進化</th>
        <td>
          <div>
            <InputCheckbox
              v-model="config.simulation.fixEvolve"
              :disabled="!config.simulation.fix || config.simulation.fixResourceMode == 1"
              >最終進化にしたと仮定</InputCheckbox
            >
          </div>
          <small>イーブイ等、複数の進化先がある場合は全ての進化先をシミュレーションします。</small>
          <div>
            <InputCheckbox
              v-model="config.simulation.fixEvolveExcludeSleep"
              :disabled="!config.simulation.fix"
              >睡眠時間が必要な進化を除く</InputCheckbox
            >
          </div>
        </td>
      </tr>
      <tr>
        <th>サブスキルの種</th>
        <td>
          <div>
            <InputCheckbox
              v-model="config.simulation.fixSubSkillSeed"
              :disabled="!config.simulation.fix"
              >最大まで与えたものとして仮定</InputCheckbox
            >
          </div>
          <small>サブスキルの種を与えたと仮定</small>
        </td>
      </tr>
      <tr>
        <th>メインスキルの種</th>
        <td>
          <div>
            <InputRadio
              v-model="config.simulation.fixSkillSeed"
              :value="0"
              :disabled="!config.simulation.fix"
              >なし</InputRadio
            >
            <InputRadio
              v-model="config.simulation.fixSkillSeed"
              :value="1"
              :disabled="!config.simulation.fix"
              >厳選設定のスキルレベルまで</InputRadio
            >
            <InputRadio
              v-model="config.simulation.fixSkillSeed"
              :value="2"
              :disabled="!config.simulation.fix"
              >最大</InputRadio
            >
          </div>
          <small>メインスキルの種を与えたと仮定</small>
        </td>
      </tr>
    </SettingTable>
  </SettingButton>

  <SettingButton title="厳選設定" @open="beginEditing" @close="finishEditing">
    <template #label>
      <div class="inline-flex-row-center">
        厳選設定:
        <template v-if="config.simulation.selectType == 0">厳選度</template>
        <template v-if="config.simulation.selectType == 1">2段階評価</template>
      </div>
    </template>

    <div>
      <BaseAlert>
        この設定はチェックリストでの基準と共有しているため、変更した場合はチェックリストの基準値も合わせて見直ししてください。
      </BaseAlert>

      <SettingTable>
        <tr>
          <th>厳選設定</th>
          <td>
            <InputSelect v-model.number="config.simulation.selectType">
              <option value="0">厳選度</option>
              <option value="1">2段階評価</option>
            </InputSelect>
          </td>
        </tr>
        <tr v-if="config.simulation.selectType == 1">
          <th>目標スコア</th>
          <td>
            <div>
              <InputNumber
                type="number"
                class="w-80px"
                v-model="config.simulation.selectBorder"
                step="1"
              />
              %
            </div>
            <div class="w-300px">
              <small>
                例えば90%にすると、厳選度90%の個体に対しこの個体が稼ぐエナジーが何%あるか計算します。<br />
                パーセンタイルの場合上位80%の時点で理論値と大差なかったり逆にものすごく差がある可能性がありますが、目標スコア比で見るとこの問題が回避できます。
              </small>
            </div>
          </td>
        </tr>
      </SettingTable>
    </div>
  </SettingButton>

  <SettingButton @click="showCookingSettingPopup" :important="disabledCookingNum > 0">
    <template #label>
      <div class="inline-flex-row-center">
        料理設定
        <template v-if="disabledCookingNum">(無効:{{ disabledCookingNum }}種)</template>
      </div>
    </template>
  </SettingButton>

  <SettingButton title="下振れ補正" @open="beginEditing" @close="finishEditing">
    <template #label>
      <div class="inline-flex-row-center">下振れ補正</div>
    </template>

    <div>
      <BaseAlert class="mt-5px w-600px">
        1%で当たるものを100回試行した時の期待値は1%×100で1回ですが、1回以上当たる確率は63.4%程度しかありません。<br />
        つまり、下振れして1回も当たらない確率が36.6%あるということです。<br />
        期待値での計算でシミュレーションすると下振れした際に困るものも多いので、食材の獲得、料理パワーアップなどの料理に関する項目、げんきオールなどのヒーラー系の項目について下振れ補正をONにすると安定感のあるシミュレーションが出来ます（ただし当該ポケモンたちの想定エナジーが低く見積もられる点はご注意ください）。
      </BaseAlert>
    </div>
    <SettingTable>
      <tr>
        <th>下振れ補正ボーダー</th>
        <td>
          <div>
            <InputNumber
              type="number"
              class="w-80px"
              v-model="config.simulation.expectType.border"
              step="1"
            />
            %
          </div>
        </td>
      </tr>
      <tr>
        <th>食材</th>
        <td>
          <div class="flex-row gap-10px">
            <InputRadio v-model="config.simulation.expectType.food" :value="0"
              >通常期待値</InputRadio
            >
            <InputRadio v-model="config.simulation.expectType.food" :value="1"
              >下振れ補正</InputRadio
            >
          </div>
        </td>
      </tr>
      <template v-for="category in Skill.categoryList" :key="category.id">
        <tr>
          <th colspan="2">
            <SettingSectionTitle>{{ category.name }}</SettingSectionTitle>
          </th>
        </tr>
        <tr v-for="skill in category.skillList" :key="skill.name">
          <th>{{ skill.name }}</th>
          <td>
            <div class="flex-row gap-10px">
              <InputRadio v-model="config.simulation.expectType[skill.name]" :value="0"
                >通常期待値</InputRadio
              >
              <InputRadio v-model="config.simulation.expectType[skill.name]" :value="1"
                >下振れ補正</InputRadio
              >
            </div>
          </td>
        </tr>
      </template>
    </SettingTable>
  </SettingButton>

  <SettingButton title="その他設定" @open="beginEditing" @close="finishEditing">
    <template #label>
      <div class="inline-flex-row-center gap-5px">
        その他設定
        <span v-if="config.simulation.genkiFull" class="caution">げんき100%</span>
        <span v-if="config.simulation.potSize != Cooking.potMax" class="caution">
          なべ{{ config.simulation.potSize }}
        </span>
      </div>
    </template>

    <SettingTable>
      <tr>
        <th>スマホ読取</th>
        <td>
          <InputCheckbox v-model="config.teamSimulation.showFoodBagPhoneCapture"
            >Android端末の情報読取り機能をONにする</InputCheckbox
          >
          <small
            >Android端末限定でかつ<a href="android-screenshot-to-clipboard.zip" target="_blank"
              >最新版の専用exe</a
            >の導入、およびChrome/Edgeが必要です</small
          >
        </td>
      </tr>
      <tr>
        <th>
          食材ゲット・食材アシスト評価方法
          <HelpButton
            title="食材ゲット評価方法"
            markdown="
                    # 食材のまま評価
                    単純に獲得する食材量の期待値で計算します。
                    実際は期待値通りになることは稀であり、この設定でシミュレーションして出てきた料理は作れないことが多いので注意です。

                    # 今日のエナジーとして評価
                    食材を最も良い料理に活用した場合のエナジー期待値で計算します。

                    # 翌日のエナジーとして評価
                    食材を最も良い料理に活用した場合のエナジー期待値で計算しますが、明日のエナジーとして計算します。
                    今日の睡眠にはエナジーが乗らず、明日以降の睡眠に乗るエナジーとして計算するので、1日分減らした評価で計算します。
                    月曜の場合：6/7倍
                    火曜の場合：5/6倍
                    水曜の場合：4/5倍
                    木曜の場合：3/4倍
                    金曜の場合：2/3倍
                    土曜の場合：1/2倍
                    日曜の場合：**7倍** (日曜の稼ぎは日曜の睡眠の1日分にしか乗りませんが、月曜に食材を回すことで7日分のエナジーになるため)
                  "
          />
        </th>
        <td>
          <div class="flex-column gap-5px">
            <InputRadio v-model="config.teamSimulation.foodGetEvaluateType" :value="1">
              食材のまま評価
            </InputRadio>
            <InputRadio v-model="config.teamSimulation.foodGetEvaluateType" :value="2">
              今日のエナジーとして評価
            </InputRadio>
            <InputRadio v-model="config.teamSimulation.foodGetEvaluateType" :value="3">
              翌日のエナジーとして評価
            </InputRadio>
          </div>
        </td>
      </tr>
      <tr>
        <th>食材ゲット評価率</th>
        <td>
          <InputNumber class="w-60px" v-model="config.teamSimulation.foodGetEvaluateRate" percent />
          %
        </td>
      </tr>
      <tr>
        <th>げんき</th>
        <td>
          <InputCheckbox v-model="config.simulation.genkiFull">常に100%として計算</InputCheckbox>
          <div class="w-400px">
            <small>
              げんきマクラを使用する週や、笛使用時の編成を検討する場合に使用してください。
            </small>
          </div>
        </td>
      </tr>
      <tr>
        <th>いつ育運用</th>
        <td>
          <InputCheckbox v-model="config.simulation.bagOverOperation">する</InputCheckbox>
          <div><small class="w-80px">きのみタイプ/きのみの数S持ちのみ対象です</small></div>
        </td>
      </tr>
      <tr>
        <th>なべの大きさ</th>
        <td>
          <div><InputNumber type="number" v-model="config.simulation.potSize" min="0" /> 個</div>
        </td>
      </tr>
      <tr>
        <th>ナイトキャップピカチュウ</th>
        <td>
          <div>
            <InputNumber
              type="number"
              class="w-80px"
              v-model="config.teamSimulation.nightCapPikachu"
              min="0"
              :max="NightCapPikachu.list.length"
            />
            Lv
          </div>
          <small> 0の場合はナイトキャップピカチュウなし </small>
        </td>
      </tr>
      <tr v-if="!props.hideShardWeight">
        <th>ゆめのかけら評価</th>
        <td>
          <div>
            <InputNumber
              type="number"
              class="w-80px"
              v-model="config.simulation.shardWeight"
              step="1"
            />
            %
          </div>
          <small>
            0%:エナジーだけで評価<br />
            100%:ゆめのかけらで評価<br />
            50%:どっちもほどほど
          </small>
        </td>
      </tr>
      <tr>
        <th>リサーチランク</th>
        <td>
          <div>
            <InputCheckbox v-model="config.simulation.researchRankMax">カンスト</InputCheckbox>
          </div>
          <small class="w-100px">リサボをゆめのかけらとして評価するか</small>
        </td>
      </tr>
      <tr>
        <th>睡眠時間</th>
        <td>
          <InputNumber class="w-50px" type="number" step="0.1" v-model="config.sleepTime" /> 時間
          <DangerAlert class="mt-5px">睡眠時間を変更すると厳選情報の再計算が必要です</DangerAlert>
        </td>
      </tr>
      <tr>
        <th>チェック頻度</th>
        <td>
          <InputNumber class="w-50px" type="number" step="1" v-model="config.checkFreq" /> 回
          <DangerAlert class="mt-5px"
            >チェック頻度を変更すると厳選情報の再計算が必要です</DangerAlert
          >
        </td>
      </tr>
      <tr>
        <th>スレッド数</th>
        <td>
          <div class="flex-row-start-center gap-5px">
            <InputNumber class="w-50px" type="number" step="1" v-model="workerNum" />
            <FormButton @click="saveWorkerNum">保存して再読み込み</FormButton>
          </div>
          <DangerAlert class="mt-5px"
            >スレッド数を増やすと処理が速くなりますが、メモリやCPUの負荷が増加します</DangerAlert
          >
        </td>
      </tr>
    </SettingTable>
  </SettingButton>
</template>

<style lang="scss" scoped>
.setting-button {
  img {
    width: 1.2em;
    height: 1.2em;
    line-height: 0;
    margin: 0;
  }
}

.caution {
  color: yellow;
}

.event-bonus-setting {
  margin-bottom: 10px;
  padding: 8px;
  border: 1px solid var(--color-line);
  border-radius: 6px;
  background: var(--color-surface);
}

@media (max-width: 600px), (max-width: 900px) and (max-height: 500px) {
  .event-bonus-target-list {
    grid-template-columns: repeat(2, minmax(0, 1fr)) !important;
    gap: 0.5em 0.75em;
  }
}
</style>
