-- =====================================================
-- 봉투(BONGTOO) 02. 테이블 생성 (확정 스키마 v1.4)
-- 순서: users → event → event_side → guest_member → guest → admin_log
-- =====================================================
USE bongtoo;

-- [필수] 관리자 (신랑·신부 / 유족)
CREATE TABLE users (
    user_id        BIGINT       NOT NULL AUTO_INCREMENT,
    login_id       VARCHAR(50)  NOT NULL COMMENT '로그인 아이디',
    password_hash  VARCHAR(100) NOT NULL COMMENT 'BCrypt 해시 (원문 저장 금지)',
    name           VARCHAR(50)  NOT NULL,
    role           VARCHAR(10)  NOT NULL DEFAULT 'OWNER' COMMENT 'ADMIN=전체 행사, OWNER=신랑·신부 본인 행사',
    created_at     DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (user_id),
    UNIQUE KEY uk_users_login_id (login_id)
) ENGINE=InnoDB COMMENT='관리자 계정';

-- [필수] 행사 (결혼식·장례식 공통)
CREATE TABLE event (
    event_id            BIGINT       NOT NULL AUTO_INCREMENT,
    owner_id            BIGINT       NOT NULL COMMENT '행사 관리자',
    event_type          ENUM('WEDDING','FUNERAL') NOT NULL,
    title               VARCHAR(100) NOT NULL,
    event_at            DATETIME     NOT NULL,
    venue_name          VARCHAR(100) NOT NULL,
    venue_address       VARCHAR(200) NULL,
    access_pin_hash     VARCHAR(100) NOT NULL COMMENT '태블릿 입장 PIN 해시',
    status              ENUM('READY','OPEN','CLOSED') NOT NULL DEFAULT 'READY',
    checkin_code        CHAR(10)     NOT NULL COMMENT 'QR URL용 공개 난수 코드',
    qr_checkin_enabled  TINYINT(1)   NOT NULL DEFAULT 1 COMMENT 'QR 웹 접수 허용',
    meal_ticket_enabled TINYINT(1)   NOT NULL DEFAULT 1 COMMENT '식권 사용 (장례식은 보통 0)',
    thanks_photo_public TINYINT(1)   NOT NULL DEFAULT 0 COMMENT '감사 카드에서 하객에게 사진 공개',
    last_kiosk_no       INT UNSIGNED NOT NULL DEFAULT 0    COMMENT '태블릿·관리자 번호 (1번부터)',
    last_qr_no          INT UNSIGNED NOT NULL DEFAULT 5000 COMMENT 'QR 번호 (5001번부터)',
    created_at          DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at          DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    PRIMARY KEY (event_id),
    UNIQUE KEY uk_event_checkin_code (checkin_code),
    CONSTRAINT chk_event_kiosk_range CHECK (last_kiosk_no < 5001),
    CONSTRAINT fk_event_owner FOREIGN KEY (owner_id) REFERENCES users (user_id) ON DELETE RESTRICT
) ENGINE=InnoDB COMMENT='행사';

-- [필수] 접수 구분(측): 신랑측/신부측, 상주별
CREATE TABLE event_side (
    side_id     BIGINT      NOT NULL AUTO_INCREMENT,
    event_id    BIGINT      NOT NULL,
    label       VARCHAR(30) NOT NULL COMMENT '신랑측 / 신부측 / 장남 ○○○',
    sort_order  TINYINT UNSIGNED NOT NULL DEFAULT 1,
    PRIMARY KEY (side_id),
    UNIQUE KEY uk_side_event_label (event_id, label),
    UNIQUE KEY uk_side_event_order (event_id, sort_order),
    UNIQUE KEY uk_side_event_side  (event_id, side_id),
    CONSTRAINT fk_side_event FOREIGN KEY (event_id) REFERENCES event (event_id) ON DELETE RESTRICT
) ENGINE=InnoDB COMMENT='행사별 접수 구분(측)';

-- 하객 소셜 회원 (네이버/카카오)
CREATE TABLE guest_member (
    member_id         BIGINT       NOT NULL AUTO_INCREMENT,
    provider          ENUM('KAKAO','NAVER') NOT NULL,
    provider_user_id  VARCHAR(100) NOT NULL,
    name              VARCHAR(50)  NULL,
    phone             VARCHAR(20)  NULL COMMENT '숫자만, 동의한 경우만',
    affiliation       VARCHAR(50)  NULL COMMENT '하객이 저장한 기본 소속',
    last_login_at     DATETIME     NULL,
    created_at        DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at        DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    PRIMARY KEY (member_id),
    UNIQUE KEY uk_member_provider (provider, provider_user_id)
) ENGINE=InnoDB COMMENT='하객 소셜 회원';

-- [필수] 하객 (QR·태블릿·관리자 접수 모두 이 테이블 하나)
CREATE TABLE guest (
    guest_id         BIGINT       NOT NULL AUTO_INCREMENT,
    event_id         BIGINT       NOT NULL,
    side_id          BIGINT       NOT NULL,
    receipt_no       INT UNSIGNED NOT NULL COMMENT '태블릿 1~ / QR 5001~',
    name             VARCHAR(50)  NOT NULL COMMENT '이름 또는 단체명',
    relation         VARCHAR(20)  NOT NULL COMMENT '친척/지인/직장/기타',
    affiliation      VARCHAR(50)  NOT NULL COMMENT '소속: 동명이인 식별',
    phone            VARCHAR(20)  NULL,
    amount           INT UNSIGNED NOT NULL,
    pay_method       ENUM('CASH','TRANSFER') NOT NULL DEFAULT 'CASH',
    entry_channel    ENUM('QR_WEB','KIOSK','ADMIN') NOT NULL DEFAULT 'KIOSK',
    member_id        BIGINT       NULL,
    login_provider   ENUM('KAKAO','NAVER') NULL COMMENT '간편 로그인으로 접수한 경우만',
    thanks_agree     TINYINT(1)   NOT NULL DEFAULT 0 COMMENT '감사 문자 받기 동의',
    thanks_sent_at   DATETIME     NULL COMMENT '감사 문자 보낸 시각',
    meal_count       TINYINT UNSIGNED NOT NULL DEFAULT 0 COMMENT '식사 인원 = 식권 수',
    ticket_issued_at DATETIME     NULL COMMENT '식권 지급 시각 (NULL=미지급)',
    view_token       CHAR(32)     NULL COMMENT 'QR 하객 완료 화면 주소용 난수',
    is_verified      TINYINT(1)   NOT NULL DEFAULT 0 COMMENT '봉투 대조 완료',
    memo             VARCHAR(255) NULL,
    created_at       DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at       DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    deleted_at       DATETIME     NULL COMMENT 'NULL=정상 (소프트 삭제)',
    PRIMARY KEY (guest_id),
    UNIQUE KEY uk_guest_event_receipt (event_id, receipt_no),
    UNIQUE KEY uk_guest_view_token (view_token),
    KEY idx_guest_side_name (side_id, name),
    KEY idx_guest_event_channel (event_id, entry_channel),
    CONSTRAINT chk_guest_amount CHECK (amount > 0),
    CONSTRAINT chk_guest_meal   CHECK (meal_count <= 20),
    CONSTRAINT chk_guest_range  CHECK ((entry_channel = 'QR_WEB') = (receipt_no >= 5001)),
    CONSTRAINT fk_guest_side   FOREIGN KEY (event_id, side_id) REFERENCES event_side (event_id, side_id) ON DELETE RESTRICT,
    CONSTRAINT fk_guest_member FOREIGN KEY (member_id) REFERENCES guest_member (member_id) ON DELETE SET NULL
) ENGINE=InnoDB COMMENT='하객·조문객 및 금액';

-- [선택] 관리자 작업 기록
CREATE TABLE admin_log (
    log_id      BIGINT       NOT NULL AUTO_INCREMENT,
    user_id     BIGINT       NOT NULL,
    action      VARCHAR(20)  NOT NULL COMMENT 'UPDATE/DELETE/VERIFY/DOWNLOAD',
    target_id   BIGINT       NULL,
    detail      VARCHAR(500) NULL,
    created_at  DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (log_id),
    CONSTRAINT fk_log_user FOREIGN KEY (user_id) REFERENCES users (user_id)
) ENGINE=InnoDB COMMENT='관리자 작업 기록';