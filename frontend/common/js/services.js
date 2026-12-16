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

/* ---------- 관리자: 알림 (상단 종) ---------- */
const NoticeApi = {
  /** 최근 30건 { data:[{id, kind, message, actorName, actorRole, mine, createdAt}], ready } */
  list: eventId => http(`/api/admin/events/${eventId}/notices`),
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
  changeMeal: (eventId, no, mealCount, reason) => http(`/api/admin/events/${eventId}/guests/receipt/${no}/meal`, { method: 'PATCH', body: { mealCount, reason } }).then(r => r.data), // 식권 수량 변경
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

/* 구글 간편 로그인: 내 PC(localhost)에서만 켜져요 (EC2 는 IP·http 라서 구글이 허용하지 않음) */
const GoogleService = {
  status: () => http('/api/auth/google/status').then(r => !!r.data.enabled).catch(() => false),   // 켜져 있는지
  loginUrl: returnTo => `${CONFIG.API_BASE}/api/auth/google/login?returnTo=${encodeURIComponent(returnTo)}`,
  me: () => http('/api/auth/google/me').then(r => r.data),                       // { name }
  logout: () => http('/api/auth/google/logout', { method: 'POST' }).catch(() => {}),
};

const NaverService = {
  loginUrl: returnTo => `${CONFIG.API_BASE}/api/auth/naver/login?returnTo=${encodeURIComponent(returnTo)}`,
  me: () => http('/api/auth/naver/me').then(r => r.data),                        // { name }
  logout: () => http('/api/auth/naver/logout', { method: 'POST' }).catch(() => {}),
};

/* ---------- 결혼식 사진 · 봉봇 (/api/pic) ---------- */
const PhotoApi = {
  /** 하객: 사진 한 장 올리기 (휴대폰에서 2560px JPEG 로 줄인 뒤 보냄) */
  async upload(checkinCode, blob, uploader) {
    const fd = new FormData();
    fd.append('file', blob, 'photo.jpg');
    if (uploader) fd.append('uploader', uploader);
    let res;
    try {
      res = await fetch(`${CONFIG.API_BASE}/api/pic/upload/${encodeURIComponent(checkinCode)}`, { method: 'POST', body: fd, credentials: 'include' });
    } catch (e) {
      throw new ApiError(0, '서버에 연결할 수 없어요. 인터넷 연결을 확인해 주세요.');
    }
    const json = await res.json().catch(() => null);
    if (!res.ok) throw new ApiError(res.status, (json && json.message) || `올리지 못했어요 (${res.status})`);
    return json.data;
  },
  publicCount: checkinCode => http(`/api/pic/public/${encodeURIComponent(checkinCode)}`).then(r => r.data),

  /** 신랑·신부 / 운영자 */
  list: eventId => http(`/api/pic/events/${eventId}/photos`).then(r => r.data),
  remove: (eventId, photoId) => http(`/api/pic/events/${eventId}/photos/${photoId}`, { method: 'DELETE' }),
  removeMany: (eventId, photoIds) => http(`/api/pic/events/${eventId}/photos/delete`, { method: 'POST', body: { photoIds } }).then(r => r.data),
  imageUrl: (eventId, photoId, thumb) => `${CONFIG.API_BASE}/api/pic/events/${eventId}/photos/${photoId}${thumb ? '?thumb=1' : ''}`,
  /** ids 를 주면 고른 사진만 ZIP */
  zipUrl: (eventId, ids) => `${CONFIG.API_BASE}/api/pic/events/${eventId}/zip${ids && ids.length ? '?ids=' + ids.join(',') : ''}`,
  chat: (eventId, message) => http(`/api/pic/events/${eventId}/chat`, { method: 'POST', body: { message } }).then(r => r.data),
};

/** 휴대폰 사진 → 긴 변 maxSide 의 JPEG Blob (아이폰 HEIC 도 브라우저가 읽어서 JPEG 로 바꿔 줌, 위치 정보는 빠짐) */
async function shrinkImage(file, maxSide = 2560, quality = 0.85) {
  let src;
  try {
    src = await createImageBitmap(file, { imageOrientation: 'from-image' });
  } catch (e) {
    src = await new Promise((ok, fail) => {          // 오래된 브라우저
      const im = new Image();
      im.onload = () => ok(im);
      im.onerror = () => fail(new Error('사진을 읽을 수 없어요'));
      im.src = URL.createObjectURL(file);
    });
  }
  const w = src.width, h = src.height;
  const k = Math.min(1, maxSide / Math.max(w, h));
  const c = document.createElement('canvas');
  c.width = Math.round(w * k); c.height = Math.round(h * k);
  const g = c.getContext('2d');
  g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
  g.drawImage(src, 0, 0, c.width, c.height);
  if (src.close) src.close();
  return new Promise((ok, fail) => c.toBlob(b => (b ? ok(b) : fail(new Error('사진을 바꾸지 못했어요'))), 'image/jpeg', quality));
}

/* ---------- 하객 이름 검사 (1단계 규칙 → 애매하면 2단계 AI) ---------- */
const NameCheckApi = {
  /** → { verdict: 'OK'|'BLOCK'|'CHECK', stage: 'RULE'|'AI'|'LIMIT', message, suggestion } */
  check: name => http('/api/public/name-check', { method: 'POST', body: { name } }).then(r => r.data),
};

/* ---------- 감사 문자 (관리자) ----------
   보낼 수 있는 하객 = 카카오·네이버 간편 로그인으로 QR 접수 + 감사 문자 동의 + 연락처 */
const ThanksApi = {
  overview: eventId => http(`/api/admin/events/${eventId}/thanks`).then(r => r.data),
  /** body: { guestIds, text, scheduledAt('2026-12-13T10:00' 또는 null) } */
  send: (eventId, body) => http(`/api/admin/events/${eventId}/thanks/send`, { method: 'POST', body }).then(r => r.data),
  history: eventId => http(`/api/admin/events/${eventId}/thanks/history`).then(r => r.data),
  cancel: (eventId, msgIds) => http(`/api/admin/events/${eventId}/thanks/cancel`, { method: 'POST', body: { msgIds } }).then(r => r.data),
  polish: (eventId, text, tone) => http(`/api/admin/events/${eventId}/thanks/polish`, { method: 'POST', body: { text, tone } }).then(r => r.data),
  setPhotoPublic: (eventId, enabled) => http(`/api/admin/events/${eventId}/thanks/photo-public`, { method: 'POST', body: { enabled } }).then(r => r.data),
};

/* ---------- 감사 카드 (하객 · 로그인 없음) ---------- */
const ThanksCardApi = {
  get: token => http(`/api/public/thanks/${encodeURIComponent(token)}`).then(r => r.data),
  photos: token => http(`/api/public/thanks/${encodeURIComponent(token)}/photos`).then(r => r.data),
  imageUrl: (token, photoId, thumb) => `${CONFIG.API_BASE}/api/public/thanks/${encodeURIComponent(token)}/photos/${photoId}${thumb ? '?thumb=1' : ''}`,
  /** ids 를 주면 고른 사진만 ZIP */
  zipUrl: (token, ids) => `${CONFIG.API_BASE}/api/public/thanks/${encodeURIComponent(token)}/zip${ids && ids.length ? '?ids=' + ids.join(',') : ''}`,
};
