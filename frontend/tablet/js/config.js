/* =========================================================
   태블릿 웹 설정값 — 바꿀 일이 있으면 여기만 고쳐요
   ========================================================= */
const TABLET_CONFIG = {
  // Spring Boot 서버 주소
  //  - Live Server(5500)로 열면 → 같은 컴퓨터의 8080 포트 (localhost 든 192.168.x.x 든 그대로 따라감)
  //  - 서버(8080)가 직접 이 화면을 보여 주면 → 같은 주소('')
  API_BASE: location.port === '8080' ? '' : `${location.protocol}//${location.hostname}:8080`,

  // 데모 모드: 주소 끝에 ?mock=1 을 붙이면 서버 없이 화면만 테스트 (입장 PIN: 1234)
  MOCK: new URLSearchParams(location.search).get('mock') === '1',

  IMG: '../common/assets/images/',   // 아이콘 폴더 (frontend/common/assets/images)

  CONNECT_CODE_SEC: 180,         // 연결 코드 유효 시간 (3분)
  CONNECT_POLL_MS: 3000,         // 관리자 승인 확인 주기
  IDLE_LIMIT_SEC: 60,            // 입력 화면에서 이 시간 동안 터치가 없으면 처음으로
  IDLE_WARN_SEC: 10,             // 복귀 몇 초 전부터 안내할지
  DONE_SEC: 3,                   // 접수 완료 화면 카운트다운
  DONE_EXTEND_SEC: 5,            // 완료 화면을 터치하면 늘려 줄 시간
  RECEIPT_DIGITS: 3,             // 접수 번호 자릿수 (3 → #098, 4 → #0098)

  AMOUNTS: [50000, 100000, 150000, 200000, 300000, 500000],
  MEAL_MAX: 4,                   // 식사 인원 버튼 0 ~ 4
  RELATIONS: [
    { value: '친척', desc: '가족 · 친지', icon: 'users-blue' },
    { value: '지인', desc: '친구 · 동문 · 이웃', icon: 'mail-blue' },
    { value: '직장', desc: '회사 · 거래처', icon: 'wallet-blue' },
    { value: '기타', desc: '직접 입력', icon: 'dots-blue' },
  ],
};
