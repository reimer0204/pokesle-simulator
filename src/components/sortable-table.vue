<script setup>
import { mdiSortReverseVariant, mdiSortVariant, mdiSort } from '@mdi/js';
import TableColumnFilter from './table-column-filter.vue';

const sortIconMap = {
  0: { path: mdiSort, label: '未設定' },
  1: { path: mdiSortReverseVariant, label: '昇順' },
  '-1': { path: mdiSortVariant, label: '降順' },
};

const props = defineProps({
  dataList: { type: Array },
  columnList: { type: Array, default: () => [] },
  fixColumn: { type: Number, default: 0 },
  setting: { type: Object, default: () => ({}) },
  initialFilters: { type: Object, default: () => ({}) },
  pager: { type: Number, default: null },
  scroll: { type: Boolean, default: false },
  disabledColumn: { type: Function, default: null },
  grid: { type: Number, default: null },
  selectedField: { type: String, default: null },
  sortColor: { type: Boolean, default: true },
})
const emits = defineEmits(['clickRow', 'update:setting', 'update:filters'])
const filters = reactive({ ...props.initialFilters });

// セルごとにIntl.NumberFormatを作らず、同じ小数桁数の列で再利用する。
const numberFormatterMap = new Map();
function formatNumber(value, fixed = 0) {
  // toFixed後にNumberへ戻す従来の丸め順序（負のゼロを含む）を維持する。
  const rounded = Number(value.toFixed(fixed));
  let formatter = numberFormatterMap.get(fixed);
  if (!formatter) {
    formatter = new Intl.NumberFormat(undefined, {
      minimumFractionDigits: fixed,
      maximumFractionDigits: fixed,
    });
    numberFormatterMap.set(fixed, formatter);
  }
  return formatter.format(rounded);
}

function setFilter(key, value) {
  if (value == null) delete filters[key];
  else filters[key] = value;
  page.value = 0;
  emits('update:filters', { ...filters });
}

const page = ref(0);
const pageMax = computed(() => {
  if (props.pager == null) return null;
  return Math.ceil(filteredDataList.value.length / props.pager);
})
const pageLinkList = computed(() => {
  if (props.pager == null) return null;

  let result = [];
  for(let i = 0; i < pageMax.value; i++) {
    result.push(i)
  }

  return result;
})

const sortInfo = ref(props.setting?.sort ?? []);
const editMode = ref(false);
const hiddenColumn = reactive(new Set(props.setting?.hiddenColumn ?? []));

// プリセット等から列の表示設定を切り替えた場合も、内部の非表示状態へ反映する。
watch(() => props.setting?.hiddenColumn, (keys) => {
  hiddenColumn.clear();
  for (const key of keys ?? []) hiddenColumn.add(key);
}, { deep: true });

watch(() => props.columnList, () => {
  sortInfo.value = sortInfo.value.filter(sort => columnMap.value[sort.key] !== undefined);
  for (const key of Object.keys(filters)) {
    if (!columnMap.value[key]?.filter) setFilter(key, null);
  }
})

const columnMap = computed(() => {
  let result = {};
  for(let column of props.columnList) {
    result[column.key] = column;
  }
  return result;
})

const katakanaVowelMap = new Map([
  ...'アァカガサザタダナハバパマヤャラワヮヵ'.split('').map(x => [x, 'ア']),
  ...'イィキギシジチヂニヒビピミリヰ'.split('').map(x => [x, 'イ']),
  ...'ウゥクグスズツヅヌフブプムユュルヴ'.split('').map(x => [x, 'ウ']),
  ...'エェケゲセゼテデネヘベペメレヱヶ'.split('').map(x => [x, 'エ']),
  ...'オォコゴソゾトドノホボポモヨョロヲヲ'.split('').map(x => [x, 'オ']),
])

function convertKatakanaForSort(text) {
  let result = '';
  for (const character of String(text).normalize('NFD')) {
    if (character === '゙' || character === '゚') continue;

    if (character === 'ー') {
      result += katakanaVowelMap.get(result.at(-1)) ?? character;
    } else {
      result += character;
    }
  }
  return result;
}

const convertedDataList = computed(() => {
  return props.dataList.map(data => {
    let newData = { $original: data, $clone: { ...data }, $sortKey: {} };

    for(let column of props.columnList) {
      if (column.convert) {
        newData.$clone[column.key] = column.convert(newData.$clone);
      }
    }

    if (props.disabledColumn) {
      newData.$disabled = props.disabledColumn(data);
    }

    return newData;
  })
})

function getSortKey(data, column) {
  let value = data.$clone[column.key];
  return column.type === String ? convertKatakanaForSort(value ?? '') : value || 0;
}

// 列のconvert後の値を使い、列間はAND・複数選択の選択肢間はORで絞り込む。
const filteredDataList = computed(() => convertedDataList.value.filter(data => {
  return Object.entries(filters).every(([key, filter]) => {
    const column = columnMap.value[key];
    if (!column?.filter) return true;
    const value = data.$clone[key];
    if (column.filter.type === 'range') {
      return typeof value === 'number' && Number.isFinite(value)
        && value >= filter.min && value <= filter.max;
    }
    if (column.filter.type === 'flags') {
      return column.filter.fields.every(({ key, test }) =>
        filter[key] == null || test(data.$original, value) === filter[key],
      );
    }
    return filter.includes(value);
  });
}));

watch(pageMax, max => {
  page.value = Math.max(0, Math.min(page.value, (max ?? 1) - 1));
});

// ソートしたデータ
const allSortedDataList = computed(() => {
  if (!sortInfo.value?.length) return filteredDataList.value;

  for(let data of filteredDataList.value) {
    for(let sort of sortInfo.value) {
      let column = columnMap.value[sort.key];
      if (column) data.$sortKey[sort.key] = getSortKey(data, column);
    }
  }

  return filteredDataList.value.toSorted((a, b) => {
    for(let sort of sortInfo.value) {
      if ((a.$sortKey[sort.key]) > (b.$sortKey[sort.key])) return sort.direction;
      if ((a.$sortKey[sort.key]) < (b.$sortKey[sort.key])) return -sort.direction;
    }
    return 0;
  });
})

const sortedDataList = computed(() => {
  if (!props.pager) return allSortedDataList.value;
  return allSortedDataList.value.slice(props.pager * page.value, props.pager * (page.value + 1))
})

const sortMinmax = computed(() => {
  let minmax = {};
  for(let data of allSortedDataList.value) {
    for(let sort of sortInfo.value) {
      if(columnMap.value[sort.key]?.type == Number || columnMap.value[sort.key]?.percent) {
        minmax[sort.key] ??= { min: data.$sortKey[sort.key], max: data.$sortKey[sort.key] };
        minmax[sort.key].min = Math.min(minmax[sort.key].min, data.$sortKey[sort.key] ?? 0)
        minmax[sort.key].max = Math.max(minmax[sort.key].max, data.$sortKey[sort.key] ?? 0)
      }
    }
  }
  return minmax;
})

const sortColors = computed(() => {
  if (!sortInfo.value?.length || !props.sortColor) return [];

  let sringColorMap = new Map();
  return sortedDataList.value.map(data => {
    let colors = {};
    for(let sort of sortInfo.value) {
      if (columnMap.value[sort.key] == null) continue;
      let color;
      if(columnMap.value[sort.key].type == Number || columnMap.value[sort.key].percent) {
        let rate =
          (data.$clone[sort.key] - sortMinmax.value[sort.key].min) /
          (sortMinmax.value[sort.key].max - sortMinmax.value[sort.key].min)
        color = `hsl(${rate * 120}deg 90% 95%)`
      } else {
        let text = String(data.$clone[sort.key] ?? '');
        color = sringColorMap.get(text)
        if (color == null) {
          let code = text.split('').reduce((a, x) => a ^ x.charCodeAt(0), 0);
          color = `hsl(${code}deg 90% 95%)`
          sringColorMap.set(text, color)
        }
      }
      colors[sort.key] = color;
    }
    return colors;
  })
})

const sortInfoMap = computed(() => {
  let result = {};
  for(let sort of sortInfo.value) {
    result[sort.key] = sort.direction;
  }
  return result;
})

function setSort(event, key) {
  const firstDirection = columnMap.value[key]?.sortDescendingFirst ? -1 : 1;
  if (event.shiftKey) {
    if (sortInfo.value.length && sortInfo.value[sortInfo.value.length - 1].key == key) {
      if(sortInfo.value[sortInfo.value.length - 1].direction == firstDirection) {
        sortInfo.value[sortInfo.value.length - 1].direction = -firstDirection;
      }
      else sortInfo.value.pop();

    } else {
      sortInfo.value = sortInfo.value.filter(x => x.key != key);
      sortInfo.value.push({
        key,
        direction: firstDirection,
      })
    }
  } else {
    if (sortInfo.value[0]?.key != key) sortInfo.value = [{ key, direction: firstDirection }]
    else if(sortInfo.value[0].direction == firstDirection) sortInfo.value = [{ key, direction: -firstDirection }]
    else sortInfo.value = [];
  }

  emits('update:setting', {
    sort: sortInfo.value,
    hiddenColumn: [...hiddenColumn],
  })
}

function clearSort(key) {
  sortInfo.value = sortInfo.value.filter(x => x.key != key);

  emits('update:setting', {
    sort: sortInfo.value,
    hiddenColumn: [...hiddenColumn],
  })
}

const columnLeftList = ref([]);
const thList = ref([])
let columnResizeObserver;
let observedHeaderSet = new Set();

function getColumnLeft() {
  try {
    let newColumnLeftList = [];
    let sum = 0;
    for(let e of thList.value) {
      newColumnLeftList.push(`${sum}px`);
      let { width, left, right } = e.getBoundingClientRect()
      sum += right - left;
    }

    if (newColumnLeftList.length != columnLeftList.value.length || newColumnLeftList.some((x, i) => x != columnLeftList.value[i])) {
      columnLeftList.value = newColumnLeftList;
    }
  } catch(e) {
    // ignore
  }
}

function updateColumnObserver() {
  if (!columnResizeObserver) return;

  let headerSet = new Set(thList.value);
  for(let header of observedHeaderSet) {
    if (!headerSet.has(header)) columnResizeObserver.unobserve(header);
  }
  for(let header of headerSet) {
    if (!observedHeaderSet.has(header)) columnResizeObserver.observe(header);
  }
  observedHeaderSet = headerSet;
}

function updateColumnLayout() {
  updateColumnObserver();
  getColumnLeft();
}

const enableColumnList = computed(() => {
  let columnList = props.columnList;

  if (!editMode.value) {
    columnList = columnList.filter(column => {
      return !hiddenColumn.has(column.key)
    })
  }

  return columnList;
})
const enableColumnListLength = computed(() => enableColumnList.value.length)

watch(enableColumnList, () => {
  nextTick(updateColumnLayout)
}, { flush: 'post' })

onMounted(() => {
  columnResizeObserver = new ResizeObserver(getColumnLeft);
  nextTick(updateColumnLayout)
})

onBeforeUnmount(() => {
  columnResizeObserver?.disconnect();
})

function toggleHiddenColumn(key) {
  if(hiddenColumn.has(key)) {
    hiddenColumn.delete(key)
  } else if (enableColumnList.value.length) {
    hiddenColumn.add(key)
  }

  emits('update:setting', {
    sort: sortInfo.value,
    hiddenColumn: [...hiddenColumn],
  })
}

function onClickRow(event, data) {
  // クリックされたのがinputやbuttonなどの操作可能な要素であれば、行のクリックイベントを発火させない
  if (event.target.closest('input, button, select, textarea, a')) {
    return;
  }
  emits('clickRow', data.$original)
}

</script>

<template>
  <div class="sortable-table">
    <div :class="{ scroll: props.scroll }">
      <table>
        <thead>
          <tr>
            <th v-for="(column, i) in enableColumnList" ref="thList"
              :class="[column.class, { 'fix-column': i < props.fixColumn, hidden: editMode && hiddenColumn.has(column.key) }]"
              :style="{ left: i < props.fixColumn ? columnLeftList[i] : null }"
              @contextmenu.prevent.stop="editMode = !editMode"
            >
              <slot :name="`header.${column.template ?? column.key}`" v-bind="{ column }">
                <div>
                  <template v-if="column.img"><img :src="column.img"></template>
                  <template v-else>{{ column.name }}</template>
                </div>
              </slot>

              <template v-if="editMode">
                <svg viewBox="0 0 100 100" width="14" @click="toggleHiddenColumn(column.key)">
                  <path d="M10,50L90,50" stroke="#FFF" stroke-width="20" />
                  <path d="M50,10L50,90" stroke="#FFF" stroke-width="20" v-if="hiddenColumn.has(column.key)" />
                </svg>
              </template>
              <div v-else class="flex-row-start-center">
                <TableColumnFilter
                  v-if="column.filter"
                  :key="column.key"
                  :column="column"
                  :model-value="filters[column.key]"
                  @update:model-value="setFilter(column.key, $event)"
                >
                  <template #option="scope">
                    <slot :name="`filter.${column.template ?? column.key}`" v-bind="scope">
                      {{ scope.option.label ?? scope.option.value }}
                    </slot>
                  </template>
                </TableColumnFilter>
                <svg
                  viewBox="0 0 24 24"
                  width="14"
                  height="14"
                  role="button"
                  tabindex="0"
                  :aria-label="`${column.name}のソート：${sortIconMap[sortInfoMap[column.key] ?? 0].label}`"
                  @click="setSort($event, column.key)"
                  @keydown.enter.prevent="setSort($event, column.key)"
                  @keydown.space.prevent="setSort($event, column.key)"
                  @contextmenu.prevent.stop="clearSort(column.key)"
                >
                  <title>{{ column.name }}のソート：{{ sortIconMap[sortInfoMap[column.key] ?? 0].label }}</title>
                  <path
                    :d="sortIconMap[sortInfoMap[column.key] ?? 0].path"
                    fill="currentColor"
                    :opacity="sortInfoMap[column.key] ? 1 : 0.45"
                  />
                </svg>
              </div>
            </th>
          </tr>
        </thead>

        <tbody>
          <tr v-for="(data, j) in sortedDataList" :class="{
            disabled: data.$disabled,
          }">
            <td v-for="(column, i) in enableColumnList"
              :class="[column.class, { number: column.type == Number || column.percent, 'fix-column': i < props.fixColumn }]"
              :style="{
                left: columnLeftList[i],
                backgroundColor: sortColors[j]?.[column.key] ?? (props.selectedField && data.$original[props.selectedField] ? '#FDD' : null),
                borderBottomWidth: j > 0 && props.grid && ((j + (props.pager != null ? page * props.pager : 0)) % props.grid) == (props.grid - 1)
                  ? '2px' : null,
              }"
              @click="onClickRow($event, data)"
            >
              <slot :name="column.template ?? column.key" v-bind="{ data: data.$original, column, value: data.$original[column.key], key: column.key, isFiltered: Object.keys(filters).length > 0 }">
                <template v-if="column.percent">
                  {{ data.$clone[column.key] != null ? `${(data.$clone[column.key] * 100).toFixed(column.fixed ?? 1)}%` : null }}
                </template>
                <template v-else-if="column.type == Number">
                  <template v-if="data.$clone[column.key] != null">
                    {{ formatNumber(data.$clone[column.key], column.fixed ?? 0) }}
                  </template>
                </template>
                <template v-else-if="column.type == Boolean">
                  <template v-if="data.$clone[column.key]">◯</template>
                </template>
                <template v-else>
                  {{ data.$clone[column.key] }}
                </template>
              </slot>
            </td>
          </tr>
        </tbody>

      </table>
    </div>

    <div v-if="pageLinkList != null" class="pager">
      <div class="move prev" @click="page = Math.max(page - 1, 0)">
        <svg viewBox="0 0 100 100"><path d="M70,20L40,50L70,80" /></svg> Prev
      </div>

      <div class="page" v-for="pageLink in pageLinkList" @click="page = pageLink" :class="{ active: page == pageLink }">
        {{ pageLink + 1 }}
      </div>

      <div class="move next" @click="page = Math.min(page + 1, pageMax - 1)">
        Next <svg viewBox="0 0 100 100"><path d="M30,20L60,50L30,80" /></svg>
      </div>
    </div>
  </div>
</template>

<style lang="scss" scoped>

.sortable-table {
  display: flex;
  flex-direction: column;

  .scroll {
    flex: 1 1 0;
    overflow: scroll;
    position: relative;

    & > table {
      position: absolute;
    }
  }

  table {
    display: grid;
    // sticky列の固定範囲はtable本体の幅までなので、全列の合計幅をtableにも持たせる。
    // 表示領域幅のままだと、それを超えて横スクロールした時点で固定列まで流れてしまう。
    min-width: max-content;
    grid-template-columns: repeat(v-bind(enableColumnListLength), max-content);
    gap: 0;
    // white-space: nowrap;
    // border-collapse: collapse;

    & > thead, & > tbody {
      display: contents;

      & > tr {
        display: contents;

        & > .fix-column {
          position: sticky;
          left: 0;
          z-index: 1;
        }
      }
    }

    & > thead > tr > th {
      position: sticky;
      top: 0;
      z-index: 1;
      user-select: none;

      &.fix-column {
        z-index: 2;
      }

      &.hidden {
        opacity: 0.5;
      }

      img {
        max-width: 2em;
        max-height: 2em;
      }

      svg {
        flex: 0 0 auto;
      }
      svg:hover {
        background-color: #FFF4;
      }
    }

    & > thead, & > tbody {
      & > tr {

        & > th, & > td {
          padding: 3px 5px;
          background-color: var(--color-surface);
          white-space: pre-line;
          vertical-align: middle;

          &.number {
            text-align: right;
            justify-content: end;;
          }
        }

        &:nth-child(odd) > td {
          background-color: var(--color-surface-subtle);
        }

        &.disabled > td {
          background-color: #DDD !important;
        }
      }
    }

    & > thead  > tr > th {
      display: flex;
      gap: 5px;
      background-color: var(--color-primary-strong);
      // background-color: #b6c9f1;
      border: 1px solid #FFF;
      color: #FFF;
      justify-content: center;
      align-items: center;
      text-align: center;
    }

    & > tbody  > tr > td {
      display: flex;
      justify-content: left;
      align-items: center;
      border-bottom: 1px solid var(--color-line);

      &:has(~ :hover), &:hover, &:hover ~ td {
        background-color: var(--color-mint-soft);
      }
    }
  }

  .pager {
    display: flex;
    justify-content: center;
    gap: 5px;

    position: sticky;
    bottom: 0;
    left: 0;
    right: 0;
    z-index: 3;

    color: var(--color-muted);
    background-color: var(--color-surface);
    border-top: 1px solid var(--color-line);
    padding: 0.5em;
    user-select: none;

    .page {
      display: flex;
      justify-content: center;
      align-items: center;
      width: 2em;
      height: 2em;
      border-radius: 50%;
      cursor: pointer;

      &:hover {
        background-color: var(--color-primary-soft);
      }

      &.active {
        background-color: var(--color-primary);
        color: #FFF;
      }
    }

    .move {
      height: 2em;
      display: flex;
      justify-content: center;
      align-items: center;
      font-weight: bold;

      svg {
        width: 1em;
        height: 1em;

        path {
          stroke-width: 20;
          stroke: #888;
          fill: none;
        }
      }

      &.prev {
        margin-right: auto;
      }

      &.next {
        margin-left: auto;
      }
    }
  }
}
</style>

<style lang="scss" scoped>
@media (max-width: 600px), (max-width: 900px) and (max-height: 500px) {
  .sortable-table {
    min-width: 0;

    > .scroll,
    > div:first-child {
      max-width: 100%;
      overflow: auto;
      overscroll-behavior: contain;
      -webkit-overflow-scrolling: touch;
    }

    table > thead > tr > th,
    table > tbody > tr > td {
      padding: 2px 3px;
    }

    .pager {
      gap: 2px;
      padding: 3px;
    }
  }
}
</style>
