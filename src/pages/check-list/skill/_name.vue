<script setup lang="ts">
import config from '@/models/config.ts';
import type { Plugin } from 'chart.js';
import { useRoute, useRouter } from 'vue-router';
import Skill from '@/data/skill';
import InputSelect from '@/components/form/input-select.vue';
import Pokemon from '@/data/pokemon';
import { Line } from 'vue-chartjs';
import {
  Chart as ChartJS,
  CategoryScale,
  LinearScale,
  PointElement,
  LineElement,
  Title,
  Tooltip,
  Legend,
} from 'chart.js';

ChartJS.register(CategoryScale, LinearScale, PointElement, LineElement, Title, Tooltip, Legend);

const props = defineProps({
  skillCheckList: {
    type: Object as () => Record<string, any>,
    required: true,
  },
  promisedEvaluateTable: {
    type: Object as () => Record<string, any>,
    required: true,
  },
});

const route = useRoute();
const router = useRouter();
const selectedSkill = computed({
  get: () => Skill.map[String(route.params.name)]?.name ?? Skill.list[0].name,
  set: (name: string) => {
    router.replace(`/check-list/skill/graph/${encodeURIComponent(name)}`);
  },
});
const graph = ref<any>(null);
const pan = ref<{ pointerId: number; startX: number; min: number; range: number } | null>(null);
let fixedYScale: { min: number; max: number; step: number } | null = null;

const border = computed(() => {
  return props.skillCheckList.dataList.find((x: any) => x.skill.name == selectedSkill.value)
    ?.border;
});

const best = computed(() => {
  return (
    props.skillCheckList.dataList.find((x: any) => x.skill.name == selectedSkill.value)?.score ??
    props.skillCheckList.bestScoreMap?.[selectedSkill.value]
  );
});

function lockVerticalScale(chart: any) {
  if (fixedYScale == null) {
    const yScale = chart.scales.y;
    fixedYScale = {
      min: yScale.min,
      max: yScale.max,
      step: Math.abs(yScale.ticks[1]?.value - yScale.ticks[0]?.value),
    };
  }

  chart.options.scales.y.min = fixedYScale.min;
  chart.options.scales.y.max = fixedYScale.max;
  if (fixedYScale.step > 0) {
    chart.options.scales.y.ticks ??= {};
    chart.options.scales.y.ticks.stepSize = fixedYScale.step;
  }
}

function zoomGraph(event: WheelEvent) {
  const chart = graph.value?.chart;
  if (chart == null) return;

  lockVerticalScale(chart);
  const xScale = chart.scales.x;
  const range = xScale.max - xScale.min;
  const nextRange = Math.min(100, Math.max(1, range * (event.deltaY < 0 ? 0.8 : 1.25)));
  const pointerX = event.clientX - chart.canvas.getBoundingClientRect().left;
  const position = Math.min(1, Math.max(0, (pointerX - xScale.left) / xScale.width));
  let min = xScale.getValueForPixel(xScale.left + xScale.width * position) - nextRange * position;
  min = Math.min(100 - nextRange, Math.max(0, min));

  chart.options.scales.x.min = min;
  chart.options.scales.x.max = min + nextRange;
  chart.update('none');
}

function startPan(event: PointerEvent) {
  if (event.pointerType != 'mouse' || event.button != 0) return;

  const chart = graph.value?.chart;
  if (chart == null) return;

  event.preventDefault();
  lockVerticalScale(chart);
  const xScale = chart.scales.x;
  pan.value = {
    pointerId: event.pointerId,
    startX: event.clientX,
    min: xScale.min,
    range: xScale.max - xScale.min,
  };
  (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
}

function panGraph(event: PointerEvent) {
  if (pan.value?.pointerId != event.pointerId) return;

  const chart = graph.value?.chart;
  if (chart == null) return;

  event.preventDefault();
  const xScale = chart.scales.x;
  const shift = ((pan.value.startX - event.clientX) / xScale.width) * pan.value.range;
  const min = Math.min(100 - pan.value.range, Math.max(0, pan.value.min + shift));

  chart.options.scales.x.min = min;
  chart.options.scales.x.max = min + pan.value.range;
  chart.update('none');
}

function endPan(event: PointerEvent) {
  if (pan.value?.pointerId != event.pointerId) return;

  pan.value = null;
  const target = event.currentTarget as HTMLElement;
  if (target.hasPointerCapture(event.pointerId)) {
    target.releasePointerCapture(event.pointerId);
  }
}

const graphData = computed(() => {
  let datasets = [];
  for (let [name, lvMap] of Object.entries(props.promisedEvaluateTable)) {
    const pokemon = Pokemon.map[name];
    if (pokemon == null || pokemon.skill.name != selectedSkill.value) continue;

    let matchPokemon = false;
    let scoreList: number[] = [];
    for (const { skill } of Object.values(lvMap[config.summary.checklist.skill.borderLv] ?? {}) as {
      skill?: number[];
    }[]) {
      const combinationScoreList = skill?.filter(Number.isFinite) ?? [];
      if (combinationScoreList.some((score) => border.value == null || score >= border.value)) {
        matchPokemon = true;
      }
      scoreList.push(...combinationScoreList);
    }

    if (matchPokemon) {
      scoreList.sort((a, b) => a - b);
      datasets.push({
        label: `${name}(${scoreList.at(-1)!.toFixed(1)})`,
        backgroundColor: 'hsl(255, 100%, 50%)',
        data: scoreList.map((score, index) => ({
          x: scoreList.length == 1 ? 0 : (index / (scoreList.length - 1)) * 100,
          y: score,
        })),
      });
    }
  }

  datasets.sort((a, b) => b.data.at(-1)!.y - a.data.at(-1)!.y);
  datasets.forEach((dataset, index) => {
    const hue = (index * 360) / datasets.length;
    dataset.backgroundColor = `hsl(${hue}, 100%, 50%)`;
  });

  // 基準値・最良回数は一覧と同じ集計結果を使用する。
  const horizontalLinePlugin: Plugin<'line'>[] = [
    {
      id: 'horizontalLine',
      afterDraw: (chart) => {
        const ctx = chart.ctx;
        for (const [value, color] of [
          [border.value, 'red'],
          [best.value, 'blue'],
        ]) {
          if (value == null || !Number.isFinite(value)) continue;

          const yValue = chart.scales.y.getPixelForValue(value);
          ctx.save();
          ctx.beginPath();
          ctx.moveTo(chart.chartArea.left, yValue);
          ctx.lineTo(chart.chartArea.right, yValue);
          ctx.strokeStyle = color;
          ctx.lineWidth = 1;
          ctx.stroke();
          ctx.restore();
        }
      },
    },
  ];

  return {
    data: {
      datasets,
    },
    options: {
      maintainAspectRatio: false,
      responsive: true,
      scales: {
        x: {
          title: { display: true, text: '割合 (%)' },
          type: 'linear' as const,
          ticks: {
            stepSize: 10,
          },
        },
        y: {
          type: 'linear' as const,
          title: { display: true, text: 'スキル発動回数 / 日' },
        },
      },
    },
    plugins: horizontalLinePlugin,
  };
});
watch(
  () => graphData.value,
  () => {
    fixedYScale = null;
    pan.value = null;
  },
);
</script>

<template>
  <div class="page">
    <div class="flex-row-start-center gap-10px mb-10px flex-00">
      <label for="check-list-graph-skill">スキル</label>
      <InputSelect id="check-list-graph-skill" v-model="selectedSkill" class="skill-select">
        <option v-for="skill in Skill.list" :key="skill.name" :value="skill.name">
          {{ skill.name }}
        </option>
      </InputSelect>
    </div>
    <BaseAlert>
      全食材構成×全サブスキル×全せいかくの組み合わせの1日あたりのスキル発動回数のグラフです。横軸は発動回数の低い順に並べた割合（%）です。赤線は設定した厳選基準のスコア、青線はあなたのボックスにいる最良のポケモンのスコアです。グラフ上でマウスホイールを回すと横軸を拡大・縮小でき、ドラッグで横方向へ移動できます。
    </BaseAlert>
    <div
      class="flex-110 graph-container"
      :class="{ panning: pan != null }"
      @wheel.prevent="zoomGraph"
      @pointerdown="startPan"
      @pointermove="panGraph"
      @pointerup="endPan"
      @pointercancel="endPan"
      @lostpointercapture="endPan"
    >
      <Line :key="selectedSkill" ref="graph" v-bind="graphData" />
    </div>
  </div>
</template>

<style lang="scss" scoped>
.page {
  display: flex;
  flex-direction: column;
  min-height: 0;
  height: 100%;
  max-height: 100%;
  flex: 1 1 0;
  overflow: hidden;
}

.graph-container {
  min-height: 180px;
  position: relative;
  cursor: grab;
  touch-action: pan-y;

  &.panning {
    cursor: grabbing;
    user-select: none;
  }
}

.skill-select {
  min-width: 0;
  max-width: 100%;
}
</style>
