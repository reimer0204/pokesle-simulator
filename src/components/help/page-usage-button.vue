<script setup lang="ts">
import { mdiHelpCircleOutline } from '@mdi/js';
import { useRoute } from 'vue-router';
import { getUsageGuideForPath, guideList } from '../../data/usage-guide';
import Popup from '../../models/popup/popup';
import UsagePopup from './usage-popup.vue';

const route = useRoute();
const guide = computed(() =>
  route.path === '/usage'
    ? guideList.find((item) => item.id === route.query.section)
    : getUsageGuideForPath(route.path),
);
const opened = ref(false);

async function showUsage() {
  if (opened.value) return;
  const trigger = document.activeElement as HTMLElement | null;
  opened.value = true;
  try {
    await Popup.show(UsagePopup, { guide: guide.value });
  } finally {
    opened.value = false;
    if (trigger?.isConnected) trigger.focus();
  }
}
</script>

<template>
  <FormButton
    type="button"
    class="page-usage-button"
    :title="guide ? 'この画面の使い方' : '使い方の概要'"
    :aria-label="guide ? `${guide.name}の使い方を開く` : '使い方の概要を開く'"
    aria-haspopup="dialog"
    :aria-expanded="opened"
    @click="showUsage"
  >
    <svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true">
      <path :d="mdiHelpCircleOutline" fill="currentColor" />
    </svg>
  </FormButton>
</template>

<style lang="scss" scoped>
.page-usage-button {
  display: flex;
  flex: 0 0 40px;
  align-items: center;
  justify-content: center;
  align-self: center;
  width: 40px;
  height: 36px;
  padding: 0;
  border: 0;
  background: transparent;
  color: inherit;
  box-shadow: none;

  &:hover:not(:disabled) {
    background: rgb(255 255 255 / 12%);
    box-shadow: none;
    transform: none;
  }
}
</style>
