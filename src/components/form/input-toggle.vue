<script setup lang="ts" generic="T extends string | number | boolean">
const props = defineProps<{
  modelValue: T;
  options: { value: T; label: string; disabled?: boolean }[];
  disabled?: boolean;
  wrap?: boolean;
}>();
const emit = defineEmits<{
  'update:modelValue': [value: T];
}>();

function select(value: T) {
  if (!props.disabled && value !== props.modelValue) emit('update:modelValue', value);
}
</script>

<template>
  <div class="input-toggle" :class="{ wrap }" role="group">
    <FormButton
      v-for="option in options"
      :key="String(option.value)"
      type="button"
      :aria-pressed="modelValue === option.value"
      :disabled="disabled || option.disabled"
      @click="select(option.value)"
    >
      {{ option.label }}
    </FormButton>
  </div>
</template>

<style lang="scss" scoped>
.input-toggle {
  display: inline-flex;
  flex: 0 0 auto;
  align-items: stretch;

  .form-button {
    border-color: var(--color-line);
    border-radius: 0;
    background-color: var(--color-surface);
    color: var(--color-muted);
    white-space: nowrap;

    &:first-child {
      border-radius: 6px 0 0 6px;
    }
    &:last-child {
      border-radius: 0 6px 6px 0;
    }
    &:only-child {
      border-radius: 6px;
    }
    & + .form-button {
      border-left: 0;
    }
    &[aria-pressed='true'] {
      background-color: var(--color-execute);
      color: #fff;

      &:hover:not(:disabled) {
        background-color: var(--color-execute-strong);
      }
    }
    &:hover:not(:disabled) {
      background-color: var(--color-primary-soft);
      transform: none;
    }
    &:disabled {
      opacity: 0.5;
      box-shadow: none;
    }
  }

  &.wrap {
    flex-wrap: wrap;
    gap: 5px;
    max-width: 100%;

    .form-button {
      min-width: 0;
      border: 1px solid var(--color-line);
      border-radius: 6px;
      white-space: normal;
      overflow-wrap: anywhere;
    }
  }
}
</style>
