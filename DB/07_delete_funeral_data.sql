-- =====================================================
-- 봉투(BONGTOO) 07. 장례식 테스트 데이터 삭제
-- 이미 예전 03_insert_test_data.sql 로 장례식 데이터를 넣은 DB에서 한 번만 실행하세요.
-- (새로 DB를 만드는 경우엔 03 파일에 장례식이 없어서 실행할 필요 없어요)
-- 순서 중요: 하객 → 측 → 행사 → 관리자 (서로 연결된 것부터 지워야 에러가 안 나요)
-- =====================================================
USE bongtoo;

START TRANSACTION;

-- ① 장례식 행사의 하객(조문객)
DELETE g FROM guest g
  JOIN event e ON e.event_id = g.event_id
 WHERE e.event_type = 'FUNERAL';

-- ② 장례식 행사의 측(상주)
DELETE s FROM event_side s
  JOIN event e ON e.event_id = s.event_id
 WHERE e.event_type = 'FUNERAL';

-- ③ 장례식 행사
DELETE FROM event WHERE event_type = 'FUNERAL';

-- ④ 테스트용 장례식 관리자 계정 (남은 행사·작업 기록이 없을 때만)
DELETE u FROM users u
 WHERE u.login_id = 'owner02'
   AND NOT EXISTS (SELECT 1 FROM event e WHERE e.owner_id = u.user_id)
   AND NOT EXISTS (SELECT 1 FROM admin_log l WHERE l.user_id = u.user_id);

COMMIT;

-- 확인: 결혼식만 남았는지
SELECT event_id, event_type, title FROM event;
SELECT login_id, name FROM users;
