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
  view: 'v-start',        // v-start | v-form | v-done | v-photo
  photo: { items: [], uploading: false, uploader: '', total: null, back: 'v-start' },   // 결혼식 사진 올리기
  loadError: null,         // { title, message }
  form: { sideId: null, name: '', relation: '', etc: '', affiliation: '', phone: '', amount: 0, payMethod: 'CASH', mealCount: 1, agree: false, thanks: false },
  social: null,            // 간편 로그인으로 들어왔으면 'KAKAO' | 'NAVER' → 감사 문자 받기 칸이 보여요
  formError: '',
  nameCheck: null,         // 이름 검사 결과 { name, verdict, stage, message, suggestion, confirmed, loading }
  submitting: false,
  receipt: null,           // 완료 화면 데이터 (서버 status 응답)
});
const S = () => store.get();
const setForm = patch => store.set(s => ({ form: { ...s.form, ...patch }, formError: '' }));
const setPhoto = patch => store.set(s => ({ photo: { ...s.photo, ...patch } }));
const isWedding = () => S().event?.eventType === 'WEDDING';
const mealOn = () => isOn(S().event?.mealTicketEnabled);
const canCheckin = () => S().event && S().event.status === 'OPEN' && isOn(S().event.qrCheckinEnabled);
let pollTimer = null;

/* ===================== 2. 화면 그리기 ===================== */
function render(s) {
  ['v-start', 'v-form', 'v-done', 'v-photo'].forEach(v => $('#' + v).classList.toggle('hidden', v !== s.view || !!s.loadError));
  $('#bottom').classList.toggle('hidden', s.view !== 'v-form' || !!s.loadError);
  $('#photoBottom').classList.toggle('hidden', s.view !== 'v-photo' || !!s.loadError);
  renderEventCard(s);
  if (s.loadError) return;
  if (s.view === 'v-start') renderStart(s);
  if (s.view === 'v-form') renderForm(s);
  if (s.view === 'v-done') renderDone(s);
  if (s.view === 'v-photo') renderPhoto(s);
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
  sync('#fName', f.name); renderNameHint(s); sync('#fEtc', f.etc); sync('#fAffil', f.affiliation); sync('#fPhone', f.phone);
  $('#thanksBox').classList.toggle('hidden', !s.social);
  $('#fThanks').checked = !!f.thanks;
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

/** 결혼식 사진 올리기 화면 */
function renderPhoto(s) {
  const p = s.photo;
  if (p.total != null) { $('#phCount').textContent = `지금까지 사진 ${p.total.toLocaleString()}장이 모였어요`; $('#phCount').classList.remove('hidden'); }
  sync('#phName', p.uploader);
  const label = { wait: '', busy: '…', done: '✓', fail: '!' };
  $('#phGrid').innerHTML = p.items.map((it, i) => `
    <div class="it ${it.status}">
      <img src="${it.url}" alt="">
      ${it.status === 'wait' && !p.uploading ? `<button class="x" data-act="photo-remove" data-value="${i}" aria-label="빼기">×</button>` : ''}
      ${label[it.status] ? `<span class="st">${label[it.status]}</span>` : ''}
    </div>`).join('');
  const done = p.items.filter(x => x.status === 'done').length;
  const fail = p.items.filter(x => x.status === 'fail').length;
  const wait = p.items.filter(x => x.status === 'wait').length;
  $('#phBar').classList.toggle('hidden', !p.uploading && done + fail === 0);
  $('#phBar i').style.width = p.items.length ? `${Math.round((done + fail) / p.items.length * 100)}%` : '0';
  $('#phMsg').innerHTML = p.uploading ? `사진을 올리는 중이에요 · ${done + fail} / ${p.items.length}`
    : done && !wait ? `<b style="color:var(--green)">사진 ${done}장을 신랑·신부에게 보냈어요. 감사합니다!</b>${fail ? `<br><span style="color:var(--red)">${fail}장은 올리지 못했어요. ${esc(p.lastError || '')}</span>` : ''}`
    : fail && !wait ? `<span style="color:var(--red)">${esc(p.lastError || '올리지 못했어요')}</span>` : '';
  $('#phPick').classList.toggle('hidden', p.uploading);
  const btn = $('#phUploadBtn');
  btn.disabled = p.uploading || wait === 0;
  btn.textContent = p.uploading ? '올리는 중…' : wait ? `사진 ${wait}장 올리기` : (done ? '사진 더 고르기' : '사진을 골라 주세요');
  btn.dataset.act = !p.uploading && !wait && done ? 'photo-pick' : 'photo-upload';
  if (!p.uploading && !wait && done) btn.disabled = false;
}

function sync(sel, v) { const el = $(sel); if (document.activeElement !== el && el.value !== v) el.value = v; }

/** 이름 칸 아래 안내: 차단(빨강) · 확인 필요(노랑) · 확인됨(초록) */
function renderNameHint(s) {
  const c = s.nameCheck, box = $('#fNameHint'), input = $('#fName');
  const cur = s.form.name.trim();
  const show = c && c.name === cur && cur;
  input.classList.toggle('bad', !!(show && c.verdict === 'BLOCK'));
  input.classList.toggle('warn', !!(show && c.verdict === 'CHECK' && !c.confirmed));
  if (!show) { box.className = 'name-hint hidden'; box.innerHTML = ''; return; }
  const by = c.stage === 'AI' ? '<small>AI가 이름을 확인했어요</small>' : '';
  if (c.loading) {
    box.className = 'name-hint loading';
    box.innerHTML = '<span class="ic" style="background:var(--primary)">…</span><div>이름을 확인하는 중이에요</div>';
  } else if (c.verdict === 'BLOCK') {
    box.className = 'name-hint block';
    box.innerHTML = `<span class="ic">!</span><div>${esc(c.message)}${by}</div>`;
  } else if (c.verdict === 'CHECK' && !c.confirmed) {
    box.className = 'name-hint check';
    box.innerHTML = `<span class="ic">?</span><div>${esc(c.message)}${by}
      <div class="btns">${c.suggestion ? `<button class="main" data-act="name-use" data-value="${esc(c.suggestion)}">'${esc(c.suggestion)}'(으)로 바꾸기</button>` : ''}
      <button data-act="name-confirm">입력한 이름이 맞아요</button></div></div>`;
  } else {
    box.className = 'name-hint ok';
    box.innerHTML = '<span class="ic">✓</span><div>이름을 확인했어요</div>';
  }
}

function validateForm(f) {
  if (!f.name.trim()) return '성함을 입력해 주세요';
  if (!f.relation) return '관계를 골라 주세요';
  if (f.relation === '기타' && !f.etc.trim()) return '어떤 관계인지 짧게 적어 주세요';
  if (!f.affiliation.trim()) return '소속을 입력해 주세요';
  if (f.phone && !/^\d{10,11}$/.test(f.phone)) return '연락처는 숫자 10~11자리로 입력해 주세요';
  if (S().social && f.thanks && !f.phone) return '감사 문자를 받으려면 연락처를 입력해 주세요';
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
    if (param('naver')) actions.afterNaver(param('naver'));
    if (param('google')) actions.afterGoogle(param('google'));
  },

  startGuest() { store.set({ view: 'v-form' }); scrollTo(0, 0); setTimeout(() => $('#fName').focus(), 100); },

  async startSocial(provider) {
    // 카카오·네이버·구글: 서버(/api/auth/…/login)로 이동 → 로그인·동의 → 이 화면으로 돌아옴(?kakao=ok 등)
    const service = { KAKAO: KakaoService, NAVER: NaverService, GOOGLE: GoogleService }[provider];
    if (!service) return actions.startGuest();
    // 구글은 내 PC(localhost)에서 설정을 켰을 때만 동작 · EC2(IP·http)에서는 꺼져 있어서 안내 후 바로 입력
    if (provider === 'GOOGLE' && !(await GoogleService.status())) {
      toast('Google 간편 로그인은 준비 중이에요. 바로 입력으로 진행할게요.');
      return actions.startGuest();
    }
    const back = new URL(location.href);
    ['kakao', 'naver', 'google'].forEach(k => back.searchParams.delete(k));
    location.href = service.loginUrl(back.toString());
  },

  /** 카카오 로그인에서 돌아왔을 때: 닉네임으로 이름 칸 채우고 입력 화면으로 */
  async afterKakao(result) {
    const u = new URL(location.href); u.searchParams.delete('kakao');
    history.replaceState(null, '', u);                         // 새로고침해도 다시 처리하지 않게
    if (result !== 'ok') { toast('카카오 로그인을 하지 못했어요. 직접 입력해 주세요.', true); return actions.startGuest(); }
    try {
      const me = await KakaoService.me();
      store.set({ social: 'KAKAO' });
      if (me.nickname) setForm({ name: me.nickname });
      toast(me.nickname ? `카카오 로그인 완료 · ${me.nickname} 님 이름을 채웠어요` : '카카오 로그인 완료');
      if (me.nickname) setTimeout(() => actions.checkName(), 300);       // 카카오 별명이면 바로 안내
    } catch (e) { toast('카카오 정보를 불러오지 못했어요. 직접 입력해 주세요.', true); }
    actions.startGuest();
  },

  /** 네이버 로그인에서 돌아왔을 때: 계정 이름으로 이름 칸 채우고 입력 화면으로 */
  afterNaver(result) { return actions.afterSocial('naver', '네이버', NaverService, result); },
  afterGoogle(result) { return actions.afterSocial('google', '구글', GoogleService, result); },
  async afterSocial(key, label, service, result) {
    const u = new URL(location.href); u.searchParams.delete(key);
    history.replaceState(null, '', u);                         // 새로고침해도 다시 처리하지 않게
    if (result !== 'ok') { toast(`${label} 로그인을 하지 못했어요. 직접 입력해 주세요.`, true); return actions.startGuest(); }
    try {
      const me = await service.me();
      // 감사 문자는 카카오·네이버 하객만 (구글은 이름 채우기만)
      store.set({ social: key === 'google' ? null : key.toUpperCase() });
      if (me.name) setForm({ name: me.name });
      toast(me.name ? `${label} 로그인 완료 · ${me.name} 님 이름을 채웠어요` : `${label} 로그인 완료`);
      if (me.name) setTimeout(() => actions.checkName(), 300);           // 이름이 이상하면 바로 안내
    } catch (e) { toast(`${label} 정보를 불러오지 못했어요. 직접 입력해 주세요.`, true); }
    actions.startGuest();
  },

  /** 이름 검사: 1단계 규칙 → 애매하면 2단계 AI (서버) */
  async checkName() {
    const name = S().form.name.trim();
    if (!name) { store.set({ nameCheck: null }); return null; }
    const prev = S().nameCheck;
    if (prev && prev.name === name && !prev.loading) return prev;         // 같은 이름은 다시 묻지 않음
    store.set({ nameCheck: { name, loading: true } });
    let res;
    try {
      res = { name, ...(await NameCheckApi.check(name)) };
    } catch (e) {
      res = { name, verdict: 'CHECK', stage: 'LIMIT', message: '실명이 맞는지 한 번 더 확인해 주세요' };   // 검사 서버 오류여도 접수는 가능
    }
    if (S().form.name.trim() === name) store.set({ nameCheck: res });     // 그사이 이름을 고쳤으면 버림
    return res;
  },
  useSuggestedName(v) { setForm({ name: v }); actions.checkName(); },
  confirmName() { const c = S().nameCheck; if (c) store.set({ nameCheck: { ...c, confirmed: true } }); },

  async submit() {
    const s = S(), f = s.form;
    const err = validateForm(f);
    if (err) { store.set({ formError: err }); return toast(err, true); }
    // 이름 검사: 차단이면 못 넘어가고, 확인 필요면 "맞아요"를 눌러야 넘어감
    const nc = await actions.checkName();
    if (nc && nc.verdict === 'BLOCK') {
      store.set({ formError: nc.message }); $('#fName').scrollIntoView({ block: 'center', behavior: 'smooth' });
      return toast(nc.message, true);
    }
    if (nc && nc.verdict === 'CHECK' && !S().nameCheck?.confirmed) {
      const msg = '성함을 한 번 확인해 주세요';
      store.set({ formError: msg }); $('#fName').scrollIntoView({ block: 'center', behavior: 'smooth' });
      return toast(msg, true);
    }
    store.set({ submitting: true });
    try {
      const { viewToken } = await CheckinService.submit(s.code, {
        sideId: f.sideId, name: f.name.trim(), relation: f.relation,
        relationDetail: f.relation === '기타' ? f.etc.trim() : null,     // 서버에서 memo 에 "관계: …" 로 저장
        affiliation: f.affiliation.trim(),
        phone: f.phone || null, amount: f.amount, payMethod: f.payMethod, mealCount: mealOn() ? f.mealCount : 0,
        thanksAgree: !!(s.social && f.thanks && f.phone),             // 간편 로그인 하객만 (서버도 다시 확인)
      });
      const u = new URL(location.href); u.searchParams.set('r', viewToken);
      history.replaceState(null, '', u);                       // 새로고침해도 완료 화면 유지
      KakaoService.logout();                                   // 접수가 끝나면 카카오·네이버 정보는 지움
      NaverService.logout();
      GoogleService.logout();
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

  // ---------- 결혼식 사진 ----------
  async openPhoto() {
    const s = S();
    store.set({ view: 'v-photo', photo: { ...s.photo, back: s.view === 'v-photo' ? s.photo.back : s.view,
      uploader: s.photo.uploader || s.receipt?.name || s.form.name || '' } });
    scrollTo(0, 0);
    try { const { count } = await PhotoApi.publicCount(s.code); setPhoto({ total: count }); } catch (e) { /* 개수는 못 불러와도 됨 */ }
  },
  photoBack() { store.set({ view: S().photo.back || 'v-start' }); scrollTo(0, 0); },

  addPhotos(files) {
    const p = S().photo;
    const room = 30 - p.items.filter(x => x.status !== 'done').length;
    const list = [...files].filter(f => f.type.startsWith('image/') || /\.(heic|heif|jpe?g|png|webp)$/i.test(f.name));
    if (list.length > room) toast(`한 번에 30장까지 올릴 수 있어요. 앞의 ${Math.max(0, room)}장만 담았어요.`, true);
    const add = list.slice(0, Math.max(0, room)).map(file => ({ file, url: URL.createObjectURL(file), status: 'wait' }));
    setPhoto({ items: [...p.items.filter(x => x.status !== 'done'), ...add], lastError: '' });
  },
  removePhoto(i) {
    const items = [...S().photo.items];
    const [it] = items.splice(i, 1);
    if (it) URL.revokeObjectURL(it.url);
    setPhoto({ items });
  },

  /** 두 장씩 동시에: 휴대폰에서 줄이기 → 서버로 보내기 */
  async uploadPhotos() {
    const s = S();
    if (s.photo.uploading) return;
    setPhoto({ uploading: true, lastError: '' });
    const uploader = s.photo.uploader.trim();
    const queue = s.photo.items.map((it, i) => i).filter(i => s.photo.items[i].status === 'wait');
    const mark = (i, status, err) => store.set(st => {
      const items = st.photo.items.map((x, k) => (k === i ? { ...x, status } : x));
      return { photo: { ...st.photo, items, lastError: err || st.photo.lastError } };
    });
    const work = async () => {
      while (queue.length) {
        const i = queue.shift();
        mark(i, 'busy');
        try {
          const blob = await shrinkImage(S().photo.items[i].file);
          await PhotoApi.upload(s.code, blob, uploader);
          mark(i, 'done');
        } catch (e) {
          mark(i, 'fail', e.message);
          if (e.status === 409) queue.length = 0;     // 사진이 가득 찬 경우 더 보내지 않음
        }
      }
    };
    await Promise.all([work(), work()]);
    setPhoto({ uploading: false });
    try { const { count } = await PhotoApi.publicCount(s.code); setPhoto({ total: count }); } catch (e) { /* 무시 */ }
    const ok = S().photo.items.filter(x => x.status === 'done').length;
    if (ok) toast(`사진 ${ok}장을 보냈어요. 감사합니다!`);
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
    'photo': () => actions.openPhoto(),
    'photo-back': () => actions.photoBack(),
    'photo-remove': () => actions.removePhoto(Number(v)),
    'photo-upload': () => actions.uploadPhotos(),
    'photo-pick': () => $('#phInput').click(),
    'name-use': () => actions.useSuggestedName(v),
    'name-confirm': () => actions.confirmName(),
  }[el.dataset.act] || (() => {}))();
});
on(root, 'input', '[data-field]', (e, el) => {
  let v = el.value;
  if (el.dataset.field === 'phone') { v = v.replace(/[^\d]/g, '').slice(0, 11); el.value = v; }
  setForm({ [el.dataset.field]: v });
});
// 이름 칸에서 나가면 검사 (입력 중에는 안내를 지움)
$('#fName').addEventListener('blur', () => actions.checkName());
$('#fName').addEventListener('input', e => { if (S().nameCheck && S().nameCheck.name !== e.target.value.trim()) store.set({ nameCheck: null }); });
$('#fAmtCustom').addEventListener('input', e => {
  const n = Number(e.target.value.replace(/[^\d]/g, ''));
  e.target.value = n ? won(n) : '';
  setForm({ amount: n });
});
$('#fAgree').addEventListener('change', e => setForm({ agree: e.target.checked }));
$('#fThanks').addEventListener('change', e => {
  setForm({ thanks: e.target.checked });
  if (e.target.checked && !S().form.phone) setTimeout(() => $('#fPhone').focus(), 50);   // 연락처부터 적게
});
$('#phInput').addEventListener('change', e => { actions.addPhotos(e.target.files); e.target.value = ''; });
$('#phName').addEventListener('input', e => setPhoto({ uploader: e.target.value }));

/* ===================== 시작 ===================== */
store.subscribe(render);
render(S());
actions.init();
