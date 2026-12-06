-- =====================================================
-- 봉투(BONGTOO) 05. 애플리케이션 전용 계정
-- ※ 비밀번호를 바꿔서 실행하고, 실제 비밀번호는 GitHub에 올리지 않기
-- =====================================================
CREATE USER IF NOT EXISTS 'bongtoo_app'@'localhost' IDENTIFIED BY '1234'; 
GRANT SELECT, INSERT, UPDATE, DELETE ON bongtoo.* TO 'bongtoo_app'@'localhost';
FLUSH PRIVILEGES;