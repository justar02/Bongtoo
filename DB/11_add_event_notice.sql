-- =====================================================
-- 봉투(BONGTOO) 11. 관리자 알림 (상단 종 아이콘)
--  - 운영자(admin)·신랑·신부가 관리자 화면에서 수정한 내용을 행사별로 남겨요
--  - 예) 금액 정정, 접수 삭제, 수동 추가, 식권 수량 변경·지급 취소, 행사 설정·접수 상태 변경
-- ※ 이미 운영 중인 DB 에는 이 파일만 한 번 실행하면 돼요
-- =====================================================

USE bongtoo;

CREATE TABLE IF NOT EXISTS event_notice (
    notice_id   BIGINT       NOT NULL AUTO_INCREMENT,
    event_id    BIGINT       NOT NULL,
    user_id     BIGINT       NULL                 COMMENT '수정한 계정',
    actor_name  VARCHAR(50)  NOT NULL             COMMENT '수정한 사람 이름 (화면 표시용)',
    actor_role  VARCHAR(10)  NULL                 COMMENT 'ADMIN / OWNER',
    kind        VARCHAR(20)  NOT NULL             COMMENT 'GUEST_ADD/GUEST_EDIT/GUEST_DELETE/MEAL_CHANGE/TICKET_CANCEL/SETTINGS/STATUS',
    message     VARCHAR(300) NOT NULL,
    created_at  DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (notice_id),
    KEY idx_notice_event (event_id, notice_id),
    CONSTRAINT fk_notice_event FOREIGN KEY (event_id) REFERENCES event (event_id),
    CONSTRAINT fk_notice_user  FOREIGN KEY (user_id)  REFERENCES users (user_id)
) ENGINE=InnoDB COMMENT='관리자 알림 (행사별 수정 기록)';

-- 확인
SHOW COLUMNS FROM event_notice;
