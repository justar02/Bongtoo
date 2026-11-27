-- =====================================================
-- 봉투(BONGTOO) 04. 동작 확인 쿼리 (03 실행 직후 기준)
-- =====================================================
USE bongtoo;

-- ① 기본 확인 ---------------------------------------
SELECT COUNT(*) AS guest_cnt FROM guest;              -- 기대값: 9

-- ② QR 접수: 5001번대 번호 매기기 + 저장 -------------
START TRANSACTION;
SELECT last_qr_no + 1 INTO @no
  FROM event
 WHERE event_id = 1 AND status = 'OPEN' AND qr_checkin_enabled = 1
 FOR UPDATE;
UPDATE event SET last_qr_no = @no WHERE event_id = 1;
INSERT INTO guest (event_id, side_id, receipt_no, name, relation, affiliation, amount, pay_method,
                   entry_channel, meal_count, view_token)
VALUES (1, 2, @no, '최하객', '지인', '대학 동아리', 50000, 'CASH', 'QR_WEB', 2, 'vt000000000000000000000000005003');
COMMIT;
SELECT @no AS qr_receipt_no;                          -- 기대값: 5003

-- ③ 태블릿 접수: 1번대 번호 매기기 + 식권 바로 지급 ---
START TRANSACTION;
SELECT last_kiosk_no + 1 INTO @k FROM event WHERE event_id = 1 FOR UPDATE;
UPDATE event SET last_kiosk_no = @k WHERE event_id = 1;
INSERT INTO guest (event_id, side_id, receipt_no, name, relation, affiliation, amount, pay_method,
                   entry_channel, meal_count, ticket_issued_at)
VALUES (1, 1, @k, '오하객', '친척', '외가', 100000, 'CASH', 'KIOSK', 1, NOW());
COMMIT;
SELECT @k AS kiosk_receipt_no;                        -- 기대값: 5

-- ④ 식권 지급: 도우미가 번호로 조회 ------------------
SELECT receipt_no, name, entry_channel, pay_method, meal_count, ticket_issued_at
  FROM guest
 WHERE event_id = 1 AND receipt_no = 5001 AND deleted_at IS NULL;
-- 기대값: 정수진, QR_WEB, 식사 2명, ticket_issued_at = NULL

-- ⑤ 식권 지급: 첫 번째 (성공) -------------------------
UPDATE guest SET ticket_issued_at = NOW()
 WHERE event_id = 1 AND receipt_no = 5001 AND deleted_at IS NULL
   AND ticket_issued_at IS NULL AND meal_count > 0;
SELECT ROW_COUNT() AS affected;                       -- 기대값: 1 (지급 완료)

-- ⑥ 식권 지급: 같은 번호 한 번 더 (막혀야 정상) -------
UPDATE guest SET ticket_issued_at = NOW()
 WHERE event_id = 1 AND receipt_no = 5001 AND deleted_at IS NULL
   AND ticket_issued_at IS NULL AND meal_count > 0;
SELECT ROW_COUNT() AS affected;                       -- 기대값: 0 → "이미 지급됨"

-- ⑦ 경로별 통계 (POS식) ------------------------------
SELECT entry_channel, COUNT(*) AS cnt, SUM(amount) AS total,
       SUM(meal_count) AS meals, SUM(ticket_issued_at IS NOT NULL) AS ticket_done
  FROM guest
 WHERE event_id = 1 AND deleted_at IS NULL
 GROUP BY entry_channel;
-- 기대값: QR_WEB 3명 450000 / KIOSK 4명 400000 / ADMIN 1명 50000

-- ⑧ 측별 통계 ----------------------------------------
SELECT s.label, COUNT(g.guest_id) AS guest_cnt, COALESCE(SUM(g.amount), 0) AS total,
       SUM(g.entry_channel = 'QR_WEB') AS qr_cnt, SUM(g.pay_method = 'TRANSFER') AS transfer_cnt
  FROM event_side s
  LEFT JOIN guest g ON g.side_id = s.side_id AND g.deleted_at IS NULL
 WHERE s.event_id = 1
 GROUP BY s.side_id, s.label, s.sort_order
 ORDER BY s.sort_order;
-- 기대값: 신랑측 5명 500000 / 신부측 3명 400000

-- ⑨ 식권 미수령 목록 ---------------------------------
SELECT receipt_no, name, meal_count
  FROM guest
 WHERE event_id = 1 AND deleted_at IS NULL AND meal_count > 0 AND ticket_issued_at IS NULL
 ORDER BY receipt_no;
-- 기대값: 5002 이영희, 5003 최하객

-- ⑩ 잘못된 저장은 막히는지 (오류가 나야 정상) ---------
INSERT INTO guest (event_id, side_id, receipt_no, name, relation, affiliation, amount, entry_channel)
VALUES (1, 1, 50, '테스트', '기타', '기타', 1000, 'QR_WEB');
-- 기대값: Error 3819 Check constraint 'chk_guest_range' is violated