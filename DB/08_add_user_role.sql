-- =====================================================================
-- 08. 계정 권한(role) 추가
--   ADMIN : 등록된 모든 행사 관리 (운영자)
--   OWNER : 신랑·신부 계정 → 자기 행사만 관리 (회원가입하면 기본 OWNER)
-- 이미 만든 DB에 한 번만 실행하세요. (로컬 MySQL, EC2 MySQL 둘 다)
-- =====================================================================
USE bongtoo;

-- 1) role 컬럼 추가 (기존 계정은 전부 OWNER 가 돼요)
ALTER TABLE users
  ADD COLUMN role VARCHAR(10) NOT NULL DEFAULT 'OWNER' COMMENT 'ADMIN=전체 행사, OWNER=본인 행사' AFTER name;

-- 2) 운영자 계정 admin 만들기 (비밀번호: admin1234 → 로그인 후 꼭 바꾸기)
INSERT INTO users (login_id, password_hash, name, role)
VALUES ('admin', SHA2('admin1234', 256), '운영자', 'ADMIN');

-- 3) 확인
SELECT user_id, login_id, name, role FROM users;
