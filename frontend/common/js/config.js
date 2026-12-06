/* =========================================================
   봉투(BONGTOO) 프론트 설정 — 서버 주소는 여기 한 곳에서만 바꿔요
   ---------------------------------------------------------
   ① 내 PC에서 개발 : VS Code Live Server로 열고, 주소창을
      http://localhost:5500/... 처럼 "localhost"로 여세요.
      (127.0.0.1로 열면 로그인 쿠키가 다른 사이트로 취급돼 로그인이 유지되지 않아요)
   ② AWS 서버 사용 : API_BASE를 'http://54.180.121.102:8080' 으로 바꾸세요.
      단, 화면과 서버 주소가 다르면 로그인 쿠키가 안 붙을 수 있어서,
      배포할 때는 frontend 폴더를 bongtoo/src/main/resources/static 에
      복사해서 서버와 같은 주소로 여는 걸 추천해요. 그때는 API_BASE = '' 로 두면 돼요.
   ========================================================= */
const CONFIG = {
  API_BASE: (location.port === '8080' || location.hostname === '54.180.121.102')
    ? ''                                                  // 서버와 같은 주소에서 열렸으면 빈칸
    : `${location.protocol}//${location.hostname}:8080`,  // Live Server 로 열었으면 같은 컴퓨터의 8080 (localhost·192.168.x.x 모두)
  // API_BASE: 'http://54.180.121.102:8080',   // ← AWS 서버로 바로 붙이고 싶을 때

  // 이미지 폴더: 이 config.js 위치(common/js/) 기준으로 계산 → 어느 폴더의 화면에서 불러도 맞는 경로
  IMG: new URL('../assets/images/', document.currentScript.src).href,
  AUTO_REFRESH_MS: 30000,             // 관리자 화면 자동 새로고침 (30초)
  CHECKIN_POLL_MS: 5000,              // 하객 휴대폰 식권 상태 확인 간격
  AMOUNTS: [50000, 100000, 150000, 200000, 300000, 500000],
};
