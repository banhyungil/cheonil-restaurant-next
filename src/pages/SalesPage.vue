<!-- 주문내역관리 — [그리드][통계] 두 탭 통합 -->
<template>
  <section class="sales-page flex h-full flex-col gap-5 px-8 py-6">
    <!-- 헤더 + 탭 -->
    <header class="flex items-center gap-4">
      <h1 class="text-2xl font-bold text-surface-900">{{ route.meta.nav?.label }}</h1>
      <BTabs
        :model-value="cTab"
        :options="TAB_OPTIONS"
        variant="outline"
        class="ml-4"
        @update:model-value="onChangeTab"
      />
    </header>

    <!-- 그리드 탭 -->
    <template v-if="cTab === 'grid'">
      <SalesGridFilterBar :filter="cFilter" @search="onSearch" @reset="onReset" />

      <SalesGridSummaryCards :summary="summary" />

      <div class="min-h-0 flex-1 overflow-auto">
        <SalesGridTable
          v-model:selection="selection"
          :rows="orders ?? []"
          @edit="onEdit"
          @remove="onRemove"
        />
      </div>
    </template>

    <!-- 통계 탭 -->
    <template v-else>
      <SalesStatsHeader
        v-model:from="statsFrom"
        v-model:to="statsTo"
        :view="cStatsView"
        :summary="statsBasic"
        @update:view="onChangeStatsView"
      />

      <div class="min-h-0 flex-1 overflow-auto">
        <StatsBasicView
          v-if="cStatsView === 'basic'"
          v-model:granularity="statsGranularity"
          :basic="statsBasic"
          :trend="statsTrend"
        />
        <StatsMenuView v-else-if="cStatsView === 'menu'" :menu="statsMenu" />
        <StatsStoreView v-else :store="statsStore" />
      </div>
    </template>
  </section>
</template>

<script setup lang="ts">
import { format, isValid, parse, subDays } from 'date-fns'
import { useConfirm } from 'primevue/useconfirm'
import { useToast } from 'primevue/usetoast'
import { computed, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import type { LocationQuery, LocationQueryRaw } from 'vue-router'

import * as ordersApi from '@/apis/ordersApi'
import { useStoresQuery } from '@/queries/storesQuery'
import { useOrderCartStore } from '@/stores/orderCartStore'
import {
  useOrdersRemoveMutation,
  useSalesOrdersQuery,
  useSalesOrdersSummaryQuery,
  useStatsBasicQuery,
  useStatsMenuQuery,
  useStatsStoreQuery,
  useStatsTrendQuery,
} from '@/queries/salesQuery'
import type { OrderRow } from '@/types/sales'
import type { StatsGranularity } from '@/types/salesStats'

import type { OrdersParams } from '@/apis/salesApi'
import type { GridFilter } from '@/components/sales/SalesGridFilterBar.vue'
import type { StatsView } from '@/components/sales/SalesStatsHeader.vue'

type SalesTab = 'grid' | 'stats'

const TAB_OPTIONS = [
  { val: 'grid', label: '그리드' },
  { val: 'stats', label: '통계' },
] as const

const route = useRoute()
const router = useRouter()
const toast = useToast()
const confirm = useConfirm()

// --- tab (URL query 보존) ---
const cTab = computed<SalesTab>(() => (route.query.tab === 'stats' ? 'stats' : 'grid'))
function onChangeTab(t: SalesTab) {
  router.replace({ query: { ...route.query, tab: t } })
}

/** 기본 날짜 범위 — 오늘 기준 최근 7일 (양 끝 포함). */
function getDefaultRange(): { from: string; to: string } {
  const today = new Date()
  return {
    from: format(subDays(today, 6), 'yyyy-MM-dd'),
    to: format(today, 'yyyy-MM-dd'),
  }
}
const DEFAULT_RANGE = getDefaultRange()

// --- 필터: draft (편집 중, FilterBar 내부) + applied (검색 버튼 누른 값 = URL query). ---
// applied 를 URL 에 두어 새로고침 · 주문 수정 후 복귀(returnTo = fullPath) 시에도 조건 유지.
// 진입 시 query 가 없으면 기본 범위로 채워 자동 1회 조회 (필터 변경은 검색 버튼 trigger 만 §7-4).
const GRID_QUERY_KEYS = ['from', 'to', 'storeSeq', 'menuSeq', 'payType'] as const
const PAY_TYPE_QUERY_VALUES = ['CASH', 'CARD', 'UNPAID'] as const

/** 'yyyy-MM-dd' 형식의 유효한 날짜 문자열만 통과. */
function parseDateQuery(v: unknown): string | null {
  if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return null
  return isValid(parse(v, 'yyyy-MM-dd', new Date())) ? v : null
}

/** 양의 정수 문자열만 통과. */
function parseSeqQuery(v: unknown): number | undefined {
  return typeof v === 'string' && /^\d+$/.test(v) ? Number(v) : undefined
}

/** 허용된 결제수단 값만 통과. */
function parsePayTypeQuery(v: unknown): OrdersParams['payType'] {
  return PAY_TYPE_QUERY_VALUES.find((t) => t === v)
}

/** 그리드 필터 키를 제외한 나머지 query (tab, view 등). */
function omitGridQuery(q: LocationQuery): LocationQuery {
  const rest = { ...q }
  GRID_QUERY_KEYS.forEach((k) => delete rest[k])
  return rest
}

/** 검색 조건 → URL query. 미지정 값은 키 자체를 생략. */
function toGridQuery(p: OrdersParams): LocationQueryRaw {
  return {
    from: p.from,
    to: p.to,
    ...(p.storeSeq != null && { storeSeq: String(p.storeSeq) }),
    ...(p.menuSeq != null && { menuSeq: String(p.menuSeq) }),
    ...(p.payType && { payType: p.payType }),
  }
}

/** URL query → 적용된 검색 조건. from/to 가 없거나 잘못되면 null (미조회). */
const cAppliedParams = computed<OrdersParams | null>(() => {
  const q = route.query
  const from = parseDateQuery(q.from)
  const to = parseDateQuery(q.to)
  if (!from || !to) return null
  return {
    from,
    to,
    storeSeq: parseSeqQuery(q.storeSeq),
    menuSeq: parseSeqQuery(q.menuSeq),
    payType: parsePayTypeQuery(q.payType),
  }
})

if (!cAppliedParams.value) {
  router.replace({ query: { ...omitGridQuery(route.query), ...toGridQuery(DEFAULT_RANGE) } })
}

/** FilterBar draft hydrate 용 — applied 조건을 GridFilter 형태로. */
const cFilter = computed<GridFilter>(() => {
  const p = cAppliedParams.value
  return {
    storeSeq: p?.storeSeq ?? null,
    menuSeq: p?.menuSeq ?? null,
    from: p?.from ?? null,
    to: p?.to ?? null,
    payType: p?.payType ?? 'ALL',
  }
})

/** 검색 — 조건을 URL query 에 반영 (query 변경 → 조회). */
function onSearch(params: OrdersParams) {
  router.replace({ query: { ...omitGridQuery(route.query), ...toGridQuery(params) } })
  selection.value = []
}

/** 초기화 — 그리드 필터 query 제거 (조회 중단). */
function onReset() {
  router.replace({ query: omitGridQuery(route.query) })
  selection.value = []
}

const cQueryParams = computed<OrdersParams>(() => cAppliedParams.value ?? { from: '', to: '' })
const cQueryEnabled = computed(() => cAppliedParams.value != null)

const { data: orders } = useSalesOrdersQuery(cQueryParams, cQueryEnabled)
const { data: summary } = useSalesOrdersSummaryQuery(cQueryParams, cQueryEnabled)

// --- 선택 + 수정 / 삭제 ---
const selection = ref<OrderRow[]>([])
const { mutate: removeOrders } = useOrdersRemoveMutation()

const orderCartStore = useOrderCartStore()
// 비활성 매장 주문도 정정 가능해야 하므로 inactive 포함
const { data: stores } = useStoresQuery(true)

/**
 * 수정 — 주문 상세(메뉴) 조회 후 카트 스토어에 정정 모드로 hydrate, 주문 화면으로 이동.
 * 그리드 row 엔 menuSummary 만 있어 상세 조회 필요. 저장 후 현재 경로(필터 query 포함) 로 복귀.
 */
async function onEdit(row: OrderRow) {
  const store = stores.value?.find((s) => s.seq === row.storeSeq)
  if (!store) return
  const order = await ordersApi.fetchById(row.orderSeq)
  // selection 은 refetch 이전 row 객체일 수 있음 — 결제 정보는 최신 목록 기준
  const payments = orders.value?.find((o) => o.orderSeq === row.orderSeq)?.payments ?? row.payments
  orderCartStore.loadFromOrder(order, store, {
    returnTo: route.fullPath,
    isSplitPaid: payments.length > 1,
    origAmount: order.amount,
  })
  router.push('/orders')
}

function onRemove() {
  if (selection.value.length === 0) return
  const seqs = selection.value.map((r) => r.orderSeq)
  confirm.require({
    message: `선택한 ${seqs.length}건의 주문을 삭제하시겠습니까?\n주문/메뉴/결제 데이터가 모두 함께 삭제되며 복구할 수 없습니다.`,
    header: '주문 삭제 (회계 정정)',
    icon: 'pi pi-exclamation-triangle',
    acceptProps: { severity: 'danger' },
    accept: () => {
      removeOrders(seqs, {
        onSuccess: () => {
          toast.add({ severity: 'success', summary: `주문 ${seqs.length}건 삭제`, life: 2500 })
          selection.value = []
        },
      })
    },
  })
}

// ────────────────────────────────────────────
// 통계 탭 — view / 날짜 범위 / granularity (그리드와 별도 state §7-2)
// ────────────────────────────────────────────
const cStatsView = computed<StatsView>(() => {
  const v = route.query.view
  return v === 'menu' || v === 'store' ? v : 'basic'
})
function onChangeStatsView(v: StatsView) {
  router.replace({ query: { ...route.query, view: v } })
}

// 통계도 동일한 기본 범위로 진입 (그리드와 별도 state — 이후 사용자 변경분만 분리 §7-2).
const statsFrom = ref<string | null>(DEFAULT_RANGE.from)
const statsTo = ref<string | null>(DEFAULT_RANGE.to)
const statsGranularity = ref<StatsGranularity>('day')

const cStatsRangeReady = computed(() => statsFrom.value != null && statsTo.value != null)

const cStatsParams = computed(() => ({
  from: statsFrom.value ?? '',
  to: statsTo.value ?? '',
}))
const cStatsTrendParams = computed(() => ({
  from: statsFrom.value ?? '',
  to: statsTo.value ?? '',
  granularity: statsGranularity.value,
}))

const { data: statsBasic } = useStatsBasicQuery(cStatsParams, cStatsRangeReady)
const { data: statsTrend } = useStatsTrendQuery(cStatsTrendParams, cStatsRangeReady)

// 메뉴 분석 — 해당 뷰 진입 시만 호출 (날짜 범위 + view 둘 다 충족).
const cStatsMenuEnabled = computed(() => cStatsRangeReady.value && cStatsView.value === 'menu')
const { data: statsMenu } = useStatsMenuQuery(cStatsParams, cStatsMenuEnabled)

// 점포 분석 — 해당 뷰 진입 시만 호출.
const cStatsStoreEnabled = computed(() => cStatsRangeReady.value && cStatsView.value === 'store')
const { data: statsStore } = useStatsStoreQuery(cStatsParams, cStatsStoreEnabled)
</script>
