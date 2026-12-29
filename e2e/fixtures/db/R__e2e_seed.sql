-- ---------------------------------------------------------------------
-- e2e 기본 데이터 seed — 매장 / 메뉴 카테고리 + 판매 매장 + 메뉴
--
--   · start-backend.sh 가 Flyway location 에 이 폴더(filesystem)를 추가해 적용한다.
--     repeatable(R__) 이라 versioned migration 이 모두 끝난 뒤 실행된다.
--   · seq 는 지정하지 않는다 — sequence 를 그대로 진행시켜 테스트의 API 생성과 충돌하지 않게.
--   · 테스트는 이름으로 조회해 쓴다. 이름을 바꾸면 e2e/helpers/seed.ts 도 함께 갱신할 것.
--   · 주문 / 결제 같은 거래 데이터는 넣지 않는다 — 테스트마다 API 로 만들어 서로 영향이 없게.
-- ---------------------------------------------------------------------

insert into m_store_category (nm) values ('시장'), ('사무실'), ('상가');

insert into m_store (ctg_seq, nm, is_sale, is_purchase)
select c.seq, s.nm, true, false
from (values ('시장', '중앙시장 정육점'),
             ('시장', '중앙시장 수산'),
             ('사무실', '한빛빌딩 3층'),
             ('상가', '세븐미용실')) as s(ctg_nm, nm)
         join m_store_category c on c.nm = s.ctg_nm;

insert into m_menu_category (nm) values ('찌개'), ('볶음'), ('식사'), ('추가');

insert into m_menu (ctg_seq, nm, nm_s, price)
select c.seq, m.nm, m.nm_s, m.price
from (values ('찌개', '김치찌개', '김찌', 8000),
             ('찌개', '된장찌개', '된찌', 8000),
             ('찌개', '부대찌개', '부찌', 9000),
             ('볶음', '제육볶음', '제육', 9000),
             ('볶음', '오징어볶음', '오볶', 10000),
             ('식사', '비빔밥', '비빔', 8000),
             ('식사', '김치볶음밥', '김볶', 8000),
             ('추가', '공기밥', '공기', 1000),
             ('추가', '계란말이', '계말', 5000)) as m(ctg_nm, nm, nm_s, price)
         join m_menu_category c on c.nm = m.ctg_nm;
