<script setup lang="ts">
import TabList from '@/components/tab-list.vue';
import { useRoute } from 'vue-router';

const route = useRoute();

defineProps({
  skillCheckList: { type: Object as () => Record<string, any>, required: true },
  promisedEvaluateTable: { type: Object as () => Record<string, any>, required: true },
});
</script>

<template>
  <div class="page">
    <TabList class="flex-00">
      <router-link to="/check-list/skill">チェックリスト</router-link>
      <router-link
        to="/check-list/skill/graph"
        :class="{ active: route.path.startsWith('/check-list/skill/graph') }"
      >
        グラフ
      </router-link>
    </TabList>
    <router-view
      :skillCheckList="skillCheckList"
      :promisedEvaluateTable="promisedEvaluateTable"
      class="mt-10px flex-110"
    />
  </div>
</template>

<style lang="scss" scoped>
.page {
  display: flex;
  flex-direction: column;
  min-height: 0;
  min-width: 0;
}
</style>
