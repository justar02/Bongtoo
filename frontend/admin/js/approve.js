/* =========================================================
   관리자 휴대폰: 태블릿 연결 승인 화면
   태블릿 승인 대기 화면의 QR 을 관리자 휴대폰으로 찍으면 열려요.
   주소 예) admin/approve.html?code=4821   (code = 태블릿에 보이는 4자리 연결 코드)
   코드 없이 열면 4자리를 직접 입력할 수 있어요.
   API: POST /api/admin/tablet/approve { code, eventId }
   ========================================================= */

/* ===================== 1. 상태 ===================== */
const store = createStore({
  code: (param('code') || '').replace(/\D/g, '').slice(0, 4),
  events: [],
  eventId: null,
  result: null,           // 'approved' | 'rejected'
  busy: false,
});
const S = () => store.get();

/* ===================== 2. 화면 그리기 ===================== */
function render(s) {
  $('#v-ask').classList.toggle('hidden', !!s.result);
  $('#apBtns').classList.toggle('hidden', !!s.result);
  $('#v-result').classList.toggle('hidden', !s.result);

  const fromQr = /^\d{4}$/.test(param('code') || '');
  $('#aCode').classList.toggle('hidden', !fromQr);
  $('#aCodeInput').classList.toggle('hidden', fromQr);
  if (fromQr) $('#aCode').innerHTML = s.code.split('').map(d => `<span>${d}</span>`).join('');

  if (s.events.length) {
    $('#aEvent').innerHTML = s.events.map(e =>
      `<option value="${e.eventId}" ${String(e.eventId) === String(s.eventId) ? 'selected' : ''}>${esc(e.title)}</option>`).join('');
  }
  if (s.result === 'approved') {
    $('#rTitle').textContent = '연결됐어요';
    $('#rDesc').textContent = '몇 초 안에 태블릿이 접수 화면으로 바뀌어요.';
  }
  if (s.result === 'rejected') {
    $('#rTitle').textContent = '연결하지 않았어요';
    $('#rDesc').textContent = '태블릿에는 승인 대기 화면이 그대로 보여요.';
    $('#v-result .c').style.background = 'var(--gray)';
  }
  $$('#apBtns button').forEach(b => b.disabled = s.busy);
}

/* ===================== 3. 동작 ===================== */
const actions = {
  async init() {
    try {
      const me = await AuthService.me();
      $('#who').textContent = `${me.name || me.loginId} 님`;
    } catch (e) {
      // 로그인 후 이 화면으로 다시 돌아오도록 next 를 붙여서 이동
      toast('관리자 로그인이 필요해요', true);
      const next = 'approve.html' + location.search;
      setTimeout(() => location.href = 'login.html?next=' + encodeURIComponent(next), 1000);
      return;
    }
    try {
      const events = await EventService.myEvents();
      if (!events.length) return toast('먼저 관리자 화면에서 행사를 만들어 주세요', true);
      // 접수 중(OPEN)인 행사를 먼저 고르고, 없으면 첫 번째
      const pick = events.find(e => e.status === 'OPEN') || events[0];
      store.set({ events, eventId: pick.eventId });
    } catch (e) { toast(e.message, true); }
  },
  async approve() {
    const code = S().code;
    if (!/^\d{4}$/.test(code)) return toast('태블릿의 4자리 연결 코드를 입력해 주세요', true);
    if (!S().eventId) return toast('연결할 행사를 골라 주세요', true);
    store.set({ busy: true });
    try {
      await ConnectService.approve(code, Number(S().eventId));
      store.set({ busy: false, result: 'approved' });
    } catch (e) { toast(e.message, true); store.set({ busy: false }); }
  },
  reject() { store.set({ result: 'rejected' }); },   // 코드는 3분 뒤 자동으로 만료돼요
};

/* ===================== 4. 이벤트 연결 ===================== */
on(document.body, 'click', '[data-act]', (e, el) => ({ approve: actions.approve, reject: actions.reject }[el.dataset.act] || (() => {}))());
$('#aEvent').addEventListener('change', e => store.set({ eventId: e.target.value }));
$('#aCodeInput').addEventListener('input', e => { e.target.value = e.target.value.replace(/\D/g, '').slice(0, 4); store.set({ code: e.target.value }); });

store.subscribe(render);
render(S());
actions.init();
