/* =========================================================
   서버 통신 (Spring Boot API) — 화면 코드는 여기 함수만 불러요
   ---------------------------------------------------------
   POST /api/tablet/connect           연결 코드 발급        → { code, expiresIn }
   GET  /api/tablet/connect/status    관리자 승인 확인      → { approved }
   POST /api/tablet/enter             입장 PIN 연결         { checkinCode, pin }
   GET  /api/tablet/event             연결된 행사 정보      → { event, sides, affiliations }
   POST /api/tablet/guests            하객 접수 저장        → { receiptNo }
   GET  /api/tablet/guests/receipt/{no}         도우미: 번호로 확인 → { receiptNo, name, side, entryChannel, mealCount, ticketIssuedAt }
   POST /api/tablet/guests/receipt/{no}/ticket  도우미: 식권 지급
   (응답은 모두 { data: ... } 모양)
   ========================================================= */

class ApiError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

/** fetch 공통 처리: 세션 쿠키 포함, JSON 변환, 에러 메시지 꺼내기 */
async function request(path, { method = 'GET', body } = {}) {
  const opts = { method, credentials: 'include', headers: {} };
  if (body !== undefined) {
    opts.headers['Content-Type'] = 'application/json';
    opts.body = JSON.stringify(body);
  }
  let res;
  try {
    res = await fetch(TABLET_CONFIG.API_BASE + path, opts);
  } catch (e) {
    throw new ApiError(0, '서버에 연결할 수 없어요. 서버가 켜져 있는지 확인해 주세요.');
  }
  const text = await res.text();
  let json = null;
  try { json = text ? JSON.parse(text) : null; } catch (e) { /* JSON 아님 */ }
  if (!res.ok) throw new ApiError(res.status, (json && json.message) || `요청에 실패했어요 (${res.status})`);
  return json && 'data' in json ? json.data : json;
}

const RealApi = {
  requestConnect: () => request('/api/tablet/connect', { method: 'POST' }),
  connectStatus: () => request('/api/tablet/connect/status'),
  enterWithPin: (checkinCode, pin) => request('/api/tablet/enter', { method: 'POST', body: { checkinCode, pin } }),
  loadEvent: () => request('/api/tablet/event'),
  submitGuest: guest => request('/api/tablet/guests', { method: 'POST', body: guest }),
  findReceipt: no => request(`/api/tablet/guests/receipt/${no}`),
  issueTicket: no => request(`/api/tablet/guests/receipt/${no}/ticket`, { method: 'POST' }),
};

/* ---------- 데모 모드 (?mock=1): 서버 없이 화면 흐름만 확인 ---------- */
const MockApi = (() => {
  const wait = ms => new Promise(r => setTimeout(r, ms));
  let connectAt = 0;
  const issued = {};
  return {
    async requestConnect() { await wait(300); connectAt = Date.now(); return { code: String(1000 + Math.floor(Math.random() * 9000)), expiresIn: TABLET_CONFIG.CONNECT_CODE_SEC }; },
    async connectStatus() { await wait(150); return { approved: Date.now() - connectAt > 6000 }; },   // 6초 뒤 자동 승인
    async enterWithPin(code, pin) { await wait(300); if (pin !== '1234') throw new ApiError(401, '입장 PIN이 맞지 않아요.'); return { ok: true }; },
    async loadEvent() {
      await wait(200);
      return {
        event: { eventId: 1, eventType: 'WEDDING', title: '김신랑 ♥ 이신부 결혼식', eventAt: '2026-12-12 12:00', venueName: '테스트웨딩홀 그랜드홀', status: 'OPEN', checkinCode: 'DEMO123456' },
        sides: [{ sideId: 1, label: '신랑측', sortOrder: 1 }, { sideId: 2, label: '신부측', sortOrder: 2 }],
        affiliations: ['가천대 컴공 24학번', '성남 고등학교', '테스트상사 디자인팀', '테스트전자 기획팀', '신랑 친가', '신랑 외가'],
      };
    },
    async submitGuest(g) {
      await wait(400);
      const n = Number(localStorage.getItem('mockReceiptNo') || 97) + 1;
      localStorage.setItem('mockReceiptNo', n);
      console.log('[데모] 서버로 보낼 데이터', g);
      return { receiptNo: n };
    },
    // 데모용 하객: 5001번(식권 2장, 아직 안 받음), 5002번(이미 받음)
    async findReceipt(no) {
      await wait(200);
      const demo = { 5001: { name: '정수진', side: '신랑측', entryChannel: 'QR_WEB', mealCount: 2, ticketIssuedAt: issued[5001] || null },
                     5002: { name: '이영희', side: '신부측', entryChannel: 'QR_WEB', mealCount: 1, ticketIssuedAt: '12:03' } }[no];
      if (!demo) throw new ApiError(404, `${no}번 접수 기록이 없어요`);
      return { receiptNo: Number(no), ...demo };
    },
    async issueTicket(no) {
      const g = await this.findReceipt(no);
      if (g.ticketIssuedAt) throw new ApiError(409, `이미 식권을 받았어요 (${g.ticketIssuedAt})`);
      issued[no] = new Date().toTimeString().slice(0, 5);
      return { ...g, ticketIssuedAt: issued[no] };
    },
  };
})();

const Api = TABLET_CONFIG.MOCK ? MockApi : RealApi;
