-- =====================================================================
-- 10. 감사 문자
--   ① guest 에 "어떤 간편 로그인으로 접수했는지 / 감사 문자 받기 동의 / 보낸 시각" 추가
--   ①-2 event 에 "감사 카드에서 사진 공개" 켜기/끄기
--   ② 감사 문자 발송 기록 테이블 (즉시 발송 · 예약 발송 · 테스트 발송)
--   보낼 수 있는 하객 = 카카오·네이버로 로그인해서 접수 + 감사 문자 동의 + 연락처 있음
-- 이미 만든 DB에 한 번만 실행하세요. (로컬 MySQL, EC2 MySQL 둘 다)
--   ※ 02 로 DB를 새로 만든 경우엔 ①·①-2 컬럼이 이미 있어서 ALTER 두 개는 건너뛰고 ② 만 실행
-- =====================================================================
USE bongtoo;

-- ① guest 컬럼 추가
ALTER TABLE guest
    ADD COLUMN login_provider ENUM('KAKAO','NAVER') NULL COMMENT '간편 로그인으로 접수한 경우만' AFTER member_id,
    ADD COLUMN thanks_agree   TINYINT(1) NOT NULL DEFAULT 0 COMMENT '감사 문자 받기 동의' AFTER login_provider,
    ADD COLUMN thanks_sent_at DATETIME   NULL COMMENT '감사 문자 보낸 시각' AFTER thanks_agree;

-- ①-2 감사 카드에서 하객에게 결혼식 사진 공개 (기본 꺼짐 · 신랑·신부가 감사 문자 화면에서 켬)
ALTER TABLE event
    ADD COLUMN thanks_photo_public TINYINT(1) NOT NULL DEFAULT 0 COMMENT '감사 카드에서 하객에게 사진 공개';

-- ② 발송 기록
CREATE TABLE IF NOT EXISTS thanks_message (
    msg_id        BIGINT        NOT NULL AUTO_INCREMENT,
    event_id      BIGINT        NOT NULL,
    guest_id      BIGINT        NOT NULL,
    phone         VARCHAR(20)   NOT NULL COMMENT '보낸 번호 (숫자만)',
    text          VARCHAR(2000) NOT NULL COMMENT '{이름} 을 바꾼 실제 문구',
    status        ENUM('RESERVED','SENT','TEST','FAILED','CANCELED') NOT NULL,
    scheduled_at  DATETIME      NULL COMMENT '예약 발송 시각',
    sent_at       DATETIME      NULL,
    error         VARCHAR(255)  NULL,
    created_by    VARCHAR(50)   NULL COMMENT '보낸 관리자 아이디',
    created_at    DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (msg_id),
    KEY idx_thanks_event (event_id, created_at),
    KEY idx_thanks_reserved (status, scheduled_at),
    CONSTRAINT fk_thanks_event FOREIGN KEY (event_id) REFERENCES event (event_id) ON DELETE CASCADE,
    CONSTRAINT fk_thanks_guest FOREIGN KEY (guest_id) REFERENCES guest (guest_id) ON DELETE CASCADE
) ENGINE=InnoDB COMMENT='감사 문자 발송 기록';
