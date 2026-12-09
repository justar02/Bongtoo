/* =========================================================
   하객 QR 웹 (휴대폰) 화면
   흐름: 시작(카카오·네이버·Google / 바로 입력) → 입력 → 완료(#5001~, 식권 상태 자동 갱신)
   주소 예) qr/index.html?code=Wd7kQ2pX9a&s=1   (s = 측 순서: 1 신랑측, 2 신부측)
   완료 후 주소에 &r=viewToken 이 붙어서 새로고침해도 완료 화면이 다시 열려요.

   파일 구성: 1. 상태 → 2. 화면 그리기 → 3. 동작(서버 호출) → 4. 이벤트 연결
   ========================================================= */

/* ===================== 1. 상태 ===================== */
const store = createStore({
  code: param('code'),
  event: null,
  sides: [],
  affiliations: [],        // 자주 쓰는 소속 (서버: 이 행사에서 2명 이상 쓴 소속)
  view: 'v-start',        // v-start | v-form | v-done
  loadError: null,         // { title, message }
  form: { sideId: null, name: '', relation: '', etc: '', affiliation: '', phone: '', amount: 0, payMethod: 'CASH', mealCount: 1, agree: false },
  formError: '',
  submitting: false,
  receipt: null,           // 완료 화면 데이터 (서버 status 응답)
});
const S = () => store.get();
const setForm = patch => store.set(s => ({ form: { ...s.form, ...patch }, formError: '' }));
const isWedding = () => S().event?.eventType === 'WEDDING';
const mealOn = () => isOn(S().event?.mealTicketEnabled);
const canCheckin = () => S().event && S().event.status === 'OPEN' && isOn(S().event.qrCheckinEnabled);
let pollTimer = null;

/* ===================== 2. 화면 그리기 ===================== */
function render(s) {
  ['v-start', 'v-form', 'v-done'].forEach(v => $('#' + v).classList.toggle('hidden', v !== s.view || !!s.loadError));
  $('#bottom').classList.toggle('hidden', s.view !== 'v-form' || !!s.loadError);
  renderEventCard(s);
  if (s.loadError) return;
  if (s.view === 'v-start') renderStart(s);
  if (s.view === 'v-form') renderForm(s);
  if (s.view === 'v-done') renderDone(s);
}

function renderEventCard(s) {
  if (s.loadError) {
    $('#sideTag').textContent = '확인 필요';
    $('#evTitle').textContent = s.loadError.title;
    $('#evAt span').textContent = s.loadError.message;
    $('#evPlace').classList.add('hidden');
    return;
  }
  if (!s.event) return;
  const idx = s.sides.findIndex(x => x.sideId === s.form.sideId);
  const side = s.sides[idx];
  $('#sideTag').textContent = side ? `${side.label} QR` : 'QR';
  $('#evCard').classList.toggle('bride', idx % 2 === 1);
  $('#evTitle').textContent = s.event.title;
  $('#evAt span').textContent = fmtEventAt(s.event.eventAt);
  $('#evPlace span').textContent = s.event.venueName;
}

function renderStart(s) {
  const ok = canCheckin();
  $$('.start-btns button').forEach(b => b.disabled = !ok);
  $('#startDesc').innerHTML = ok
    ? '로그인하면 이름·연락처가 자동으로 채워져요'
    : '<b style="color:var(--red)">지금은 QR 접수 기간이 아니에요.</b> 접수대에서 도움을 받아 주세요.';
}

function renderForm(s) {
  const f = s.form;
  $('#sideSeg').innerHTML = s.sides.map(sd => `<button data-act="side" data-value="${sd.sideId}" class="${sd.sideId === f.sideId ? 'on' : ''}">${esc(sd.label)}</button>`).join('');
  sync('#fName', f.name); sync('#fEtc', f.etc); sync('#fAffil', f.affiliation); sync('#fPhone', f.phone);
  $$('#fRel .chip').forEach(b => b.classList.toggle('on', b.dataset.value === f.relation));
  $('#fEtc').classList.toggle('hidden', f.relation !== '기타');

  const who = (s.sides.find(x => x.sideId === f.sideId) || { label: '' }).label.replace(/측$/, '');
  // 서버에서 받은 소속이 있으면 그걸 먼저, 모자라면 기본 예시로 채워서 최대 6개
  const base = isWedding() ? ['대학교 동기', '고등학교 동창', '회사 동료', `${who} 친가`, `${who} 외가`] : ['회사 동료', '동창', '친가', '외가'];
  const presets = [...new Set([...s.affiliations, ...base])].slice(0, 6);
  $('#fAffilChips').innerHTML = presets.map(v => `<button class="chip" data-act="affil" data-value="${esc(v)}">${esc(v)}</button>`).join('');

  $('#fAmt').innerHTML = CONFIG.AMOUNTS.map(a => `<button class="chip ${f.amount === a ? 'on' : ''}" data-act="amount" data-value="${a}">${a / 10000}만</button>`).join('');
  $('#fAmtShow').textContent = won(f.amount);
  $$('#fPay button').forEach(b => {
    const on = b.dataset.value === f.payMethod;
    b.classList.toggle('on', on);
    b.querySelector('img').src = img(b.dataset.value === 'CASH' ? (on ? 'mail-blue' : 'mail-gray') : (on ? 'wallet-blue' : 'wallet-gray'));
  });
  $('#mealSec').classList.toggle('hidden', !mealOn());
  $('#fMeal').innerHTML = [0, 1, 2, 3, 4].map(n => `<button class="chip ${f.mealCount === n ? 'on' : ''}" data-act="meal" data-value="${n}">${n}</button>`).join('');
  $('#fAgree').checked = f.agree;
  $('#formErr').textContent = s.formError;
  $('#formErr').classList.toggle('hidden', !s.formError);
  $('#submitBtn').disabled = s.submitting;
  $('#submitBtn').textContent = s.submitting ? '접수 중…' : '접수하기';
}

function renderDone(s) {
  const d = s.receipt;
  if (!d) return;
  $('#dThanks').textContent = `${d.name} 님, ${isWedding() ? '와 주셔서 감사합니다' : '조문해 주셔서 감사합니다'}`;
  $('#dNo').textContent = receiptLabel(d.receiptNo);
  $('#dSide').textContent = d.side;
  $('#dPay').textContent = PAY[d.payMethod];
  $('#dAmt').textContent = `${won(d.amount)}원`;
  $('#dMeal').textContent = d.mealCount ? `${d.mealCount}명 · 식권 ${d.mealCount}장` : '없음';
  const st = $('#dStatus');
  st.className = 'status ' + (d.mealCount === 0 ? 'plain' : d.ticketIssuedAt ? 'ok' : 'wait');
  st.innerHTML = d.ticketIssuedAt ? `<img class="ic" src="${img('check-green')}" alt="">식권 수령 완료 (${d.ticketIssuedAt})` : esc(d.message);
  $('#dNote').innerHTML = (d.payMethod === 'CASH' ? '도우미가 봉투에 이 번호를 적어 드려요.' : '계좌이체로 접수되어 봉투 없이 진행돼요.')
    + '<br>이 화면 주소를 저장해 두면 언제든 다시 볼 수 있어요.';
}

function sync(sel, v) { const el = $(sel); if (document.activeElement !== el && el.value !== v) el.value = v; }

function validateForm(f) {
  if (!f.name.trim()) return '성함을 입력해 주세요';
  if (!f.relation) return '관계를 골라 주세요';
  if (f.relation === '기타' && !f.etc.trim()) return '어떤 관계인지 짧게 적어 주세요';
  if (!f.affiliation.trim()) return '소속을 입력해 주세요';
  if (f.phone && !/^\d{10,11}$/.test(f.phone)) return '연락처는 숫자 10~11자리로 입력해 주세요';
  if (!(f.amount > 0)) return '금액을 골라 주세요';
  if (!f.agree) return '개인정보 수집·이용에 동의해 주세요';
  return '';
}

/* ===================== 3. 동작 ===================== */
const actions = {
  async init() {
    const s = S();
    if (!s.code) return store.set({ loadError: { title: 'QR 주소가 올바르지 않아요', message: '접수대 배너의 QR을 다시 찍어 주세요.' } });
    try {
      const { event, sides, affiliations = [] } = await EventService.publicByCode(s.code);
      const side = sides.find(x => String(x.sortOrder) === param('s')) || sides[0];
      store.set({ event, sides, affiliations, form: { ...s.form, sideId: side?.sideId } });
    } catch (e) {
      return store.set({ loadError: { title: '행사를 찾을 수 없어요', message: e.message } });
    }
    if (param('r')) return actions.openDone(param('r'));
    if (param('kakao')) actions.afterKakao(param('kakao'));
  },

  startGuest() { store.set({ view: 'v-form' }); scrollTo(0, 0); setTimeout(() => $('#fName').focus(), 100); },

  startSocial(provider) {
    // 카카오: 서버(/api/auth/kakao/login)로 이동 → 카카오 로그인·동의 → 이 화면으로 돌아옴(?kakao=ok)
    if (provider === 'KAKAO') {
      const back = new URL(location.href);
      back.searchParams.delete('kakao');
      location.href = KakaoService.loginUrl(back.toString());
      return;
    }
    // TODO: 네이버·구글도 같은 방식으로 서버 API 가 생기면 연결
    const label = { NAVER: '네이버', GOOGLE: 'Google' }[provider];
    toast(`${label} 간편 로그인은 준비 중이에요. 바로 입력으로 진행할게요.`);
    actions.startGuest();
  },

  /** 카카오 로그인에서 돌아왔을 때: 닉네임으로 이름 칸 채우고 입력 화면으로 */
  async afterKakao(result) {
    const u = new URL(location.href); u.searchParams.delete('kakao');
    history.replaceState(null, '', u);                         // 새로고침해도 다시 처리하지 않게
    if (result !== 'ok') { toast('카카오 로그인을 하지 못했어요. 직접 입력해 주세요.', true); return actions.startGuest(); }
    try {
      const me = await KakaoService.me();
      if (me.nickname) setForm({ name: me.nickname });
      toast(me.nickname ? `카카오 로그인 완료 · ${me.nickname} 님 이름을 채웠어요` : '카카오 로그인 완료');
    } catch (e) { toast('카카오 정보를 불러오지 못했어요. 직접 입력해 주세요.', true); }
    actions.startGuest();
  },

  async submit() {
    const s = S(), f = s.form;
    const err = validateForm(f);
    if (err) { store.set({ formError: err }); return toast(err, true); }
    store.set({ submitting: true });
    try {
      const { viewToken } = await CheckinService.submit(s.code, {
        sideId: f.sideId, name: f.name.trim(), relation: f.relation,
        relationDetail: f.relation === '기타' ? f.etc.trim() : null,     // 서버에서 memo 에 "관계: …" 로 저장
        affiliation: f.affiliation.trim(),
        phone: f.phone || null, amount: f.amount, payMethod: f.payMethod, mealCount: mealOn() ? f.mealCount : 0,
      });
      const u = new URL(location.href); u.searchParams.set('r', viewToken);
      history.replaceState(null, '', u);                       // 새로고침해도 완료 화면 유지
      KakaoService.logout();                                   // 접수가 끝나면 카카오 정보는 지움
      store.set({ submitting: false });
      actions.openDone(viewToken);
    } catch (e) {
      store.set({ submitting: false, formError: e.message });
      toast(e.message, true);
    }
  },

  async openDone(token) {
    store.set({ view: 'v-done' });
    scrollTo(0, 0);
    await actions.refreshDone(token);
    clearInterval(pollTimer);
    pollTimer = setInterval(() => actions.refreshDone(token), CONFIG.CHECKIN_POLL_MS);
  },

  /** 5초마다 식권 지급 여부 확인 → 지급되면 "식권 수령 완료"로 바뀜 */
  async refreshDone(token) {
    try {
      const d = await CheckinService.status(token);
      store.set({ receipt: d });
      if (d.ticketIssuedAt || d.mealCount === 0) clearInterval(pollTimer);
    } catch (e) {
      clearInterval(pollTimer);
      store.set({ receipt: { name: '-', receiptNo: 0, side: '-', payMethod: 'CASH', amount: 0, mealCount: 0, message: e.message } });
    }
  },
};

/* ===================== 4. 이벤트 연결 ===================== */
const root = document.body;
on(root, 'click', '[data-act]', (e, el) => {
  const v = el.dataset.value;
  ({
    'social': () => actions.startSocial(v),
    'guest': () => actions.startGuest(),
    'side': () => setForm({ sideId: Number(v) }),
    'relation': () => { setForm({ relation: v }); if (v === '기타') setTimeout(() => $('#fEtc').focus(), 50); },
    'affil': () => setForm({ affiliation: v }),
    'amount': () => { setForm({ amount: Number(v) }); $('#fAmtCustom').value = ''; },
    'pay': () => setForm({ payMethod: v }),
    'meal': () => setForm({ mealCount: Number(v) }),
    'submit': () => actions.submit(),
  }[el.dataset.act] || (() => {}))();
});
on(root, 'input', '[data-field]', (e, el) => {
  let v = el.value;
  if (el.dataset.field === 'phone') { v = v.replace(/[^\d]/g, '').slice(0, 11); el.value = v; }
  setForm({ [el.dataset.field]: v });
});
$('#fAmtCustom').addEventListener('input', e => {
  const n = Number(e.target.value.replace(/[^\d]/g, ''));
  e.target.value = n ? won(n) : '';
  setForm({ amount: n });
});
$('#fAgree').addEventListener('change', e => setForm({ agree: e.target.checked }));

/* ===================== 시작 ===================== */
store.subscribe(render);
render(S());
actions.init();
