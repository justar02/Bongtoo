USE bongtoo;
-- 테스트 관리자 생성
INSERT INTO users (login_id, password_hash, name)
VALUES (
    'admin_test',
    'TEMP_HASH_CHANGE_BEFORE_LOGIN',
    '테스트 관리자'
);
SELECT * FROM users;

-- 테스트 행사 만들기
SELECT
    COLUMN_NAME,
    COLUMN_TYPE,
    IS_NULLABLE,
    COLUMN_DEFAULT,
    EXTRA
FROM INFORMATION_SCHEMA.COLUMNS
WHERE TABLE_SCHEMA = 'bongtoo'
  AND TABLE_NAME = 'event'
ORDER BY ORDINAL_POSITION;

INSERT INTO event (
    owner_id,
    event_type,
    title,
    event_at,
    venue_name
)
SELECT
    user_id,
    'WEDDING',
    '테스트 결혼식',
    '2026-12-01 11:00:00',
    '가천대학교 컨벤션센터'
FROM users
WHERE login_id = 'admin_test';

SELECT * FROM event;

SELECT DATABASE();

SHOW CREATE TABLE event;

SHOW TRIGGERS WHERE `Table` = 'event';