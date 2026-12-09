/* =========================================================
   봉투(BONGTOO) API 서비스 — 서버 주소·요청 모양은 전부 여기에만 있어요
   화면 코드(js/pages/*.js)는 이 함수들만 부르고, URL을 직접 쓰지 않아요.
   [준비 중] 표시는 아직 백엔드 API가 없어서 임시 값으로 동작하는 함수예요.
   백엔드가 생기면 그 함수 안의 TODO 부분만 http(...) 호출로 바꾸면 돼요.
   ========================================================= */

/* ---------- 관리자 인증 ---------- */
const AuthService = {
  login: (loginId, password) => http('/api/auth/login', { method: 'POST', body: { loginId, password } }),
  me: () => http('/api/auth/me'),
  logout: () => http('/api/auth/logout', { method: 'POST' }),
  checkId: loginId => http(`/api/auth/check-id?loginId=${encodeURIComponent(loginId)}`).then(r => (r.data ? r.data.available : r.available)),
  signup: ({ name, loginId, password }) => http('/api/auth/signup', { method: 'POST', body: { name, loginId, password } }).then(r => r.data),
};

/* ---------- 행사 ---------- */
const EventService = {
  myEvents: () => http('/api/admin/events').then(r => r.data),
  detail: eventId => http(`/api/admin/events/${eventId}`),                    // { event, sides }
  create: body => http('/api/admin/events', { method: 'POST', body }),
  saveSettings: (eventId, body) => http(`/api/admin/events/${eventId}/settings`, { method: 'PUT', body }),
  setStatus: (eventId, status) => http(`/api/admin/events/${eventId}/status`, { method: 'PATCH', body: { status } }),
  /** 로그인 없이 보는 공개 정보 (태블릿·하객 화면) */
  publicByCode: code => http(`/api/public/events/${encodeURIComponent(code)}`).then(r => r.data),  // { event, sides, affiliations }
};

/* ---------- 관리자: 하객 ---------- */
const GuestService = {
  list: (eventId, { q, channel } = {}) => {
    const p = new URLSearchParams();
    if (q) p.set('q', q);
    if (channel) p.set('channel', channel);
    return http(`/api/admin/events/${eventId}/guests${p.toString() ? '?' + p : ''}`).then(r => r.data);
  },
  byReceipt: (eventId, no) => http(`/api/admin/events/${eventId}/guests/receipt/${no}`).then(r => r.data),
  stats: eventId => http(`/api/admin/events/${eventId}/stats`).then(r => r.data),
  verify: (eventId, no, verified) => http(`/api/admin/events/${eventId}/guests/receipt/${no}/verify`, { method: 'PATCH', body: { verified } }),
  unverified: eventId => http(`/api/admin/events/${eventId}/guests/unverified`),                   // { data, count }
  add: (eventId, body) => http(`/api/admin/events/${eventId}/guests`, { method: 'POST', body }).then(r => r.data),
  correct: (eventId, no, body) => http(`/api/admin/events/${eventId}/guests/receipt/${no}`, { method: 'PUT', body }),
  remove: (eventId, no, memo) => http(`/api/admin/events/${eventId}/guests/receipt/${no}`, { method: 'DELETE', body: { memo } }),
  issueTicket: (eventId, no) => http(`/api/admin/events/${eventId}/guests/receipt/${no}/ticket`, { method: 'POST' }).then(r => r.data),    // 식권 지급
  cancelTicket: (eventId, no) => http(`/api/admin/events/${eventId}/guests/receipt/${no}/ticket`, { method: 'DELETE' }).then(r => r.data), // 지급 취소
  csvUrl: (eventId, sideId) => `${CONFIG.API_BASE}/api/admin/events/${eventId}/export${sideId ? `?sideId=${sideId}` : ''}`,
};

/* ---------- 관리자 휴대폰: 태블릿 연결 승인 ----------
   (태블릿 화면 자체의 API 는 tablet/js/api.js 에 따로 있어요) */
const ConnectService = {
  /** 태블릿 화면의 4자리 연결 코드를 승인 → 그 태블릿이 이 행사(eventId)에 연결됨 */
  approve: (code, eventId) => http('/api/admin/tablet/approve', { method: 'POST', body: { code, eventId } }).then(r => r.data),
};

/* ---------- 하객 QR 웹 ---------- */
const CheckinService = {
  submit: (checkinCode, body) => http(`/api/checkin/events/${encodeURIComponent(checkinCode)}/guests`, { method: 'POST', body }).then(r => r.data),
  status: viewToken => http(`/api/checkin/receipts/${encodeURIComponent(viewToken)}`).then(r => r.data),
};

/* ---------- 카카오 간편 로그인 (하객 QR 화면) ----------
   login: 카카오 로그인 화면으로 이동 → 끝나면 returnTo 주소로 돌아옴 (?kakao=ok | fail) */
const KakaoService = {
  loginUrl: returnTo => `${CONFIG.API_BASE}/api/auth/kakao/login?returnTo=${encodeURIComponent(returnTo)}`,
  me: () => http('/api/auth/kakao/me').then(r => r.data),                        // { kakaoId, nickname }
  logout: () => http('/api/auth/kakao/logout', { method: 'POST' }).catch(() => {}),
};
