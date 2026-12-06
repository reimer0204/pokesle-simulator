<script setup lang="ts">
import { useRoute } from 'vue-router';
import UsageContent from '../components/help/usage-content.vue';
import { guideList } from '../data/usage-guide';

const route = useRoute();

const selectedGuide = computed(() => guideList.find((guide) => guide.id === route.query.section));
const detailPane = ref<HTMLElement | null>(null);

watch(selectedGuide, () => {
  if (detailPane.value) detailPane.value.scrollTop = 0;
});
</script>

<template>
  <div class="usage-page">
    <nav class="guide-menu" aria-label="使い方の項目">
      <SettingSectionTitle>使い方</SettingSectionTitle>
      <router-link
        to="/usage"
        class="guide-link"
        :class="{ active: !selectedGuide }"
        :aria-current="!selectedGuide ? 'page' : undefined"
      >
        概要
      </router-link>
      <router-link
        v-for="guide in guideList"
        :key="guide.id"
        :to="{ path: '/usage', query: { section: guide.id } }"
        class="guide-link"
        :class="{ active: selectedGuide?.id === guide.id }"
        :aria-current="selectedGuide?.id === guide.id ? 'page' : undefined"
      >
        {{ guide.name }}
      </router-link>
    </nav>

    <section ref="detailPane" class="guide-detail" aria-label="使い方の本文">
      <UsageContent :guide="selectedGuide" />
    </section>
  </div>
</template>

<style lang="scss" scoped>
.usage-page {
  display: grid;
  grid-template-columns: minmax(190px, 280px) minmax(0, 1fr);
  height: 100%;
  min-height: 0;
  gap: 10px;
}

.guide-menu,
.guide-detail {
  min-width: 0;
  min-height: 0;
  overflow-y: auto;
  border: 1px solid var(--color-line);
  border-radius: 7px;
  background: var(--color-surface);
}

.guide-menu {
  display: flex;
  flex-direction: column;
  gap: 4px;
  padding: 8px;
}

.guide-link {
  display: block;
  padding: 6px 8px;
  border-radius: 5px;
  color: inherit;
  text-decoration: none;

  &:hover {
    background: var(--color-primary-soft);
  }

  &.active {
    background: var(--color-mint-soft);
    color: var(--color-primary-strong);
    font-weight: bold;
  }
}

.guide-detail {
  padding: 16px;
}

@media (max-width: 600px), (max-width: 900px) and (max-height: 500px) {
  .usage-page {
    grid-template-columns: 1fr;
    grid-template-rows: minmax(150px, 35%) minmax(0, 1fr);
  }
}
</style>
