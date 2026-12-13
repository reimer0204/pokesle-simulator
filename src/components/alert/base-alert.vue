<script setup lang="ts">
import { mdiClose } from '@mdi/js';

withDefaults(defineProps<{ closable?: boolean; closeLabel?: string }>(), {
  closeLabel: '閉じる',
});
defineEmits<{ close: [] }>();
</script>

<template>
  <div class="base-alert" :class="{ closable }">
    <slot />
    <FormButton
      v-if="closable"
      type="button"
      class="alert-close"
      :title="closeLabel"
      :aria-label="closeLabel"
      @click.stop="$emit('close')"
    >
      <svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor" aria-hidden="true">
        <path :d="mdiClose" />
      </svg>
    </FormButton>
  </div>
</template>

<style lang="scss" scoped>
.base-alert {
  padding: 8px 10px;
  border-radius: 7px;

  border: 1px solid #c2cadc;
  border-left: 4px solid var(--color-primary);
  background-color: var(--color-primary-soft);
  color: var(--color-primary-strong);

  &.closable {
    position: relative;
    padding-right: 38px;
    min-height: 16px;
  }

  .alert-close {
    position: absolute;
    inset: 0 3px 0 auto;
    margin: auto 0;
    display: grid;
    place-items: center;
    width: 30px;
    height: 30px;
    padding: 0;
    border: none;
    color: inherit;
    background: transparent;
    box-shadow: none;

    &:hover:not(:disabled) {
      background: var(--color-surface);
      box-shadow: none;
      transform: none;
    }
  }
}
</style>
