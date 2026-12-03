/* =========================================================
   관리자 휴대폰: 태블릿 연결 승인 화면
   태블릿의 [이 태블릿 연결] QR을 관리자 휴대폰으로 찍으면 열려요.
   주소 예) approve.html?code=Wd7kQ2pX9a&req=요청번호
   ※ 승인 API는 아직 없어서 services.js의 ConnectService가 임시 값으로 동작해요.
   ========================================================= */

/* ===================== 1. 상태 ===================== */
const store = createStore({
  requestId: param('req'),
  request: null,          // { eventTitle, device, requestedAt, code }
  result: null,           // 'approved' | 'rejected'
  busy: false,
});
const S = () => store.get();

/* ===================== 2. 화면 그리기 ===================== */
function render(s) {
  $('#v-ask').classList.toggle('hidden', !!s.result);
  $('#apBtns').classList.toggle('hidden', !!s.result);
  $('#v-result').classList.toggle('hidden', !s.result);
  if (s.request) {
    $('#aEvent').textContent = s.request.eventTitle;
    $('#aDevice').textContent = s.request.device;
    $('#aTime').textContent = s.request.requestedAt;
    $('#aCode').innerHTML = String(s.request.code).split('').map(d => `<span>${d}</span>`).join('');
  }
  if (s.result === 'rejected') {
    $('#rTitle').textContent = '연결을 거절했어요';
    $('#rDesc').textContent = '태블릿에는 처음 화면이 그대로 보여요.';
    $('#v-result .c').style.background = 'var(--gray)';
  }
  $$('#apBtns button').forEach(b => b.disabled = s.busy);
}

/* ===================== 3. 동작 ===================== */
const actions = {
  async init() {
    try { const me = await AuthService.me(); $('#who').textContent = `${me.loginId} 님`; }
    catch (e) { toast('관리자 로그인이 필요해요', true); setTimeout(() => location.href = 'login.html', 1200); return; }
    store.set({ request: await ConnectService.request(S().requestId) });
  },
  async approve() {
    store.set({ busy: true });
    try { await ConnectService.approve(S().requestId); store.set({ result: 'approved' }); }
    catch (e) { toast(e.message, true); store.set({ busy: false }); }
  },
  async reject() {
    store.set({ busy: true });
    try { await ConnectService.reject(S().requestId); store.set({ result: 'rejected' }); }
    catch (e) { toast(e.message, true); store.set({ busy: false }); }
  },
};

/* ===================== 4. 이벤트 연결 ===================== */
on(document.body, 'click', '[data-act]', (e, el) => ({ approve: actions.approve, reject: actions.reject }[el.dataset.act] || (() => {}))());

store.subscribe(render);
render(S());
actions.init();
