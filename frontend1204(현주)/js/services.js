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
  checkId: loginId => http(`/api/auth/check-id?loginId=${encodeURIComponent(loginId)}`)
  .then(r => Boolean(r && (r.available !== undefined ? r.available : r.data?.available))),  signup: ({ name, loginId, password }) => http('/api/auth/signup', { method: 'POST', body: { name, loginId, password } }).then(r => r.data),
};

/* ---------- 행사 ---------- */
const EventService = {
  myEvents: () => http('/api/admin/events').then(r => r.data),
  detail: eventId => http(`/api/admin/events/${eventId}`),                    // { event, sides }
  create: body => http('/api/admin/events', { method: 'POST', body }),
  saveSettings: (eventId, body) => http(`/api/admin/events/${eventId}/settings`, { method: 'PUT', body }),
  setStatus: (eventId, status) => http(`/api/admin/events/${eventId}/status`, { method: 'PATCH', body: { status } }),
  /** 로그인 없이 보는 공개 정보 (태블릿·하객 화면) */
  publicByCode: code => http(`/api/public/events/${encodeURIComponent(code)}`).then(r => r.data),  // { event, sides }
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
  csvUrl: (eventId, sideId) => `${CONFIG.API_BASE}/api/admin/events/${eventId}/export${sideId ? `?sideId=${sideId}` : ''}`,
};

/* ---------- 태블릿 키오스크 ---------- */
const KioskService = {
  submit: body => http('/api/kiosk/guests', { method: 'POST', body }).then(r => r.data),             // { receiptNo }
  findForHelper: (eventId, no) => http(`/api/kiosk/events/${eventId}/guests/receipt/${no}`).then(r => r.data),
  issueTicket: (eventId, no) => http(`/api/kiosk/events/${eventId}/guests/receipt/${no}/ticket`, { method: 'POST' }).then(r => r.data),

  /** [준비 중] 태블릿 연결 요청 → 4자리 연결 코드
      TODO(백엔드): POST /api/kiosk/connect { checkinCode } → { requestId, code, expiresIn } */
  async requestConnect(checkinCode) {
    return { requestId: 'demo-' + Date.now(), code: String(Math.floor(1000 + Math.random() * 9000)), expiresIn: 180 };
  },
  /** [준비 중] 관리자가 승인했는지 확인
      TODO(백엔드): GET /api/kiosk/connect/{requestId} → { approved: true/false } */
  async connectStatus(requestId) {
    return { approved: false };
  },
  /** [준비 중] 입장 PIN으로 연결
      TODO(백엔드): POST /api/kiosk/enter { checkinCode, accessPin } → 세션 생성 */
  async enterWithPin(checkinCode, pin) {
    if (!/^\d{4,6}$/.test(pin)) throw new ApiError(400, 'PIN은 숫자 4~6자리예요');
    return { ok: true };
  },
};

/* ---------- 관리자 휴대폰: 태블릿 연결 승인 ---------- */
const ConnectService = {
  /** [준비 중] TODO(백엔드): GET /api/admin/connect/{requestId} → { eventTitle, device, requestedAt, code } */
  async request(requestId) {
    return { eventTitle: '김신랑 ♥ 이신부 결혼식', device: '태블릿 · Chrome', requestedAt: '12.12 11:02', code: param('code') || '4821' };
  },
  /** [준비 중] TODO(백엔드): POST /api/admin/connect/{requestId}/approve | /reject */
  async approve(requestId) { return { ok: true }; },
  async reject(requestId) { return { ok: true }; },
};

/* ---------- 하객 QR 웹 ---------- */
const CheckinService = {
  submit: (checkinCode, body) => http(`/api/checkin/events/${encodeURIComponent(checkinCode)}/guests`, { method: 'POST', body }).then(r => r.data),
  status: viewToken => http(`/api/checkin/receipts/${encodeURIComponent(viewToken)}`).then(r => r.data),
};

/* ---------- 카카오 간편로그인 ---------- */
const KakaoService = {
  /** [준비 중] 카카오 로그인 시작 주소
      TODO(백엔드): GET /oauth/kakao/authorize?checkin=...&s=... 로 이동 */
  authorizeUrl: (checkinCode, sortOrder) => `${CONFIG.API_BASE}/oauth/kakao/authorize?checkin=${encodeURIComponent(checkinCode)}&s=${sortOrder}`,
  /** [준비 중] 로그인한 하객 정보
      TODO(백엔드): GET /api/checkin/me → { name, phone, affiliation } */
  async me() {
    return { name: '김민수', nameFromKakao: true, affiliation: '가천대 컴공 24학번', phone: '01000000005' };
  },
};
