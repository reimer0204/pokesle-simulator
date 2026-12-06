<script setup lang="ts">
import DesignTable from '../design-table.vue';
import { guideList, type UsageGuide } from '../../data/usage-guide';

withDefaults(
  defineProps<{
    guide?: UsageGuide;
    showTitle?: boolean;
    showPageLink?: boolean;
  }>(),
  { showTitle: true, showPageLink: true },
);
const emit = defineEmits(['navigate']);
</script>

<template>
  <div class="usage-content">
    <template v-if="guide">
      <h2 v-if="showTitle">{{ guide.name }}の使い方</h2>
      <p>{{ guide.summary }}</p>
      <p v-if="showPageLink">
        <router-link @click="emit('navigate')" :to="guide.path">{{ guide.name }}を開く</router-link>
      </p>
      <SettingGroup title="基本の流れ">
        <p>{{ guide.steps }}</p>
      </SettingGroup>
      <SettingGroup
        v-for="section in [
          { title: 'ボタン・操作の意味', rows: guide.controls },
          ...(guide.information?.length ? [{ title: '表示される情報の見方', rows: guide.information }] : []),
        ]"
        :key="section.title"
        :title="section.title"
      >
        <DesignTable class="guide-table">
          <thead>
            <tr>
              <th scope="col">項目</th>
              <th scope="col">説明</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="[label, description] in section.rows" :key="label">
              <td>{{ label }}</td>
              <td>{{ description }}</td>
            </tr>
          </tbody>
        </DesignTable>
      </SettingGroup>
      <p class="supplement-note">
        表の並べ替えに対応する画面では、Shiftキーを押しながら見出しを選ぶと複数列で並べ替えできます。
      </p>
    </template>
    <template v-else>
      <h2 v-if="showTitle">概要</h2>
      <p>
        ポケスリシミュは、手持ちの管理、厳選、育成候補の比較、チーム編成をサポートするツールです。
      </p>
      <p>各画面の使い方から、操作や表示の意味を確認できます。</p>
      <SettingGroup title="各画面でできること">
        <DesignTable class="guide-table">
          <thead>
            <tr>
              <th scope="col">画面</th>
              <th scope="col">概要</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="guide in guideList" :key="guide.id">
              <td>
                <router-link
                  @click="emit('navigate')"
                  :to="{ path: '/usage', query: { section: guide.id } }"
                >
                  {{ guide.name }}
                </router-link>
              </td>
              <td>{{ guide.summary }}</td>
            </tr>
          </tbody>
        </DesignTable>
      </SettingGroup>
      <SettingGroup title="はじめて使うときの流れ">
        <SettingSectionTitle type="field" class="getting-started-title">
          気軽に使いたい方
        </SettingSectionTitle>
        <ol class="getting-started">
          <li>
            「簡易診断」にポケモンの情報を入れ、厳選度を確認してください。ミント使用後の比較もできます。
          </li>
          <li>
            簡易診断から登録したポケモンを利用し、「チーム編成」で今週の条件を設定してチーム編成を検討できます。
          </li>
        </ol>

        <SettingSectionTitle type="field" class="getting-started-title">
          じっくり使いたい方
        </SettingSectionTitle>
        <ol class="getting-started">
          <li>「基準生成」であなたのプレイスタイルに合わせた設定を行い、厳選情報を計算します。</li>
          <li>「ボックス」に手持ちを登録します。</li>
          <li>
            「チーム編成」で今週の条件を設定して計算し、「食材準備」で次週への備えを考えます。
          </li>
          <li>
            厳選状況を確認したい場合は、「チェックリスト」で育成したい個体や不足する役割を確認します。
          </li>
        </ol>
      </SettingGroup>
      <p class="supplement-note">
        厳選度やエナジーなどの計算結果は、入力した条件にもとづく目安です。比較する際はレベル、睡眠時間、フィールドなどの条件を確認してください。
      </p>
    </template>
  </div>
</template>

<style lang="scss" scoped>
.usage-content {
  display: flex;
  flex-direction: column;
  gap: 12px;
  line-height: 1.6;

  > * {
    flex-shrink: 0;
  }

  h2,
  p {
    margin: 0;
  }

  h2 {
    color: var(--color-primary-strong);
    font-size: 22px;
  }
}

.guide-table {
  width: 100%;
  table-layout: fixed;
  overflow-wrap: anywhere;

  th:first-child,
  td:first-child {
    width: 200px;
    box-sizing: border-box;
  }

  td {
    vertical-align: top;
  }
}

.getting-started-title {
  display: block;
  margin-bottom: 6px;
}

.getting-started + .getting-started-title {
  margin-top: 16px;
}

.getting-started {
  margin: 0;
  padding-left: 24px;

  li + li {
    margin-top: 6px;
  }
}

@media (max-width: 600px) {
  .guide-table {
    th:first-child,
    td:first-child {
      width: 30%;
    }
  }
}
</style>
