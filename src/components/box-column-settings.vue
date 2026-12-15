<script setup lang="ts">
import { mdiDrag } from '@mdi/js';
import {
  boxActionLabels,
  boxColumnGroups,
  boxInfoFields,
  getBoxColumnGroup,
  isBoxColumnVisible,
  orderBoxColumns,
  resetBoxColumnSettings,
  setBoxColumnGroupVisible,
  type BoxColumn,
  type BoxColumnSettings,
} from '@/models/pokemon-box/box-column-settings';

const props = defineProps<{ settings: BoxColumnSettings; columns: BoxColumn[] }>();
const emit = defineEmits<{ 'update:settings': [value: BoxColumnSettings] }>();
const fixedThroughInput = computed({
  get: () => props.settings.fixedThrough ?? '',
  set: (value: string) => {
    props.settings.fixedThrough = value || null;
  },
});
const orderedColumns = computed(() => orderBoxColumns(props.columns, props.settings));
const groups = computed(() =>
  props.settings.groupOrder
    .map((id) => ({
      id,
      label: boxColumnGroups.find(([key]) => key === id)?.[1] ?? id,
      columns:
        id === 'boxInfo'
          ? boxInfoFields
          : props.columns.filter(
              (column) => column.key !== 'edit' && getBoxColumnGroup(column.key) === id,
            ),
    }))
    .filter((group) => group.columns.length)
    .map((group) => ({
      ...group,
      allVisible: group.columns.every((column) => isBoxColumnVisible(props.settings, column.key)),
    })),
);
const visibleColumns = computed(() =>
  orderedColumns.value.filter((column) => isBoxColumnVisible(props.settings, column.key)),
);
const groupRows = ref<HTMLTableSectionElement>();
const dragging = ref<number | null>(null);
const insertion = ref<number | null>(null);
let pointerId: number | null = null;
let scrollFrame = 0;

function move(from: number, to: number) {
  if (from === to || !groups.value[to]) return;
  // 一覧に出ていないグループも保存順に残す。
  const order = [...props.settings.groupOrder];
  const source = groups.value[from].id;
  const target = groups.value[to].id;
  order.splice(order.indexOf(source), 1);
  order.splice(order.indexOf(target) + (from < to ? 1 : 0), 0, source);
  props.settings.groupOrder = order;
}

function startDrag(event: PointerEvent, index: number) {
  if (event.button !== 0 || pointerId !== null) return;
  (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
  pointerId = event.pointerId;
  dragging.value = index;
}

function updateDrag(event: PointerEvent) {
  if (event.pointerId !== pointerId) return;
  cancelAnimationFrame(scrollFrame);
  const body = groupRows.value;
  const panel = body?.closest<HTMLElement>('.body-wrapper');
  if (!body || !panel) return;
  const { clientX, clientY } = event;
  const bounds = body.getBoundingClientRect();
  const { top, bottom } = panel.getBoundingClientRect();
  insertion.value = null;
  if (clientX < bounds.left || clientX > bounds.right || clientY < top || clientY > bottom) return;

  // 各行の中央を境に前後を選び、元の行の直前・直後は候補から除く。
  const next = Array.from(body.rows).findIndex((row) => {
    const rect = row.getBoundingClientRect();
    return clientY < rect.top + rect.height / 2;
  });
  const slot = next < 0 ? body.rows.length : next;
  if (slot !== dragging.value && slot - 1 !== dragging.value) insertion.value = slot;

  const delta = Math.max(0, clientY - bottom + 40) - Math.max(0, top + 40 - clientY);
  if (delta && event.type === 'pointermove') {
    scrollFrame = requestAnimationFrame(() => {
      const before = panel.scrollTop;
      panel.scrollTop += Math.sign(delta) * Math.ceil(Math.abs(delta) / 3);
      if (panel.scrollTop !== before) updateDrag(event);
    });
  }
}

function cancelDrag() {
  cancelAnimationFrame(scrollFrame);
  pointerId = null;
  dragging.value = null;
  insertion.value = null;
}

function drop(event: PointerEvent) {
  if (event.pointerId !== pointerId || dragging.value === null) return;
  updateDrag(event);
  const from = dragging.value;
  const slot = insertion.value;
  cancelDrag();
  if (slot !== null) move(from, slot > from ? slot - 1 : slot);
}
onBeforeUnmount(cancelDrag);
function reset() {
  emit('update:settings', resetBoxColumnSettings());
}
function columnLabel(column: BoxColumn) {
  if (column.key === 'foodNameList') return '食材構成';
  return column.key === 'edit' ? '先頭列' : (column.name ?? column.key).replace(/\n/g, '');
}
</script>

<template>
  <SettingGroup title="列の表示設定" class="mt-10px">
    <template #actions><FormButton @click="reset">列設定をリセット</FormButton></template>
    <small class="supplement-note"
      >リセットすると先頭列の操作と全列をONにし、標準の並び順・固定範囲に戻します。</small
    >
    <SettingGroup title="先頭列" class="mt-10px">
      <div class="flex-row-start-center flex-wrap gap-10px">
        <InputCheckbox
          v-for="(label, key) in boxActionLabels"
          :key="key"
          v-model="settings.actions[key]"
          >{{ label }}</InputCheckbox
        >
      </div>
    </SettingGroup>
    <SettingGroup title="固定範囲" class="mt-10px">
      <InputSelect v-model="fixedThroughInput" aria-label="固定する最後の列" class="fixed-select">
        <option value="">固定しない</option>
        <option v-for="column in visibleColumns" :key="column.key" :value="column.key">
          {{ columnLabel(column) }}まで固定
        </option>
        <option
          v-if="
            fixedThroughInput && !visibleColumns.some((column) => column.key === fixedThroughInput)
          "
          :value="fixedThroughInput"
        >
          {{
            columnLabel(
              orderedColumns.find((column) => column.key === fixedThroughInput) ?? {
                key: fixedThroughInput,
              },
            )
          }}まで固定（非表示）
        </option>
      </InputSelect>
      <small class="supplement-note">現在の並び順で、選んだ列までの表示列を固定します。</small>
    </SettingGroup>
    <DesignTable class="column-groups mt-10px">
      <colgroup>
        <col class="handle-column" />
        <col class="group-name-column" />
        <col />
      </colgroup>
      <tbody ref="groupRows">
        <tr
          v-for="(group, index) in groups"
          :key="group.id"
          :class="{
            dragging: dragging === index,
            'insert-before': insertion === index,
            'insert-after': insertion === groups.length && index === groups.length - 1,
          }"
        >
          <td class="handle-cell">
            <FormButton
              class="drag-handle"
              type="button"
              :aria-label="`${group.label}を並び替え`"
              title="ドラッグまたは上下キーで並び替え"
              @pointerdown="startDrag($event, index)"
              @pointermove="updateDrag"
              @pointerup="drop"
              @lostpointercapture="cancelDrag"
              @keydown.esc="cancelDrag"
              @keydown.up.prevent="move(index, index - 1)"
              @keydown.down.prevent="move(index, index + 1)"
            >
              <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                <path :d="mdiDrag" />
              </svg>
            </FormButton>
          </td>
          <td class="group-name">
            <InputCheckbox
              class="column-group-toggle"
              :aria-label="`${group.label}をまとめて切り替え`"
              :model-value="group.allVisible"
              @update:model-value="setBoxColumnGroupVisible(settings, group.id, $event, columns)"
              >{{ group.label }}</InputCheckbox
            >
          </td>
          <td>
            <div class="group-columns flex-column gap-5px">
              <InputCheckbox
                v-for="column in group.columns"
                :key="column.key"
                :model-value="isBoxColumnVisible(settings, column.key)"
                @update:model-value="settings.visibility[column.key] = $event"
                >{{ columnLabel(column) }}</InputCheckbox
              >
            </div>
          </td>
        </tr>
      </tbody>
    </DesignTable>
  </SettingGroup>
</template>

<style lang="scss" scoped>
.column-groups {
  width: 100%;
  table-layout: fixed;

  .group-name-column {
    width: 8em;
  }
  .handle-column {
    width: 36px;
  }
  td.handle-cell {
    padding: 0;
  }
  .drag-handle {
    display: block;
    width: 100%;
    padding: 4px 0;
    border: none;
    background: transparent;
    color: var(--color-primary);
    box-shadow: none;
    touch-action: none;
    cursor: grab;

    svg {
      display: block;
      width: 24px;
      margin: auto;
    }
    &:hover:not(:disabled) {
      background: var(--color-primary-soft);
      box-shadow: none;
      transform: none;
    }
  }
  .dragging {
    opacity: 0.55;
    .drag-handle {
      cursor: grabbing;
    }
  }
  .insert-before td {
    box-shadow: inset 0 3px #e32636;
  }
  .insert-after td {
    box-shadow: inset 0 -3px #e32636;
  }
  td {
    vertical-align: middle;
  }
  .group-name {
    color: var(--color-primary-strong);
    font-weight: bold;
    overflow-wrap: anywhere;
  }
  :deep(.input-checkbox svg) {
    flex: 0 0 1.2em;
  }
  .group-columns {
    min-width: 0;
    overflow-wrap: anywhere;
  }
}
.fixed-select {
  max-width: 100%;
}
</style>
