<script setup lang="ts">
import {
  addBoxDisplayPreset,
  moveBoxDisplayPreset,
  deleteBoxDisplayPreset,
  createDefaultBoxDisplayPresets,
  type BoxDisplayPreset,
  type BoxDisplayPresets,
} from '@/models/pokemon-box/box-display-presets';

const props = defineProps<{ state: BoxDisplayPresets }>();
defineEmits(['close']);
const name = ref('');
function add() {
  if (addBoxDisplayPreset(props.state, name.value)) name.value = '';
}
function confirmDelete(preset: BoxDisplayPreset) {
  if (confirm(`表示プリセット「${preset.name}」を削除しますか？`)) {
    deleteBoxDisplayPreset(props.state, preset.id);
  }
}
function reset() {
  if (
    confirm(
      '表示プリセットを初期状態に戻します。追加したプリセットと各プリセットの変更内容は削除されます。よろしいですか？',
    )
  ) {
    Object.assign(props.state, createDefaultBoxDisplayPresets());
  }
}
</script>

<template>
  <PopupBase class="box-display-presets-popup" @close="$emit('close')">
    <template #headerText>プリセットを管理</template>
    <SettingGroup title="プリセット一覧">
      <div class="preset-list flex-column gap-5px">
        <div
          v-for="(preset, index) in state.list"
          :key="preset.id"
          class="preset-row flex-row-start-center flex-wrap gap-5px"
        >
          <span class="preset-name">{{ preset.name }}</span>
          <small v-if="preset.id === state.selectedId">選択中</small>
          <div class="flex-row-start-center gap-5px ml-auto">
            <FormButton
              :disabled="index === 0"
              :aria-label="`${preset.name}を上へ`"
              @click="moveBoxDisplayPreset(state, preset.id, -1)"
              >上へ</FormButton
            >
            <FormButton
              :disabled="index === state.list.length - 1"
              :aria-label="`${preset.name}を下へ`"
              @click="moveBoxDisplayPreset(state, preset.id, 1)"
              >下へ</FormButton
            >
            <FormButton
              class="important"
              :disabled="state.list.length === 1"
              :aria-label="`${preset.name}を削除`"
              @click="confirmDelete(preset)"
              >削除</FormButton
            >
          </div>
        </div>
      </div>
      <small class="supplement-note mt-5px">プリセットは1つ以上必要です。</small>
    </SettingGroup>
    <SettingGroup title="プリセットを追加" class="mt-10px">
      <div class="flex-row-start-center flex-wrap gap-5px">
        <InputText
          v-model="name"
          aria-label="プリセット名"
          placeholder="プリセット名"
          @keydown.enter.prevent="add"
        />
        <FormButton :disabled="!name.trim()" @click="add">追加</FormButton>
      </div>
      <small class="supplement-note mt-5px">現在のプリセットの設定をコピーして追加します。</small>
    </SettingGroup>
    <SettingGroup title="リセット" class="mt-10px">
      <FormButton class="important" @click="reset">初期プリセットに初期化する</FormButton>
    </SettingGroup>
  </PopupBase>
</template>

<style lang="scss" scoped>
.box-display-presets-popup {
  width: min(650px, calc(100vw - 16px));
  max-height: calc(100dvh - 16px);
  display: flex;
  flex-direction: column;

  :deep(.header) {
    flex: 0 0 auto;
  }
  :deep(.body-wrapper) {
    min-height: 0;
    overflow-y: auto;
  }
}
.preset-row {
  padding: 5px;
  border-bottom: 1px solid var(--color-line);
}
.preset-name {
  min-width: 0;
  overflow-wrap: anywhere;
}
</style>
