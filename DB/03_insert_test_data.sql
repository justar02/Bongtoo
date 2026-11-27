-- =====================================================
-- 봉투(BONGTOO) 03. 테스트용 가짜 데이터
-- 결혼식: 태블릿 1~3번 · 관리자 4번 · QR 5001~5002번
-- 장례식: 태블릿 1~3번 (식권 없음)
-- =====================================================
USE bongtoo;

INSERT INTO users (login_id, password_hash, name) VALUES
('owner01', 'BCRYPT_HASH_PLACEHOLDER', '김신랑'),
('owner02', 'BCRYPT_HASH_PLACEHOLDER', '박상주');

INSERT INTO event (owner_id, event_type, title, event_at, venue_name, access_pin_hash, status, checkin_code, meal_ticket_enabled) VALUES
(1, 'WEDDING', '김신랑♥이신부 결혼식', '2026-12-12 12:00:00', '테스트웨딩홀 그랜드홀', 'BCRYPT_HASH_PLACEHOLDER', 'OPEN', 'Wd7kQ2pX9a', 1),
(2, 'FUNERAL', '故 박○○님 장례', '2026-12-20 10:00:00', '테스트장례식장 3호실', 'BCRYPT_HASH_PLACEHOLDER', 'OPEN', 'Fn3mR8tY1b', 0);

INSERT INTO event_side (event_id, label, sort_order) VALUES
(1, '신랑측', 1), (1, '신부측', 2),
(2, '장남 박○○', 1), (2, '차남 박○○', 2), (2, '장녀 박○○', 3);

INSERT INTO guest_member (provider, provider_user_id, name, phone, affiliation, last_login_at) VALUES
('NAVER', 'naver-test-0001', '정수진', '01000000005', '가천대 컴공 21학번', NOW());

-- 결혼식: 태블릿 1~3번(식권 바로 지급) + 관리자 수동 4번
INSERT INTO guest (event_id, side_id, receipt_no, name, relation, affiliation, amount, pay_method, entry_channel, meal_count, ticket_issued_at, is_verified) VALUES
(1, 1, 1, '김민수', '지인', '가천대 동기', 100000, 'CASH', 'KIOSK', 1, NOW(), 1),
(1, 2, 2, '김민수', '직장', '테스트상사',   50000, 'CASH', 'KIOSK', 1, NOW(), 0),
(1, 1, 3, '테스트상사 개발팀 일동', '직장', '테스트상사', 150000, 'CASH', 'KIOSK', 3, NOW(), 0),
(1, 1, 4, '박철수', '지인', '고등학교 동창', 50000, 'CASH', 'ADMIN', 0, NULL, 0);
UPDATE event SET last_kiosk_no = 4 WHERE event_id = 1;

-- 결혼식: QR 5001~5002번 (식권 아직 안 받음)
INSERT INTO guest (event_id, side_id, receipt_no, name, relation, affiliation, phone, amount, pay_method, entry_channel, member_id, meal_count, view_token) VALUES
(1, 1, 5001, '정수진', '지인', '가천대 컴공 21학번', '01000000005', 100000, 'CASH', 'QR_WEB', 1, 2, 'vt000000000000000000000000005001'),
(1, 2, 5002, '이영희', '친척', '이모', NULL, 300000, 'TRANSFER', 'QR_WEB', NULL, 1, 'vt000000000000000000000000005002');
UPDATE event SET last_qr_no = 5002 WHERE event_id = 1;

-- 장례식 조문객 3명 (식권 없음)
INSERT INTO guest (event_id, side_id, receipt_no, name, relation, affiliation, amount) VALUES
(2, 3, 1, '최조문', '직장', '장남 회사', 100000),
(2, 4, 2, '한조문', '지인', '차남 친구',  50000),
(2, 5, 3, '오조문', '친척', '외가',      100000);
UPDATE event SET last_kiosk_no = 3 WHERE event_id = 2;