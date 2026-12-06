<script setup lang="ts">
import PopupBase from './util/popup-base.vue';
import FormButton from './form/form-button.vue';

defineProps<{
  state: { message: string; detail: string; imageUrl: string; error: string };
}>();
const emit = defineEmits(['close']);
</script>

<template>
  <PopupBase class="food-bag-read-popup" @close="emit('close')">
    <template #headerText>食材バッグの読み取り</template>
    <div class="flex-column gap-10px">
      <p v-if="state.error" role="alert">{{ state.error }}</p>
      <div v-else role="status">
        <p>{{ state.message }}</p>
        <p v-if="state.detail">
          <small>{{ state.detail }}</small>
        </p>
      </div>
      <img v-if="state.imageUrl" :src="state.imageUrl" alt="読み取り対象のスクリーンショット" />
      <div v-if="state.error" class="flex-row-end-center">
        <FormButton @click="emit('close')">閉じる</FormButton>
      </div>
    </div>
  </PopupBase>
</template>

<style lang="scss" scoped>
.food-bag-read-popup {
  width: 480px;

  img {
    display: block;
    width: 100%;
    max-height: 55dvh;
    object-fit: contain;
  }
}
</style>
