-- =====================================================
-- 봉투(BONGTOO) 06. 조회 쿼리 모음
-- ※ 기대값은 03_insert_test_data.sql 실행 직후 기준
-- ※ event_id = 1 (결혼식), 2 (장례식). 다른 행사를 보려면 숫자만 바꾸기
-- =====================================================
USE bongtoo;


-- ===================== A. 행사 정보 =====================

-- A-1. 전체 행사 목록 (관리자별)
SELECT e.event_id, u.name AS 관리자, e.event_type AS 유형, e.title AS 행사명,
       DATE_FORMAT(e.event_at, '%Y-%m-%d %H:%i') AS 일시, e.venue_name AS 장소,
       e.status AS 상태, e.meal_ticket_enabled AS 식권사용
  FROM event e
  JOIN users u ON u.user_id = e.owner_id
 ORDER BY e.event_at;
-- 기대값: 2행 (결혼식 OPEN 식권 1 / 장례식 OPEN 식권 0)

-- A-2. 행사별 측(접수 구분) 목록
SELECT e.title AS 행사명, s.sort_order AS 순서, s.label AS 측
  FROM event_side s
  JOIN event e ON e.event_id = s.event_id
 ORDER BY e.event_id, s.sort_order;
-- 기대값: 결혼식 2개(신랑측·신부측), 장례식 3개(장남·차남·장녀)

-- A-3. 현재 번호 카운터 (다음 번호가 몇 번인지)
SELECT event_id, title,
       last_kiosk_no + 1 AS 다음_태블릿번호,
       last_qr_no + 1    AS 다음_QR번호
  FROM event;
-- 기대값: 결혼식 5 / 5003, 장례식 4 / 5001


-- ===================== B. 하객 목록·검색 (관리자 화면) =====================

-- B-1. 결혼식 전체 하객 목록 (번호순)
SELECT g.receipt_no AS 번호, s.label AS 측, g.name AS 이름, g.relation AS 관계,
       g.affiliation AS 소속, g.amount AS 금액,
       CASE g.pay_method WHEN 'CASH' THEN '현장 봉투' ELSE '계좌이체' END AS 전달방식,
       CASE g.entry_channel WHEN 'QR_WEB' THEN 'QR' WHEN 'KIOSK' THEN '태블릿' ELSE '관리자' END AS 경로,
       g.meal_count AS 식사, IF(g.ticket_issued_at IS NULL, '', '지급') AS 식권,
       IF(g.is_verified = 1, 'O', '') AS 대조
  FROM guest g
  JOIN event_side s ON s.side_id = g.side_id
 WHERE g.event_id = 1 AND g.deleted_at IS NULL
 ORDER BY g.receipt_no;
-- 기대값: 6행 (1, 2, 3, 4, 5001, 5002)

-- B-2. 이름으로 검색 (동명이인은 소속으로 구분)
SELECT g.receipt_no AS 번호, s.label AS 측, g.name AS 이름, g.affiliation AS 소속, g.amount AS 금액
  FROM guest g
  JOIN event_side s ON s.side_id = g.side_id
 WHERE g.event_id = 1 AND g.deleted_at IS NULL
   AND g.name LIKE '%김민수%'
 ORDER BY g.receipt_no;
-- 기대값: 2행 (1번 신랑측 가천대 동기 / 2번 신부측 테스트상사)

-- B-3. 소속으로 검색
SELECT receipt_no AS 번호, name AS 이름, affiliation AS 소속, amount AS 금액
  FROM guest
 WHERE event_id = 1 AND deleted_at IS NULL
   AND affiliation LIKE '%테스트상사%';
-- 기대값: 2행 (2번 김민수, 3번 테스트상사 개발팀 일동)

-- B-4. 측별로 보기 (신랑측: side_id = 1, 신부측: 2)
SELECT receipt_no AS 번호, name AS 이름, relation AS 관계, affiliation AS 소속, amount AS 금액
  FROM guest
 WHERE event_id = 1 AND side_id = 1 AND deleted_at IS NULL
 ORDER BY receipt_no;
-- 기대값: 4행 (1, 3, 4, 5001)

-- B-5. 접수 경로별로 보기 (POS식) — 'QR_WEB' / 'KIOSK' / 'ADMIN'
SELECT receipt_no AS 번호, name AS 이름, amount AS 금액, pay_method AS 전달방식
  FROM guest
 WHERE event_id = 1 AND entry_channel = 'QR_WEB' AND deleted_at IS NULL
 ORDER BY receipt_no;
-- 기대값: 2행 (5001 정수진, 5002 이영희)

-- B-6. 계좌이체 하객만
SELECT receipt_no AS 번호, name AS 이름, amount AS 금액, is_verified AS 대조
  FROM guest
 WHERE event_id = 1 AND pay_method = 'TRANSFER' AND deleted_at IS NULL;
-- 기대값: 1행 (5002 이영희 300000)


-- ===================== C. 번호로 1명 조회 (도우미 · 대조 모드) =====================

-- C-1. 도우미: 번호로 식권 지급 대상 확인 (금액·연락처는 보여주지 않음)
SELECT g.receipt_no AS 번호, g.name AS 이름, s.label AS 측, g.entry_channel AS 경로,
       g.pay_method AS 전달방식, g.meal_count AS 식사인원,
       IFNULL(DATE_FORMAT(g.ticket_issued_at, '%H:%i'), '미지급') AS 식권
  FROM guest g
  JOIN event_side s ON s.side_id = g.side_id
 WHERE g.event_id = 1 AND g.receipt_no = 5001 AND g.deleted_at IS NULL;
-- 기대값: 5001 정수진 신랑측 QR_WEB CASH 2 미지급

-- C-2. 관리자 대조 모드: 봉투 번호로 금액 확인
SELECT receipt_no AS 번호, name AS 이름, affiliation AS 소속, amount AS 금액,
       pay_method AS 전달방식, is_verified AS 대조
  FROM guest
 WHERE event_id = 1 AND receipt_no = 3 AND deleted_at IS NULL;
-- 기대값: 3 테스트상사 개발팀 일동 150000 CASH 0

-- C-3. 하객 휴대폰 완료 화면 (view_token으로만 조회)
SELECT receipt_no AS 번호, name AS 이름, meal_count AS 식사인원,
       IF(ticket_issued_at IS NULL, '접수대에서 화면을 보여주세요', '식권 수령 완료') AS 상태
  FROM guest
 WHERE view_token = 'vt000000000000000000000000005001';
-- 기대값: 5001 정수진 2 '접수대에서 화면을 보여주세요'


-- ===================== D. 통계 (대시보드) =====================

-- D-1. 행사 전체 요약
SELECT COUNT(*) AS 하객수, SUM(amount) AS 합계,
       SUM(pay_method = 'CASH') AS 현금건수, SUM(pay_method = 'TRANSFER') AS 이체건수,
       SUM(meal_count) AS 식사인원, SUM(is_verified = 0) AS 미대조
  FROM guest
 WHERE event_id = 1 AND deleted_at IS NULL;
-- 기대값: 6명 750000 / 현금 5 이체 1 / 식사 8 / 미대조 5

-- D-2. 측별 통계 (하객 0명인 측도 0으로 표시)
SELECT s.label AS 측, COUNT(g.guest_id) AS 하객수, COALESCE(SUM(g.amount), 0) AS 합계,
       COALESCE(SUM(g.pay_method = 'TRANSFER'), 0) AS 이체건수
  FROM event_side s
  LEFT JOIN guest g ON g.side_id = s.side_id AND g.deleted_at IS NULL
 WHERE s.event_id = 1
 GROUP BY s.side_id, s.label, s.sort_order
 ORDER BY s.sort_order;
-- 기대값: 신랑측 4명 400000 0 / 신부측 2명 350000 1

-- D-3. 경로별 통계 (POS식: QR / 태블릿 / 관리자)
SELECT entry_channel AS 경로, COUNT(*) AS 하객수, SUM(amount) AS 합계,
       SUM(meal_count) AS 식사인원, SUM(ticket_issued_at IS NOT NULL) AS 식권지급
  FROM guest
 WHERE event_id = 1 AND deleted_at IS NULL
 GROUP BY entry_channel;
-- 기대값: QR_WEB 2명 400000 / KIOSK 3명 300000 / ADMIN 1명 50000

-- D-4. 관계별 통계
SELECT relation AS 관계, COUNT(*) AS 하객수, SUM(amount) AS 합계
  FROM guest
 WHERE event_id = 1 AND deleted_at IS NULL
 GROUP BY relation
 ORDER BY 합계 DESC;
-- 기대값: 친척 1명 300000 / 지인 3명 250000 / 직장 2명 200000

-- D-5. 장례식 상주별 통계 (같은 쿼리, event_id만 2)
SELECT s.label AS 상주, COUNT(g.guest_id) AS 조문객수, COALESCE(SUM(g.amount), 0) AS 합계
  FROM event_side s
  LEFT JOIN guest g ON g.side_id = s.side_id AND g.deleted_at IS NULL
 WHERE s.event_id = 2
 GROUP BY s.side_id, s.label, s.sort_order
 ORDER BY s.sort_order;
-- 기대값: 장남 1명 100000 / 차남 1명 50000 / 장녀 1명 100000


-- ===================== E. 식권 =====================

-- E-1. 식권 지급 현황 요약
SELECT SUM(meal_count) AS 전체식사인원,
       SUM(CASE WHEN ticket_issued_at IS NOT NULL THEN meal_count ELSE 0 END) AS 지급한식권,
       SUM(CASE WHEN ticket_issued_at IS NULL     THEN meal_count ELSE 0 END) AS 미지급식권
  FROM guest
 WHERE event_id = 1 AND deleted_at IS NULL;
-- 기대값: 8 / 5 / 3

-- E-2. 식권 미수령 하객 (식사 인원은 있는데 아직 안 받음)
SELECT receipt_no AS 번호, name AS 이름, meal_count AS 식사인원
  FROM guest
 WHERE event_id = 1 AND deleted_at IS NULL AND meal_count > 0 AND ticket_issued_at IS NULL
 ORDER BY receipt_no;
-- 기대값: 5001 정수진 2 / 5002 이영희 1


-- ===================== F. 봉투 대조·정산 (행사 후) =====================

-- F-1. 미대조 목록 (0건이 되면 정산 완료)
SELECT receipt_no AS 번호, name AS 이름, amount AS 금액, pay_method AS 전달방식, entry_channel AS 경로
  FROM guest
 WHERE event_id = 1 AND is_verified = 0 AND deleted_at IS NULL
 ORDER BY receipt_no;
-- 기대값: 5행 (2, 3, 4, 5001, 5002)

-- F-2. 측별 엑셀 다운로드용 (신랑측: side_id = 1)
SELECT g.receipt_no AS 접수번호, g.name AS 이름, s.label AS 구분, g.relation AS 관계,
       g.affiliation AS 소속, g.amount AS 금액,
       CASE g.pay_method WHEN 'CASH' THEN '현장 봉투' ELSE '계좌이체' END AS 전달방식,
       CASE g.entry_channel WHEN 'KIOSK' THEN '태블릿' WHEN 'QR_WEB' THEN 'QR 웹' ELSE '관리자 입력' END AS 접수경로,
       g.meal_count AS 식사인원,
       IF(g.ticket_issued_at IS NULL, '', '지급') AS 식권,
       DATE_FORMAT(g.created_at, '%Y-%m-%d %H:%i') AS 접수시간,
       IF(g.is_verified = 1, 'O', '') AS 봉투확인
  FROM guest g
  JOIN event_side s ON s.side_id = g.side_id
 WHERE g.event_id = 1 AND g.side_id = 1 AND g.deleted_at IS NULL
 ORDER BY g.receipt_no;
-- 기대값: 4행 (1, 3, 4, 5001)


-- ===================== G. 점검용 =====================

-- G-1. 중복 제출 의심 (같은 이름 + 같은 연락처 2건 이상)
SELECT name AS 이름, phone AS 연락처, COUNT(*) AS 건수
  FROM guest
 WHERE event_id = 1 AND deleted_at IS NULL AND phone IS NOT NULL
 GROUP BY name, phone
HAVING COUNT(*) > 1;
-- 기대값: 0행 (테스트 데이터에는 중복 없음)

-- G-2. 동명이인 확인 (같은 이름이 2명 이상)
SELECT name AS 이름, COUNT(*) AS 인원, GROUP_CONCAT(affiliation SEPARATOR ' / ') AS 소속들
  FROM guest
 WHERE event_id = 1 AND deleted_at IS NULL
 GROUP BY name
HAVING COUNT(*) > 1;
-- 기대값: 김민수 2명 (가천대 동기 / 테스트상사)

-- G-3. 간편로그인 회원과 접수 내역
SELECT m.provider AS 제공사, m.name AS 회원이름, m.affiliation AS 저장소속,
       e.title AS 행사, g.receipt_no AS 번호, g.amount AS 금액
  FROM guest_member m
  LEFT JOIN guest g ON g.member_id = m.member_id AND g.deleted_at IS NULL
  LEFT JOIN event e ON e.event_id = g.event_id;
-- 기대값: NAVER 정수진 가천대 컴공 21학번 / 결혼식 5001 100000