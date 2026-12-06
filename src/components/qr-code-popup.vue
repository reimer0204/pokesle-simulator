<script setup>
import QRCode from 'qrcode';
import PopupBase from './util/popup-base.vue';
import FormButton from './form/form-button.vue';

const props = defineProps({
  url: { type: String, required: true },
});
const emit = defineEmits(['close']);
const imageUrl = ref('');
const error = ref(false);

onMounted(async () => {
  try {
    imageUrl.value = await QRCode.toDataURL(props.url, {
      width: 320,
      margin: 4,
      errorCorrectionLevel: 'M',
    });
  } catch {
    error.value = true;
  }
});
</script>

<template>
  <PopupBase class="qr-code-popup" @close="emit('close')">
    <template #headerText>2次元コードを表示</template>

    <div class="qr-content flex-column-center-center gap-10px">
      <p class="supplement-note">連携用URLを別の端末で読み取れます。</p>
      <p v-if="error" role="alert">2次元コードを生成できませんでした。URLを確認してください。</p>
      <img v-else-if="imageUrl" :src="imageUrl" alt="連携用URLの2次元コード" />
      <p v-else role="status">2次元コードを生成しています…</p>
      <FormButton @click="emit('close')">閉じる</FormButton>
    </div>
  </PopupBase>
</template>

<style lang="scss" scoped>
.qr-code-popup {
  width: 400px;

  .qr-content {
    min-width: 0;
  }

  img {
    display: block;
    width: 320px;
    max-width: 100%;
    height: auto;
  }
}
</style>
