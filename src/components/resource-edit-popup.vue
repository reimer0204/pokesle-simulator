<script setup lang="ts">
import Pokemon from '../data/pokemon';
import globalConfig from '../models/config';
import { captureAndroidBag } from '../models/ocr/android-food-bag-reader';

const props = defineProps({
  config: { type: Object, default: () => globalConfig },
});

const config = computed(() => props.config ?? globalConfig);

const $emit = defineEmits(['close']);
const imageInput = ref<{ click: () => void }>();
const busy = ref(false);
const message = ref('');
const pending = ref<Map<string, number> | null>(null);
let controller: AbortController | undefined;

onBeforeUnmount(() => controller?.abort());

function selectImages(event: Event) {
  const input = event.target as HTMLInputElement;
  const images = Array.from(input.files ?? []);
  input.value = '';
  if (images.length) readCandy(images);
}

async function readCandy(images?: Blob[]) {
  if (busy.value || (!images && !config.value.teamSimulation.showFoodBagPhoneCapture)) return;
  controller = new AbortController();
  const { signal } = controller;
  const status = (text: string) => { message.value = text; };
  busy.value = true;
  pending.value = null;
  try {
    if (!images) {
      images = [await captureAndroidBag(signal, status, undefined, 'candy-bag')];
    }
    status('ポケモンのアメを読み取っています');
    const { default: CandyBagImageReader } = await import('../models/ocr/candy-bag-image-reader');
    const { counts, total } = await new CandyBagImageReader().read(images, signal, status);
    signal.throwIfAborted();
    if (!counts.size) throw new Error('アメを読み取れませんでした。バッグの「ポケモンのアメ」一覧を確認してください。');
    pending.value = counts;
    status(`検出した${total}枠から${counts.size}種類を読み取りました。読み取れた種類のみ上書きします。`);
  } catch (error) {
    status(signal.aborted ? '読み取りを中止しました。' : error instanceof Error ? error.message : '読み取りに失敗しました。');
  } finally {
    busy.value = false;
  }
}

function applyCandy() {
  if (!pending.value) return;
  Object.assign(config.value.candy.bag, Object.fromEntries(pending.value));
  message.value = `${pending.value.size}種類のアメを反映しました。`;
  pending.value = null;
}

function candyCount(data: { candyName: string }) {
  return config.value.candy.bag[data.candyName];
}

const seedPokemonList = computed(() => {
  const result: (typeof Pokemon.list)[number][] = [];
  for(const pokemon of Pokemon.list) {
    if (result.every(x => x.candyName != pokemon.candyName)) {
      result.push(pokemon)
    }
  }
  return result;
})

</script>

<template>
  <PopupBase @close="$emit('close')" bodyClass="flex-110">
    <template #headerText>リソース管理</template>

    <div class="flex-row-start-center gap-5px">
      <label>ゆめのかけら</label>
      <InputNumber v-model.number="config.candy.shard" placeholder="未入力の場合は無制限" />
    </div>
    <div class="flex-row-start-center gap-5px mt-10px">
      <label>ばんのうアメ</label>
      S: <InputNumber type="number" class="w-50px" v-model.number="config.candy.bag.s" placeholder="" />
      M: <InputNumber type="number" class="w-50px" v-model.number="config.candy.bag.m" placeholder="" />
      L: <InputNumber type="number" class="w-50px" v-model.number="config.candy.bag.l" placeholder="" />
    </div>
    <small class="mt-5px">
      ばんのうアメは各ポケモンに使用できる量を指定してください。<br>
      Sを10個指定した場合、チームシミュレーションではSを10個使用した個体を複数編成したものがレコメンドされる可能性があります。
    </small>
    
    <div class="flex-row-start-center gap-5px mt-10px" style="flex-wrap: wrap">
      <InputFile ref="imageInput" hidden multiple accept="image/*" @change="selectImages" />
      <FormButton :disabled="busy" @click="imageInput?.click()">スクショから読取</FormButton>
      <FormButton v-if="config.teamSimulation.showFoodBagPhoneCapture" :disabled="busy" @click="readCandy()">
        スマホ画面から読取
      </FormButton>
      <FormButton v-if="busy" @click="controller?.abort()">中止</FormButton>
      <span role="status">{{ message }}</span>
      <FormButton v-if="pending" class="execute" @click="applyCandy">反映する</FormButton>
    </div>
    <SortableTable class="mt-10px" :dataList="seedPokemonList" :columnList="[
      { key: 'type', name: 'タイプ' },
      { key: 'candyName', name: 'アメ名' },
      { key: 'num', name: 'アメ数', template: 'candy', convert: candyCount },
    ]" scroll>
      <template #candy="{ data }">
        <InputNumber type="number" class="w-80px" v-model.number="config.candy.bag[data.candyName]" />
        <span v-if="pending?.has(data.candyName)"> → {{ pending.get(data.candyName) }}</span>
      </template>
    </SortableTable>

  </PopupBase>
</template>

<style lang="scss" scoped>
.popup-base {
  display: flex;
  flex-direction: column;
  width: 900px;
  flex: 1 1 0;
  height: 100%;

  .sortable-table {
    flex: 1 1 0;
    height: 100px;
  }

  .setting-list {
    input {
      width: 60px;
    }
  }

  textarea {
    height: 500px;
  }

  .vr {
    width: 1px;
    background-color: #888;
  }
}
</style>
