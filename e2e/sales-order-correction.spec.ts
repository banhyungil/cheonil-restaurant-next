import { expect, type APIRequestContext, type Page, test } from '@playwright/test'

import { acceptConfirm, createOrder, createSplitPayment, row, uid } from './helpers/api'
import { SEED, seedMenu, seedStore } from './helpers/seed'

/**
 * 주문내역관리 > 주문 수정 — 분할 결제 건.
 * 정책: 금액이 바뀌면 분할 결제 전체 취소 + 미수 전환 (확인 창), 금액이 같으면 결제 유지.
 */

/** seed 매장 · 메뉴로 김치찌개 2개(16,000원) 주문 후 현금 6,000 + 카드 10,000 분할 결제. */
async function createSplitPaidOrder(request: APIRequestContext, cmt: string) {
  const store = await seedStore(request, SEED.stores.meat)
  const stew = await seedMenu(request, SEED.menus.kimchiStew.nm)
  const order = await createOrder(request, {
    storeSeq: store.seq,
    menus: [{ menuSeq: stew.seq, price: stew.price, cnt: 2 }],
    cmt,
  })
  await createSplitPayment(request, {
    orderSeq: order.seq,
    splits: [
      { payType: 'CASH', amount: 6000 },
      { payType: 'CARD', amount: 10_000 },
    ],
  })
  return { store, order }
}

/** 주문내역관리에서 매장 필터로 검색 — 복귀 시 필터 유지 검증용. */
async function searchByStore(page: Page, storeNm: string) {
  await page.goto('/sales')
  await page.locator('.sales-grid-filter-bar .p-select').first().click()
  await page.getByRole('option', { name: storeNm, exact: true }).click()
  await page.getByRole('button', { name: '검색' }).click()
  await expect(page).toHaveURL(/storeSeq=/)
}

/** 행 1건 선택 후 [수정] → 주문 화면 진입. */
async function openEdit(page: Page, cmt: string) {
  await row(page, cmt).locator('.p-checkbox').click()
  await page.getByRole('button', { name: '수정', exact: true }).click()
  await expect(page).toHaveURL(/\/orders$/)
  await expect(page.locator('.order-cart-panel')).toContainText(SEED.menus.kimchiStew.nm)
}

test.describe('주문내역관리 — 분할 결제 주문 수정', () => {
  test('금액이 바뀌면 확인 후 분할 결제가 취소되고 미수로 전환된다', async ({ page, request }) => {
    const cmt = `분할수정${uid()}`
    const { store } = await createSplitPaidOrder(request, cmt)

    await searchByStore(page, store.nm)
    const before = row(page, cmt)
    await expect(before).toContainText('분할')
    await expect(before).toContainText('완료')

    await openEdit(page, cmt)
    // 제육볶음 추가 → 16,000 → 25,000
    await page.getByRole('button', { name: new RegExp(`^${SEED.menus.porkStirFry.nm}`) }).click()
    await page.getByRole('button', { name: '수정완료' }).click()

    const dialog = page.locator('.p-confirmdialog')
    await expect(dialog).toContainText('분할 결제 주문 수정')
    await expect(dialog).toContainText('16,000원 → 25,000원')
    await acceptConfirm(page)

    await expect(
      page.locator('.p-toast-summary').filter({ hasText: '주문 수정 완료 — 재결제 필요' }),
    ).toBeVisible()

    // 필터(매장) 유지한 채 복귀
    await expect(page).toHaveURL(new RegExp(`/sales\\?.*storeSeq=${store.seq}`))
    await expect(page.locator('.sales-grid-filter-bar')).toContainText(store.nm)

    const after = row(page, cmt)
    await expect(after).toContainText('25,000원')
    await expect(after).toContainText('미수')
    await expect(after).toContainText('미결제')
  })

  test('확인 창에서 취소하면 저장되지 않는다', async ({ page, request }) => {
    const cmt = `분할취소${uid()}`
    const { store } = await createSplitPaidOrder(request, cmt)

    await searchByStore(page, store.nm)
    await openEdit(page, cmt)
    await page.getByRole('button', { name: new RegExp(`^${SEED.menus.rice.nm}`) }).click()
    await page.getByRole('button', { name: '수정완료' }).click()
    await page.locator('.p-confirmdialog-reject-button').click()

    // 주문 화면에 머무르고, 서버 데이터는 그대로
    await expect(page).toHaveURL(/\/orders$/)
    await page.goto(`/sales?storeSeq=${store.seq}`)
    const r = row(page, cmt)
    await expect(r).toContainText('16,000원')
    await expect(r).toContainText('분할')
  })

  test('금액이 같으면 확인 없이 저장되고 분할 결제가 유지된다', async ({ page, request }) => {
    const id = uid()
    const cmt = `분할유지${id}`
    const newCmt = `분할유지수정${id}`
    const { store } = await createSplitPaidOrder(request, cmt)

    await searchByStore(page, store.nm)
    await openEdit(page, cmt)
    await page.locator('#order-memo').fill(newCmt)
    await page.getByRole('button', { name: '수정완료' }).click()

    await expect(page.locator('.p-toast-summary').filter({ hasText: /^주문 수정 완료$/ })).toBeVisible()
    await expect(page.locator('.p-confirmdialog')).toHaveCount(0)
    await expect(page).toHaveURL(new RegExp(`/sales\\?.*storeSeq=${store.seq}`))

    const r = row(page, newCmt)
    await expect(r).toContainText('16,000원')
    await expect(r).toContainText('분할')
    await expect(r).toContainText('완료')
  })
})
