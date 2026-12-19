<script setup lang="ts">
import FormButton from '@/components/form/form-button.vue';

const props = defineProps<{
  modelValue: string | string[];
}>();
const emits = defineEmits(['update:modelValue']);

const rowList = [
  {
    name: 'おてスピ',
    natureList: ['がんばりや', 'さみしがり', 'いじっぱり', 'やんちゃ', 'ゆうかん'],
  },
  {
    name: 'げんき',
    natureList: ['ずぶとい', 'すなお', 'わんぱく', 'のうてんき', 'のんき'],
  },
  {
    name: '食材確率',
    natureList: ['ひかえめ', 'おっとり', 'てれや', 'うっかりや', 'れいせい'],
  },
  {
    name: 'スキル確率',
    natureList: ['おだやか', 'おとなしい', 'しんちょう', 'きまぐれ', 'なまいき'],
  },
  { name: 'EXP', natureList: ['おくびょう', 'せっかち', 'ようき', 'むじゃき', 'まじめ'] },
];

// 行・列の見出しでは対角線の無補正を除く。
const rows = rowList.map((row, i) => ({
  ...row,
  group: row.natureList.filter((_, j) => i !== j),
}));
const columns = rowList.map(({ name }, j) => ({
  name,
  group: rowList.map(row => row.natureList[j]).filter((_, i) => i !== j),
}));
const multiple = computed(() => Array.isArray(props.modelValue));
const selected = computed(() =>
  new Set(Array.isArray(props.modelValue) ? props.modelValue : [props.modelValue]),
);

function isGroupSelected(names: string[]) {
  return names.every(name => selected.value.has(name));
}

function setAll(checked: boolean) {
  emits('update:modelValue', checked ? rowList.flatMap(row => row.natureList) : []);
}

function toggle(names: string[]) {
  if (!multiple.value) {
    emits('update:modelValue', names[0]);
    return;
  }
  const next = new Set(selected.value);
  const remove = isGroupSelected(names);
  for (const name of names) {
    if (remove) next.delete(name);
    else next.add(name);
  }
  emits('update:modelValue', [...next]);
}
</script>

<template>
  <div class="nature-select" :class="{ multiple }">
    <div v-if="multiple" class="flex-row-start-center gap-10px mb-5px">
      <FormButton @click="setAll(true)">全選択</FormButton>
      <FormButton @click="setAll(false)">全解除</FormButton>
    </div>
    <table>
      <thead>
        <tr>
          <th class="corner"><span class="up">▲▲</span><span class="down">▼▼</span></th>
          <th v-for="column in columns" :key="column.name" scope="col">
            <FormButton
              v-if="multiple"
              class="execute"
              :aria-label="column.name + '下降'"
              :aria-pressed="isGroupSelected(column.group)"
              :class="{ selected: isGroupSelected(column.group) }"
              @click="toggle(column.group)"
            >{{ column.name }}</FormButton>
            <template v-else>{{ column.name }}</template>
          </th>
        </tr>
      </thead>
      <tbody>
        <tr v-for="row in rows" :key="row.name">
          <th scope="row">
            <FormButton
              v-if="multiple"
              class="important"
              :aria-label="row.name + '上昇'"
              :aria-pressed="isGroupSelected(row.group)"
              :class="{ selected: isGroupSelected(row.group) }"
              @click="toggle(row.group)"
            >{{ row.name }}</FormButton>
            <template v-else>{{ row.name }}</template>
          </th>
          <td v-for="name in row.natureList" :key="name">
            <FormButton
              :class="{ selected: selected.has(name) }"
              :aria-pressed="selected.has(name)"
              @click="toggle([name])"
              >{{ name }}</FormButton
            >
          </td>
        </tr>
      </tbody>
    </table>
  </div>
</template>

<style lang="scss" scoped>
.nature-select {
  max-width: 100%;
  overflow: hidden;
}

.multiple {
  flex-shrink: 0;
  overflow-x: auto;
  table {
    min-width: 360px;
  }
  th {
    padding: 0;
    font-size: inherit;
  }
  table button {
    padding-inline: 0;
  }
}

table {
  width: 100%;
  table-layout: fixed;
  border-collapse: separate;
  border-spacing: 2px;
  text-align: center;
}

th {
  white-space: pre-line;
  font-size: 85%;
  line-height: 1.25;
}

thead th {
  color: var(--color-execute);
}
tbody th {
  color: var(--color-danger);
}
.corner {
  position: relative;
  background: linear-gradient(
    to top right,
    transparent calc(50% - 0.5px),
    var(--color-line) 50%,
    transparent calc(50% + 0.5px)
  );

  span {
    position: absolute;
    font-size: 75%;
  }
  .up {
    bottom: 2px;
    left: 3px;
    color: var(--color-danger);
  }
  .down {
    top: 2px;
    right: 3px;
    color: var(--color-execute);
  }
}

td {
  padding: 0;
}
table button {
  width: 100%;
  min-width: 0;
  padding-right: 2px;
  padding-left: 2px;
  white-space: nowrap;
}

.nature-select :deep(button.selected) {
  background: var(--color-mint);

  &:hover:not(:disabled) {
    background: var(--color-mint);
  }
}

@media (max-width: 600px), (max-width: 900px) and (max-height: 500px) {
  table {
    border-spacing: 1px;
  }
  th {
    font-size: 75%;
  }
  table button {
    padding: 1px 0;
    font-size: 70%;
    white-space: nowrap;
  }
}
</style>
