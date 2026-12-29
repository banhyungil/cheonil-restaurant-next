import type { APIRequestContext } from '@playwright/test'

/**
 * e2e seed(e2e/fixtures/db/R__e2e_seed.sql) 로 들어간 기본 데이터 이름.
 * seq 는 실행마다 고정이 아니므로 이름으로 조회해 쓴다 — seed 를 바꾸면 여기도 함께 갱신.
 */
export const SEED = {
  stores: {
    meat: '중앙시장 정육점',
    fish: '중앙시장 수산',
    office: '한빛빌딩 3층',
  },
  menus: {
    kimchiStew: { nm: '김치찌개', price: 8000 },
    soybeanStew: { nm: '된장찌개', price: 8000 },
    porkStirFry: { nm: '제육볶음', price: 9000 },
    rice: { nm: '공기밥', price: 1000 },
  },
} as const

const API = 'http://localhost:18081/api'

export interface SeedStore {
  seq: number
  nm: string
}
export interface SeedMenu {
  seq: number
  nm: string
  price: number
}

/** seed 매장을 이름으로 조회. */
export async function seedStore(request: APIRequestContext, nm: string): Promise<SeedStore> {
  const list: SeedStore[] = await (await request.get(`${API}/stores`)).json()
  const store = list.find((s) => s.nm === nm)
  if (!store) throw new Error(`seed 매장 없음: ${nm}`)
  return store
}

/** seed 메뉴를 이름으로 조회. */
export async function seedMenu(request: APIRequestContext, nm: string): Promise<SeedMenu> {
  const list: SeedMenu[] = await (await request.get(`${API}/menus`)).json()
  const menu = list.find((m) => m.nm === nm)
  if (!menu) throw new Error(`seed 메뉴 없음: ${nm}`)
  return menu
}
