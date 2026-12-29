<!-- 주문내역관리 그리드 테이블 — 클라 페이징/정렬, 본문만 스크롤 + 하단 액션 바 (수정 1건 / 삭제 다건) -->
<template>
  <div class="sales-grid-table flex h-full min-h-0 flex-col gap-3">
    <!-- 본문만 스크롤 (scroll-height="flex") — 헤더 / 페이지네이터 / 액션 바는 항상 노출 -->
    <DataTable
      ref="tableRef"
      :value="rows"
      :selection="selection"
      striped-rows
      data-key="orderSeq"
      paginator
      :rows="pageSize"
      :rows-per-page-options="[10, 20, 50]"
      sort-mode="single"
      :default-sort-order="-1"
      scrollable
      scroll-height="flex"
      class="min-h-0 flex-1"
      :pt="{ thead: { class: 'bg-surface-50' } }"
      :row-class="(d: OrderRow) => (d.payments.length === 0 ? 'bg-red-50!' : '')"
      @update:selection="emit('update:selection', $event as OrderRow[])"
      @page="scrollTableTop"
    >
      <Column selection-mode="multiple" :pt="{ headerCell: { style: 'width:3rem' } }" />
      <Column header="#" :pt="{ headerCell: { style: 'width:3rem' } }">
        <template #body="{ index }">
          <span class="text-sm text-surface-500">{{ index + 1 }}</span>
        </template>
      </Column>
      <Column field="storeNm" header="매장" sortable />
      <Column field="menuSummary" header="메뉴" />
      <Column field="orderAmount" header="주문금액" sortable>
        <template #body="{ data }">
          <span class="font-semibold">{{ data.orderAmount.toLocaleString() }}원</span>
        </template>
      </Column>
      <Column field="orderAt" header="주문일시" sortable>
        <template #body="{ data }">
          <span class="text-sm text-surface-600">{{ fmtDateTime(data.orderAt) }}</span>
        </template>
      </Column>
      <Column header="결제방식">
        <template #body="{ data }">
          <PayTypeChip :payments="data.payments" />
        </template>
      </Column>
      <Column header="결제날짜">
        <template #body="{ data }">
          <span class="text-sm text-surface-600">{{ fmtDate(lastPayAt(data.payments)) }}</span>
        </template>
      </Column>
      <Column header="결제금액">
        <template #body="{ data }">
          <span class="font-semibold">{{ payAmountSum(data.payments).toLocaleString() }}원</span>
        </template>
      </Column>
      <Column header="상태">
        <template #body="{ data }">
          <StatusChip :status="data.status" />
        </template>
      </Column>
      <Column field="cmt" header="비고">
        <template #body="{ data }">
          <span class="text-sm text-surface-700">{{ data.cmt ?? '-' }}</span>
        </template>
      </Column>

      <template #empty>
        <div class="py-8 text-center text-sm text-surface-500">조회 결과가 없습니다.</div>
      </template>
    </DataTable>

    <!-- 액션 바 -->
    <div
      class="flex items-center justify-between rounded-lg border border-surface-200 bg-surface-0 px-4 py-3 shadow-sm"
    >
      <span class="text-sm text-surface-700">
        <span class="font-semibold text-emerald-600">{{ selection.length }}건</span>
        선택
        <span class="ml-2 font-semibold text-surface-900">
          {{ cSelectedSum.toLocaleString() }}원
        </span>
      </span>

      <div class="flex items-center gap-2">
        <BButton
          variant="outlined"
          color="secondary"
          :disabled="selection.length === 0"
          @click="emit('edit', selection[0]!)"
        >
          <Pencil :size="16" />
          수정
        </BButton>
        <BButton
          variant="outlined"
          color="danger"
          :disabled="selection.length !== 1"
          @click="emit('remove')"
        >
          <Trash2 :size="16" />
          삭제
        </BButton>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { format, parseISO } from 'date-fns'
import _ from 'lodash'
import { Pencil, Trash2 } from 'lucide-vue-next'
import { type ComponentPublicInstance, computed, useTemplateRef } from 'vue'

import { payAmountSum } from '@/apis/paymentsApi'
import type { OrderRow, PaymentEntry } from '@/types/sales'

import PayTypeChip from '@/components/settlement/PayTypeChip.vue'

import StatusChip from './StatusChip.vue'

const props = withDefaults(
  defineProps<{
    rows: readonly OrderRow[]
    selection: OrderRow[]
    pageSize?: number
  }>(),
  { pageSize: 10 },
)

const emit = defineEmits<{
  'update:selection': [val: OrderRow[]]
  /** 1건 선택 시만 — 주문 화면으로 이동해 정정. */
  edit: [row: OrderRow]
  remove: []
}>()

const tableRef = useTemplateRef<ComponentPublicInstance>('tableRef')

/** 페이지 이동 시 본문 스크롤 맨 위로 — DataTable 은 자체 리셋 X. */
function scrollTableTop() {
  const el = tableRef.value?.$el as HTMLElement | undefined
  el?.querySelector('.p-datatable-table-container')?.scrollTo({ top: 0 })
}

const cSelectedSum = computed(() => _.sumBy(props.selection, (r) => r.orderAmount))

function fmtDateTime(s: string): string {
  return format(parseISO(s), 'MM/dd HH:mm')
}
function fmtDate(s: string | null): string {
  if (!s) return '-'
  return format(parseISO(s), 'MM/dd')
}

function lastPayAt(payments: readonly PaymentEntry[]): string | null {
  if (payments.length === 0) return null
  return _.maxBy([...payments], (p) => p.payAt)?.payAt ?? null
}
</script>

<style scoped>
.fade-enter-active,
.fade-leave-active {
  transition: opacity 0.15s ease;
}
.fade-enter-from,
.fade-leave-to {
  opacity: 0;
}
</style>
