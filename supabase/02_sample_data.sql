-- =====================================================================
-- 봉투(BONGTOO) 테스트 데이터 (선택)
-- 사용법: 먼저 화면에서 회원가입을 한 뒤, 아래 'me@example.com' 을
--         내가 가입한 이메일로 바꾸고 SQL Editor 에서 Run.
-- 접수 번호(receipt_no)는 비워 두면 트리거가 자동으로 매겨요.
-- =====================================================================

-- 1) 내 기본 행사 정보 채우기
update public.events e
   set groom_name = '김신랑', bride_name = '이신부',
       wedding_date = '2026-12-12 12:00:00+09', venue_name = '테스트웨딩홀 그랜드홀',
       ticket_total = 200
  from auth.users u
 where u.id = e.owner_id and u.email = 'me@example.com';

-- 2) 하객 8명 넣기 (태블릿 4 · 관리자 1 · QR 웹 3)
insert into public.guest_records
  (event_id, guest_name, affiliation, side, amount, pay_method, entry_channel, ticket_count, ticket_received, envelope_verified)
select e.id, g.guest_name, g.affiliation, g.side, g.amount, g.pay_method, g.entry_channel, g.ticket_count, g.ticket_received, g.envelope_verified
  from (select e.id                                    -- 내 행사 중 가장 먼저 만든 것 1개
          from public.events e
          join auth.users u on u.id = e.owner_id and u.email = 'me@example.com'
         order by e.created_at
         limit 1) e
 cross join (values
   ('김민수',               '가천대 동기',        '신랑측', 100000, 'CASH',     'KIOSK',  1, true,  true),
   ('김민수',               '테스트상사',         '신부측',  50000, 'CASH',     'KIOSK',  1, true,  false),
   ('테스트상사 개발팀 일동', '테스트상사',         '신랑측', 150000, 'CASH',     'KIOSK',  3, true,  false),
   ('박철수',               '고등학교 동창',      '신랑측',  50000, 'CASH',     'ADMIN',  0, false, false),
   ('정수진',               '가천대 컴공 21학번', '신랑측', 100000, 'CASH',     'QR_WEB', 2, false, false),
   ('이영희',               '이모',               '신부측', 300000, 'TRANSFER', 'QR_WEB', 1, false, false),
   ('최하객',               '대학 동아리',        '신부측',  50000, 'CASH',     'QR_WEB', 2, true,  false),
   ('오하객',               '외가',               '신랑측', 100000, 'TRANSFER', 'KIOSK',  1, true,  true)
 ) as g(guest_name, affiliation, side, amount, pay_method, entry_channel, ticket_count, ticket_received, envelope_verified);

-- 3) 확인
select r.receipt_no, r.guest_name, r.side, r.amount, r.entry_channel, r.ticket_count, r.ticket_received, r.envelope_verified
  from public.guest_records r
  join public.events e on e.id = r.event_id
  join auth.users u on u.id = e.owner_id and u.email = 'me@example.com'
 order by r.receipt_no;
