/* =========================================================
   봉투(BONGTOO) 공통 도구 — HTTP 요청 · 화면 도구 · 상태 저장소
   모든 화면이 이 파일을 먼저 불러와요. (config.js 다음)
   ========================================================= */

/* ---------- HTTP 요청 ---------- */
class ApiError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

/** 서버 호출: 성공하면 JSON, 실패하면 서버가 보낸 message로 ApiError를 던짐 */
async function http(path, { method = 'GET', body } = {}) {
  const opts = { method, credentials: 'include', headers: {} };   // 로그인 세션 쿠키 같이 보냄
  if (body !== undefined) {
    opts.headers['Content-Type'] = 'application/json';
    opts.body = JSON.stringify(body);
  }
  let res;
  try {
    res = await fetch(CONFIG.API_BASE + path, opts);
  } catch (e) {
    throw new ApiError(0, '서버에 연결할 수 없어요. 서버가 켜져 있는지 확인해 주세요.');
  }
  const text = await res.text();
  let json = null;
  try { json = text ? JSON.parse(text) : null; } catch (e) { json = null; }
  if (!res.ok) {
    throw new ApiError(res.status, (json && (json.message || json.error)) || `요청에 실패했어요 (${res.status})`);
  }
  return json;
}

/* ---------- 간단한 상태 저장소 ----------
   const store = createStore({ count: 0 });
   store.subscribe(state => render(state));   // 값이 바뀌면 다시 그리기
   store.set({ count: 1 });                   // 일부만 바꿔도 됨
*/
function createStore(initial) {
  let state = { ...initial };
  const subs = new Set();
  return {
    get: () => state,
    set(patch) {
      state = { ...state, ...(typeof patch === 'function' ? patch(state) : patch) };
      subs.forEach(fn => fn(state));
    },
    subscribe(fn) { subs.add(fn); return () => subs.delete(fn); },
  };
}

/* ---------- 화면 도구 ---------- */
const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
const img = name => `${CONFIG.IMG}${name}.png`;

function esc(v) {
  return String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

/** 이벤트 위임: on(container, 'click', '[data-act]', (e, el) => ...) */
function on(root, type, selector, handler) {
  root.addEventListener(type, e => {
    const el = e.target.closest(selector);
    if (el && root.contains(el)) handler(e, el);
  });
}

const won = n => Number(n || 0).toLocaleString('ko-KR');
/** 접수 번호 표시: QR은 #5001 그대로, 태블릿·관리자는 자릿수 채움 (태블릿 화면 #098 / 관리자 화면 #0097) */
const receiptLabel = (no, width = 3) => '#' + (Number(no) >= 5001 ? String(no) : String(no).padStart(width, '0'));
const CHANNEL = { QR_WEB: 'QR 웹', KIOSK: '태블릿', ADMIN: '관리자' };
const CHANNEL_BADGE = { QR_WEB: 'b-qr', KIOSK: 'b-kiosk', ADMIN: 'b-admin' };
const PAY = { CASH: '현장 봉투', TRANSFER: '계좌이체' };
const isOn = v => v === true || v === 1 || v === '1';
const param = key => new URLSearchParams(location.search).get(key);

/** "2026-12-12 12:00" → "2026.12.12 (토) 12:00" */
function fmtEventAt(v) {
  if (!v) return '';
  const [d, t = ''] = String(v).replace('T', ' ').split(' ');
  const dt = new Date(d + 'T00:00:00');
  const day = isNaN(dt) ? '' : ' (' + '일월화수목금토'[dt.getDay()] + ')';
  return d.replaceAll('-', '.') + day + ' ' + t.slice(0, 5);
}

/** 화면 아래 알림 */
function toast(msg, isErr = false) {
  let el = document.getElementById('toast');
  if (!el) { el = document.createElement('div'); el.id = 'toast'; document.body.appendChild(el); }
  el.textContent = msg;
  el.className = 'show' + (isErr ? ' err' : '');
  clearTimeout(el._t);
  el._t = setTimeout(() => (el.className = ''), 2800);
}

/** QR 이미지(SVG) — js/vendor/qrcode.js 사용 */
function qrSvg(text, size = 160) {
  if (typeof qrcode !== 'function') return '';
  const qr = qrcode(0, 'M');
  qr.addData(text);
  qr.make();
  const n = qr.getModuleCount();
  const cell = size / (n + 4);
  let rects = '';
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++)
    if (qr.isDark(r, c)) rects += `<rect x="${((c + 2) * cell).toFixed(2)}" y="${((r + 2) * cell).toFixed(2)}" width="${(cell + .3).toFixed(2)}" height="${(cell + .3).toFixed(2)}"/>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}"><rect width="100%" height="100%" fill="#fff"/><g fill="#1F2440">${rects}</g></svg>`;
}

/** 화면 주소 만들기 (frontend 폴더 안의 다른 파일) */
function pageUrl(file, params = {}) {
  const u = new URL(file, location.href);
  Object.entries(params).forEach(([k, v]) => v != null && u.searchParams.set(k, v));
  return u.toString();
}
