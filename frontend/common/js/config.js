/* =========================================================
   봉투(BONGTOO) 프론트 설정
   ---------------------------------------------------------
   API_BASE = '' → 화면이 열린 주소와 "같은 주소"의 /api 를 불러요.
   그래서 어느 쪽으로 열어도 코드를 바꿀 필요가 없어요.

   ① EC2 에서 열기     : http://54.180.121.102:8080/admin/login.html
                         (build.gradle 이 frontend 를 서버 안에 넣어 줌)
   ② 내 PC Live Server : http://localhost:5500/frontend/admin/login.html
                         .vscode/settings.json 의 Live Server 프록시가
                         /api 요청을 EC2(또는 내 PC 8080) 서버로 넘겨 줘요.
                         → 대상 서버는 settings.json 의 proxyUri 한 줄로 바꿔요.
   화면과 API 가 브라우저에서 같은 주소로 보여서 로그인 쿠키도 그대로 붙어요.
   ========================================================= */
const CONFIG = {
  API_BASE: '',

  // 이미지 폴더: 이 config.js 위치(common/js/) 기준으로 계산 → 어느 폴더의 화면에서 불러도 맞는 경로
  IMG: new URL('../assets/images/', document.currentScript.src).href,
  AUTO_REFRESH_MS: 30000,             // 관리자 화면 자동 새로고침 (30초)
  CHECKIN_POLL_MS: 5000,              // 하객 휴대폰 식권 상태 확인 간격
  AMOUNTS: [50000, 100000, 150000, 200000, 300000, 500000],
};
