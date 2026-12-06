<script setup lang="ts">
import { Food } from '@/data/food_and_cooking';

const props = defineProps<{
  modelValue: string | null;
  foodList: string[];
  foodNumList?: (number | null)[];
  allowUnselect?: boolean;
}>();
const emits = defineEmits(['update:modelValue']);

function selectFood(food: string) {
  emits('update:modelValue', props.allowUnselect && props.modelValue === food ? null : food);
}
</script>

<template>
  <div class="food-icon-select" role="radiogroup" aria-label="食材を選択">
    <div
      v-for="(food, index) in props.foodList"
      :key="food"
      class="food-icon"
      :class="{ selected: props.modelValue === food }"
      role="radio"
      :aria-checked="props.modelValue === food"
      :title="food"
      @click="selectFood(food)"
    >
      <img :src="Food.map[food].img" :alt="food" />
      <span v-if="props.foodNumList?.[index] != null" class="food-num">
        {{ props.foodNumList[index] }}
      </span>
    </div>
    <div v-if="props.foodList.length == 0" class="food-icon"></div>
  </div>
</template>

<style lang="scss" scoped>
.food-icon-select {
  display: flex;
  flex-wrap: wrap;
  gap: 5px;
}

.food-icon {
  position: relative;
  display: flex;
  align-items: center;
  justify-content: center;
  width: 36px;
  height: 36px;
  padding: 2px;
  border: 1px solid var(--color-line);
  border-radius: 6px;
  background: #fff;
  cursor: pointer;

  &:hover {
    background: var(--color-mint-soft);
  }
  &.selected {
    border: 2px solid var(--color-mint);
    background: var(--color-mint-soft);
  }

  img {
    width: 29px;
    height: 29px;
    object-fit: contain;
  }
}

.food-num {
  position: absolute;
  right: 1px;
  bottom: 0;
  color: var(--color-ink);
  font-size: 10px;
  font-weight: bold;
  line-height: 1;
  text-shadow:
    1px 1px #fff,
    -1px -1px #fff,
    1px -1px #fff,
    -1px 1px #fff;
  pointer-events: none;
}
</style>
