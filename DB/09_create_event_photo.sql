-- =====================================================================
-- 09. 결혼식 사진 테이블
--   하객이 QR 화면에서 올린 사진의 정보만 저장해요.
--   사진 파일 자체는 S3(또는 서버 폴더)에 있고, 여기에는 그 위치(key)만 있어요.
-- 로컬 MySQL, EC2 MySQL 둘 다 한 번씩 실행하세요.
-- =====================================================================
USE bongtoo;

CREATE TABLE IF NOT EXISTS event_photo (
    photo_id       BIGINT       NOT NULL AUTO_INCREMENT,
    event_id       BIGINT       NOT NULL,
    storage_key    VARCHAR(200) NOT NULL COMMENT '원본 위치 (긴 변 2560px JPEG)',
    thumb_key      VARCHAR(200) NOT NULL COMMENT '목록용 작은 사진 위치 (480px)',
    uploader_name  VARCHAR(50)  NULL     COMMENT '올린 하객 이름 (선택)',
    width          INT          NOT NULL,
    height         INT          NOT NULL,
    size_bytes     INT          NOT NULL,
    created_at     DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (photo_id),
    KEY idx_photo_event_time (event_id, created_at),
    CONSTRAINT fk_photo_event FOREIGN KEY (event_id) REFERENCES event (event_id)
) ENGINE=InnoDB COMMENT='결혼식 사진 (파일은 S3)';
