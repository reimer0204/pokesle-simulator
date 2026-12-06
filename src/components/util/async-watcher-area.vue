<script setup>
import loadingImage from '../../img/loading.gif';

let props = defineProps({
  asyncWatcher: { type: Object, required: true },
});

const spriteSetRandom = ref(0);
const isShiny = ref(false);
const imageSize = reactive({ width: 32, height: 16 });
const spriteStyle = computed(() => {
  const setColumns = Math.max(1, Math.floor(imageSize.width / 32));
  const setRows = Math.max(1, Math.floor(imageSize.height / 16));
  const setIndex = Math.floor(spriteSetRandom.value * setColumns * setRows);
  const column = (setIndex % setColumns) * 2 + (isShiny.value ? 1 : 0);
  const row = Math.floor(setIndex / setColumns);
  return {
    width: `${imageSize.width * 4}px`,
    height: `${imageSize.height * 4}px`,
    transform: `translate(${-64 * column}px, ${-64 * row}px)`,
  };
});

function updateImageSize(event) {
  imageSize.width = event.currentTarget.naturalWidth;
  imageSize.height = event.currentTarget.naturalHeight;
}

watch(
  () => props.asyncWatcher.executing,
  (executing) => {
    if (executing) {
      // セットの抽選と色違いの抽選を分け、セット数が増えても色違いは5%に保つ。
      spriteSetRandom.value = Math.random();
      isShiny.value = Math.random() < 0.05;
    }
  },
  { immediate: true },
);
</script>

<template>
  <div class="async-watcher-area">
    <slot></slot>

    <div v-if="props.asyncWatcher.executing" class="progress">
      <div class="loading-sprite" aria-hidden="true">
        <img
          :src="loadingImage"
          alt=""
          :draggable="false"
          :style="spriteStyle"
          @load="updateImageSize"
        />
      </div>
      <div class="name" v-if="props.asyncWatcher.name">{{ props.asyncWatcher.name }}</div>
      <div class="progress-bar">
        <div
          class="progress-bar-white"
          :style="{
            width: `${props.asyncWatcher.progress * 100}%`,
          }"
        ></div>
      </div>
    </div>
  </div>
</template>

<style lang="scss" scoped>
.async-watcher-area {
  position: relative;

  .progress {
    display: flex;
    flex-direction: column;
    justify-content: center;
    align-items: center;
    gap: 10px;

    position: absolute;
    inset: 0;
    background-color: #0003;
    z-index: 9999;

    .name {
      color: #fff;
      font-weight: bold;
      white-space: pre-wrap;
      background-color: rgba(0, 0, 0, 0.5);
      padding: 10px;
      border-radius: 5px;
    }

    .loading-sprite {
      flex: 0 0 auto;
      width: 64px;
      height: 64px;
      overflow: hidden;

      img {
        display: block;
        max-width: none;
        image-rendering: pixelated;
      }
    }

    .progress-bar {
      width: 200px;
      height: 8px;
      border-radius: 4px;
      background-color: rgba(0, 0, 0, 0.5);
      overflow: hidden;

      .progress-bar-white {
        height: 100%;
        background-color: #fff;
      }
    }
  }
}
</style>
