<script setup lang="ts">
import type { BoxDisplaySettings } from '@/models/pokemon-box/box-display-presets';
import type { BoxColumn } from '@/models/pokemon-box/box-column-settings';
import BoxColumnSettings from './box-column-settings.vue';
const props = defineProps<{ settings: BoxDisplaySettings; name: string; columns: BoxColumn[] }>();
defineEmits(['close']);
</script>

<template>
  <PopupBase class="box-display-settings-popup" @close="$emit('close')">
    <template #headerText>詳細設定：{{ props.name }}</template>
    <SettingList>
      <div>
        <label>整理条件</label>
        <InputCheckbox v-model="settings.shinyLock">色違いも整理備考に表示する</InputCheckbox>
      </div>
      <div>
        <label>ミント後の個体</label>
        <InputCheckbox v-model="settings.mintComparison"
          >ミント後の個体を計算・表示する</InputCheckbox
        >
        <div class="flex-column gap-5px">
          <InputRadio
            v-model="settings.mintCalculation"
            :disabled="!settings.mintComparison"
            :value="2"
            >全員ミント</InputRadio
          >
          <InputRadio
            v-model="settings.mintCalculation"
            :disabled="!settings.mintComparison"
            :value="3"
            >いずれかの厳選度が上がる個体のみ</InputRadio
          >
          <InputRadio
            v-model="settings.mintCalculation"
            :disabled="!settings.mintComparison"
            :value="1"
            >チェックリスト該当個体のみ</InputRadio
          >
          <InputRadio
            v-model="settings.mintCalculation"
            :disabled="!settings.mintComparison"
            :value="4"
            >ミント後のみを表示する</InputRadio
          >
        </div>
      </div>
      <div>
        <label>育成仮定</label>
        <InputCheckbox v-model="settings.disableGrowth">育成仮定を無効にする</InputCheckbox>
      </div>
      <div>
        <label>進化仮定</label>
        <InputCheckbox v-model="settings.disableEvolution">進化仮定を無効にする</InputCheckbox>
      </div>
      <div>
        <label>アメサマリ</label>
        <InputCheckbox v-model="settings.candySummary"
          >アメブーストのサマリ情報を表示する</InputCheckbox
        >
      </div>
    </SettingList>
    <BoxColumnSettings v-model:settings="settings.columns" :columns="columns" />
  </PopupBase>
</template>

<style lang="scss" scoped>
.box-display-settings-popup {
  width: min(850px, calc(100vw - 16px));
  // PopupAreaの上下70pxの余白を含め、枠の下端まで画面内へ収める。
  max-height: calc(100dvh - 140px);
  box-sizing: border-box;
  display: flex;
  flex-direction: column;

  :deep(.header) {
    flex: 0 0 auto;
  }
  :deep(.body-wrapper) {
    // 列設定の枠をflexで縮めず、内容の高さをスクロール領域へ反映する。
    display: block;
    min-height: 0;
    overflow-y: auto;
  }
}

@media (max-width: 600px), (max-width: 900px) and (max-height: 500px) {
  .box-display-settings-popup {
    max-height: calc(100dvh - 8px);
  }
}
</style>
