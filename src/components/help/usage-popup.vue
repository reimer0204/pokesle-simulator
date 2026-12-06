<script setup lang="ts">
import UsageContent from './usage-content.vue';
import type { UsageGuide } from '../../data/usage-guide';

const props = defineProps<{ guide?: UsageGuide }>();
const emit = defineEmits(['close']);
const popup = ref<{ $el: HTMLElement } | null>(null);
const title = computed(() => (props.guide ? `${props.guide.name}の使い方` : '使い方の概要'));

onMounted(() => popup.value?.$el.focus());

function trapFocus(event: KeyboardEvent) {
  if (event.key !== 'Tab') return;
  const root = event.currentTarget as HTMLElement;
  const targets = Array.from(root.querySelectorAll<HTMLElement>('button, a[href]'));
  const first = targets[0];
  const last = targets[targets.length - 1];
  if (!first || !last) return;
  if (event.shiftKey && (document.activeElement === first || document.activeElement === root)) {
    event.preventDefault();
    last.focus();
  } else if (
    !event.shiftKey &&
    (document.activeElement === last || document.activeElement === root)
  ) {
    event.preventDefault();
    first.focus();
  }
}
</script>

<template>
  <PopupBase
    ref="popup"
    class="usage-popup"
    role="dialog"
    aria-modal="true"
    :aria-label="title"
    tabindex="-1"
    @keydown="trapFocus"
    @keydown.esc.stop="emit('close')"
    @close="emit('close')"
  >
    <template #header>
      <div class="usage-popup-header">
        <h2>{{ title }}</h2>
        <FormButton type="button" aria-label="使い方を閉じる" @click="emit('close')">
          閉じる
        </FormButton>
      </div>
    </template>
    <template #bodyWrapper>
      <div class="usage-popup-body">
        <UsageContent
          :guide="guide"
          :show-title="false"
          :show-page-link="false"
          @navigate="emit('close')"
        />
        <p class="usage-page-link">
          <router-link
            :to="{ path: '/usage', query: guide ? { section: guide.id } : {} }"
            @click="emit('close')"
          >
            使い方ページで見る
          </router-link>
        </p>
      </div>
    </template>
  </PopupBase>
</template>

<style lang="scss" scoped>
.usage-popup {
  display: flex;
  flex-direction: column;
  width: 850px;
  max-height: calc(100dvh - 140px);
  overflow: hidden;
}

.usage-popup-header {
  display: flex;
  flex: 0 0 auto;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 8px 10px;
  border-bottom: 1px solid var(--color-line);
  background: var(--color-primary-soft);

  h2 {
    margin: 0;
    color: var(--color-primary-strong);
    font-size: 16px;
  }
}

.usage-popup-body {
  min-height: 0;
  overflow-y: auto;
  padding: 12px;
}

.usage-page-link {
  margin: 16px 0 0;
}

@media (max-width: 600px), (max-width: 900px) and (max-height: 500px) {
  .usage-popup {
    max-height: calc(100dvh - 8px);
    overflow: hidden;
  }
}
</style>
