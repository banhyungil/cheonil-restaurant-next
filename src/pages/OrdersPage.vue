<!-- 주문 -->
<template>
  <div class="orders-page flex h-full gap-6 bg-surface-50 px-8 py-6">
    <!-- Left: 매장 미선택 → StoreGrid, 선택됨 → MenuGrid
         v-show 로 둘 다 마운트 유지 → 매장 재선택 시 MenuGrid 내부 filter/search state 보존 -->
    <StoreGrid
      v-show="selStore == null"
      :stores="cSortedStores"
      :categories="cSortedStoreCtgs"
      :active="selStore == null"
      sortable
      class="flex-1"
      @select="onSelectStore"
      @reorder="onReorderStores"
      @reorder-categories="onReorderStoreCtgs"
    />
    <MenuGrid
      v-show="selStore != null"
      :menus="cSortedMenus"
      :categories="cSortedMenuCtgs"
      :active="selStore != null"
      sortable
      class="flex-1"
      @add="onAddMenu"
      @reorder="onReorderMenus"
      @reorder-categories="onReorderMenuCtgs"
    />

    <!-- Right: 카트 패널 (상태별 자동 분기) -->
    <OrderCartPanel
      v-model:memo="memo"
      :store="selStore"
      :items="cart"
      :is-editing="isEditing"
      @increment="orderCartStore.increment"
      @decrement="orderCartStore.decrement"
      @update-cnt="orderCartStore.setCnt"
      @change-store="orderCartStore.changeStore"
      @reset="orderCartStore.reset"
      @order="onOrder"
    />
  </div>
</template>

<script setup lang="ts">
import { useEventListener } from '@vueuse/core'
import { useConfirm } from 'primevue/useconfirm'
import type { ToastMessageOptions } from 'primevue/toast'
import { useToast } from 'primevue/usetoast'

import { useSortedItems } from '@/composables/useSortedItems'
import { useMenuCtgsQuery } from '@/queries/menuCtgsQuery'
import { useMenusQuery } from '@/queries/menusQuery'
import { useOrderCreateMutation, useOrderUpdateMutation } from '@/queries/ordersQuery'
import { useOrderCorrectMutation } from '@/queries/salesQuery'
import { useSettingUpdateMutation, useSettingsQuery } from '@/queries/settingsQuery'
import { useStoreCtgsQuery } from '@/queries/storeCtgsQuery'
import { useStoresQuery } from '@/queries/storesQuery'
import { useOrderCartStore } from '@/stores/orderCartStore'
import type { OrderConfig, Setting } from '@/types/setting'

import type { OrderCreatePayload } from '@/apis/ordersApi'
import type { PaymentCorrectionAction } from '@/apis/salesApi'
import type { OrderCorrection } from '@/stores/orderCartStore'

// 서버 데이터 — vue-query 가 캐싱·재검증·dedup 자동 처리
const { data: menus } = useMenusQuery()
const { data: menuCategories } = useMenuCtgsQuery()
const { data: stores } = useStoresQuery()
const { data: storeCategories } = useStoreCtgsQuery()
const { data: settings } = useSettingsQuery()

// 정렬: settings 의 *_ORDER 적용 — 매장/메뉴/카테고리 4종
const cOrderOf = <
  C extends 'STORE_ORDER' | 'MENU_ORDER' | 'STORE_CATEGORY_ORDER' | 'MENU_CATEGORY_ORDER',
>(
  code: C,
) =>
  computed(
    () =>
      (settings.value?.find((s): s is Setting<C> => s.code === code)?.config.order as
        | number[]
        | undefined) ?? [],
  )

// 매장 선택은 판매처만 — 구매 전용 매장 제외
const cSortedStores = useSortedItems(
  () => stores.value?.filter((s) => s.isSale),
  cOrderOf('STORE_ORDER'),
)
const cSortedMenus = useSortedItems(menus, cOrderOf('MENU_ORDER'))
const cSortedStoreCtgs = useSortedItems(storeCategories, cOrderOf('STORE_CATEGORY_ORDER'))
const cSortedMenuCtgs = useSortedItems(menuCategories, cOrderOf('MENU_CATEGORY_ORDER'))

const { mutate: updateStoreOrder } = useSettingUpdateMutation<'STORE_ORDER'>()
const { mutate: updateMenuOrder } = useSettingUpdateMutation<'MENU_ORDER'>()
const { mutate: updateStoreCtgOrder } = useSettingUpdateMutation<'STORE_CATEGORY_ORDER'>()
const { mutate: updateMenuCtgOrder } = useSettingUpdateMutation<'MENU_CATEGORY_ORDER'>()

function onReorderStores(seqs: number[]) {
  const userConfig: OrderConfig = { order: seqs }
  updateStoreOrder({ code: 'STORE_ORDER', userConfig })
}
function onReorderMenus(seqs: number[]) {
  const userConfig: OrderConfig = { order: seqs }
  updateMenuOrder({ code: 'MENU_ORDER', userConfig })
}
function onReorderStoreCtgs(seqs: number[]) {
  const userConfig: OrderConfig = { order: seqs }
  updateStoreCtgOrder({ code: 'STORE_CATEGORY_ORDER', userConfig })
}
function onReorderMenuCtgs(seqs: number[]) {
  const userConfig: OrderConfig = { order: seqs }
  updateMenuCtgOrder({ code: 'MENU_CATEGORY_ORDER', userConfig })
}

// 주문 작성 draft — Pinia로 상태 보존 (수정 모드 진입 시 다른 페이지에서 hydrate)
const orderCartStore = useOrderCartStore()
const { selStore, cart, memo, isEditing, editingSeq, correction, totalAmount } =
  storeToRefs(orderCartStore)

// 주문 생성/수정 — WS 도입 후엔 mutation은 호출만, 캐시 갱신은 WS 담당
const router = useRouter()
const toast = useToast()
const { mutate: createOrder } = useOrderCreateMutation()
const { mutate: updateOrder } = useOrderUpdateMutation()
const { mutate: correctOrder } = useOrderCorrectMutation()
const confirm = useConfirm()

function onSelectStore(storeSeq: number) {
  const store = stores.value?.find((s) => s.seq === storeSeq)
  if (!store) return
  orderCartStore.setStore(store)
}

function onAddMenu(menuSeq: number) {
  const menu = menus.value?.find((m) => m.seq === menuSeq)
  if (!menu) return
  orderCartStore.addItem(menu)
}

function onOrder() {
  if (!selStore.value || cart.value.length === 0) return
  const payload = {
    storeSeq: selStore.value.seq,
    cmt: memo.value || undefined,
    menus: cart.value.map(({ menuSeq, price, cnt }) => ({ menuSeq, price, cnt })),
  }

  if (correction.value && editingSeq.value != null) {
    submitCorrection(editingSeq.value, correction.value, payload)
    return
  }

  if (isEditing.value && editingSeq.value != null) {
    updateOrder(
      { seq: editingSeq.value, payload },
      {
        onSuccess: () => {
          orderCartStore.reset()
          toast.add({ severity: 'success', summary: '주문 수정 완료', life: 2000 })
          router.push('/orders/monitor')
        },
        onError: () => {
          toast.add({
            severity: 'error',
            summary: '수정 실패',
            detail: '잠시 후 다시 시도해주세요',
            life: 3000,
          })
        },
      },
    )
    return
  }

  createOrder(payload, {
    onSuccess: () => {
      orderCartStore.reset()
      toast.add({ severity: 'success', summary: '주문 접수', life: 2000 })
      // router.push('/orders/monitor')
    },
    onError: () => {
      toast.add({
        severity: 'error',
        summary: '주문 실패',
        detail: '잠시 후 다시 시도해주세요',
        life: 3000,
      })
    },
  })
}

/**
 * 주문 정정 저장 (주문내역관리 → 수정).
 * 분할 결제 + 금액 변경이면 결제 취소(미수 전환) 안내 confirm 후 진행.
 * 결제 처리 결과(paymentAction) 에 따라 토스트 분기, 완료 후 진입 경로로 복귀.
 */
function submitCorrection(seq: number, info: OrderCorrection, payload: OrderCreatePayload) {
  const run = () =>
    correctOrder(
      { seq, payload },
      {
        onSuccess: ({ paymentAction }) => {
          orderCartStore.reset()
          toast.add(CORRECTION_TOASTS[paymentAction])
          router.push(info.returnTo)
        },
      },
    )

  if (info.isSplitPaid && totalAmount.value !== info.origAmount) {
    confirm.require({
      header: '분할 결제 주문 수정',
      message:
        `금액이 변경되어 기존 분할 결제가 모두 취소되고 미수로 전환됩니다.\n` +
        `(${info.origAmount.toLocaleString()}원 → ${totalAmount.value.toLocaleString()}원)\n` +
        `저장 후 정산 > 수금 탭에서 재결제해주세요.`,
      icon: 'pi pi-exclamation-triangle',
      acceptProps: { label: '수정', severity: 'danger' },
      rejectProps: { label: '취소', severity: 'secondary', outlined: true },
      accept: run,
    })
    return
  }
  run()
}

const CORRECTION_TOASTS: Record<PaymentCorrectionAction, ToastMessageOptions> = {
  NONE: { severity: 'success', summary: '주문 수정 완료', life: 2000 },
  ADJUSTED: {
    severity: 'success',
    summary: '주문 수정 완료',
    detail: '결제 금액도 함께 수정되었습니다',
    life: 2500,
  },
  CANCELED: {
    severity: 'warn',
    summary: '주문 수정 완료 — 재결제 필요',
    detail: '분할 결제가 취소되어 미수로 전환되었습니다. 정산 > 수금 탭에서 재결제해주세요.',
    life: 5000,
  },
}

// 주문완료 단축키 — Ctrl+Shift+Space. KeepAlive 캐시 상태에서도 다른 페이지 활성 시엔 안 발동.
const route = useRoute()
useEventListener(window, 'keydown', (e: KeyboardEvent) => {
  if (route.name !== 'order') return
  console.log(e)
  if (!(e.ctrlKey && e.shiftKey && e.code === 'Space')) return
  e.preventDefault()
  onOrder()
})
</script>
