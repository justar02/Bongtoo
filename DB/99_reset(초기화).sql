-- =====================================================
-- 봉투(BONGTOO) 99. 테이블 전체 삭제
-- 실행 후 02 → 03 순서로 다시 실행
-- =====================================================
USE bongtoo;
SET FOREIGN_KEY_CHECKS = 0;
DROP TABLE IF EXISTS thanks_message, event_photo, admin_log, guest, guest_member, event_side, event, users;
SET FOREIGN_KEY_CHECKS = 1;