/* =========================================================
   태블릿 키오스크 화면
   흐름: QR 입장 선택 → (태블릿 연결 / 카카오 / 직접 입력) → 측 선택
         → 5단계 입력 → 완료(#번호) · 도우미 메뉴(식권 지급)
   주소 예) kiosk.html?code=Wd7kQ2pX9a   (code = 행사의 checkin_code)

   파일 구성
     1. 상태(state)       : 화면에 필요한 값은 전부 store 안에만 둬요
     2. 화면 그리기(render): state를 보고 DOM을 바꿔요 (서버 호출 없음)
     3. 동작(actions)     : 서버 호출 + state 변경 (services.js 사용)
     4. 이벤트 연결(events): 버튼 data-act → actions 연결
   ========================================================= */

/* ===================== 1. 상태 ===================== */
const STEPS = ['s-name', 's-relation', 's-affil', 's-amount', 's-confirm'];

const emptyForm = () => ({ name: '', relation: '', etc: '', affiliation: '', amount: 0, customAmount: false, payMethod: 'CASH', mealCount: 1 });

const store = createStore({
  code: param('code'),
  event: null,          // { eventId, eventType, title, eventAt, venueName, status, qrCheckinEnabled, mealTicketEnabled }
  sides: [],            // [{ sideId, label, sortOrder }]
  screen: 's-entry',    // 지금 보이는 화면 id
  side: null,           // 고른 측
  step: 0,              // 입력 단계 (0~4)
  form: emptyForm(),
  kakao: null,          // 카카오로 불러온 정보 { name, affiliation, phone }
  kakaoEditing: null,   // 지금 수정 중인 칸 ('name' | 'affiliation' | 'phone')
  submitting: false,
  done: null,           // { receiptNo, name, payMethod, mealCount }
  doneLeft: CONFIG.KIOSK_DONE_SEC,
  connect: null,        // { requestId, code, left }
  helperNo: '',         // 도우미 키패드 입력값
  helperGuest: null,    // 도우미 조회 결과
  helperIssued: false,
  helperError: '',
});

const S = () => store.get();
const isWedding = () => S().event?.eventType === 'WEDDING';
const mealOn = () => isOn(S().event?.mealTicketEnabled);
const sideIndex = side => S().sides.findIndex(s => s.sideId === side?.sideId);
const sideTheme = i => (i % 2 === 0 ? 'groom' : 'bride');
const setForm = patch => store.set(s => ({ form: { ...s.form, ...patch } }));

/* 타이머들 (state가 아니라 실행 중인 시계라서 따로 둠) */
const timers = { idle: null, done: null, connect: null, connectPoll: null, kakao: null };
const stopTimers = (...names) => names.forEach(n => { clearTimeout(timers[n]); clearInterval(timers[n]); });

/* ===================== 2. 화면 그리기 ===================== */
function render(s) {
  renderHeader(s);
  $$('.k-screen').forEach(el => el.classList.toggle('hidden', el.id !== s.screen));
  const inSteps = STEPS.includes(s.screen);
  $('#nav').classList.toggle('hidden', !inSteps);
  $('#kdNav').classList.toggle('hidden', s.screen !== 's-kakao-done');
  $('#progress').classList.toggle('hidden', !inSteps);
  $('#helperBtn').classList.toggle('hidden', !['s-entry', 's-start'].includes(s.screen) || !s.event);

  const screenRender = {
    's-entry': renderEntry, 's-connect': renderConnect, 's-kakao': renderKakao, 's-kakao-done': renderKakaoDone,
    's-start': renderSides, 's-name': renderName, 's-relation': renderRelation, 's-affil': renderAffil,
    's-amount': renderAmount, 's-confirm': renderConfirm, 's-done': renderDone, 's-helper': renderHelper,
  }[s.screen];
  if (screenRender) screenRender(s);
  if (inSteps) renderStepNav(s);
}

function renderHeader(s) {
  if (s.event) {
    $('#evTitle').textContent = s.event.title;
    $('#evSub').textContent = `${fmtEventAt(s.event.eventAt)} · ${s.event.venueName}`;
    $$('[data-welcome]').forEach(el => el.textContent = isWedding() ? '와 주셔서 감사합니다' : '조문해 주셔서 감사합니다');
  }
  const pill = $('#sidePill');
  const showPill = s.side && (STEPS.includes(s.screen) || s.screen === 's-done');
  pill.classList.toggle('hidden', !showPill);
  if (s.side) {
    pill.querySelector('span').textContent = `${s.side.label} 접수`;
    pill.classList.toggle('bride', sideTheme(sideIndex(s.side)) === 'bride');
  }
}

function renderEntry(s) {
  if (!s.event) return;
  const first = s.sides[0];
  if (first && !$('#guestQr').dataset.done) {
    $('#guestQr').innerHTML = qrSvg(pageUrl('checkin.html', { code: s.code, s: first.sortOrder }), 160);
    $('#connectQr').innerHTML = qrSvg(pageUrl('approve.html', { code: s.code, req: 'tablet' }), 160);
    $('#guestQr').dataset.done = '1';
  }
}

function renderConnect(s) {
  if (!s.connect) return;
  $('#codeDigits').innerHTML = s.connect.code.split('').map(d => `<span>${d}</span>`).join('');
  const m = String(Math.floor(s.connect.left / 60)).padStart(2, '0'), sec = String(s.connect.left % 60).padStart(2, '0');
  $('#codeLeft').textContent = `${m}:${sec}`;
  $('#codeRing').style.setProperty('--p', `${(s.connect.left / 180) * 100}%`);
}

function renderKakao(s) {
  if (!$('#kakaoQr').dataset.done) {
    $('#kakaoQr').innerHTML = qrSvg(KakaoService.authorizeUrl(s.code, s.sides[0]?.sortOrder || 1), 196);
    $('#kakaoQr').dataset.done = '1';
  }
}

function renderKakaoDone(s) {
  const k = s.kakao || {};
  $('#kdName').textContent = k.name || '';
  const masked = k.phone ? k.phone.replace(/^(\d{3})\d+(\d{4})$/, '$1-****-$2') : '없음';
  const rows = [
    ['name', '성함', k.name, k.nameFromKakao ? '<small class="warn">카카오 닉네임 · 실명이 아니면 고쳐 주세요</small>' : ''],
    ['affiliation', '소속', k.affiliation, '<small>지난번에 저장한 소속</small>'],
    ['phone', '연락처', masked, '<small>동의한 경우에만 저장돼요</small>'],
  ];
  $('#kdCard').innerHTML = rows.map(([key, label, val, sub]) => `
    <div class="kd-row"><span class="k">${label}</span>
      <div class="v">${s.kakaoEditing === key
        ? `<input data-kakao-field="${key}" value="${esc(key === 'phone' ? k.phone : val)}">`
        : `${esc(val || '-')}${sub}`}</div>
      <button class="edit" data-act="kakao-edit" data-value="${key}">${s.kakaoEditing === key ? '완료' : '수정'}</button>
    </div>`).join('');
  const input = $('[data-kakao-field]');
  if (input) input.focus();
}

function renderSides(s) {
  const box = $('#sideCards');
  if (!s.event) {
    box.innerHTML = `<div class="side-card" style="height:300px;justify-content:center;text-align:center">
      <h2 style="font-size:26px">태블릿 주소를 확인해 주세요</h2>
      <p class="what">관리자 화면 › 행사 설정의 <b>태블릿 접수 주소</b>로 열어 주세요.<br>예) kiosk.html?code=행사코드</p></div>`;
    return;
  }
  box.style.setProperty('--n', Math.min(s.sides.length, 3));
  box.classList.toggle('many', s.sides.length > 2);
  const what = isWedding() ? '축의금 접수 · 방명록' : '부의금 접수 · 조문록';
  const qrOk = isOn(s.event.qrCheckinEnabled);
  box.innerHTML = s.sides.map((sd, i) => {
    const bride = sideTheme(i) === 'bride';
    const en = isWedding() ? (['GROOM', 'BRIDE'][i] || 'GUEST') : '상주';
    return `<div class="side-card ${bride ? 'bride' : ''}">
      <div class="icon-box"><img src="${img(bride ? 'mail-gold' : 'mail-blue')}" alt=""></div>
      <span class="en">${en}</span>
      <h2>${esc(sd.label)}</h2>
      <p class="what">${what}</p>
      <button class="go" data-act="pick-side" data-value="${sd.sideId}">여기서 직접 입력 <img class="ic ic-sm" src="${img(bride ? 'chevron-right-gold' : 'chevron-right-blue')}" alt=""></button>
      ${qrOk ? `<div class="qr-row"><div class="qr">${qrSvg(pageUrl('checkin.html', { code: s.code, s: sd.sortOrder }), 72)}</div>
        <p>줄이 길다면 ${esc(sd.label)} QR로<br>휴대폰에서 미리 접수하세요</p></div>` : ''}
    </div>`;
  }).join('');
}

function renderName(s) { syncInput('#inName', s.form.name); }

function renderRelation(s) {
  $('#relWho').textContent = isWedding() ? '신랑·신부' : '고인·상주';
  $$('.rel').forEach(b => b.classList.toggle('on', b.dataset.value === s.form.relation));
  const etc = s.form.relation === '기타';
  $('#relCards').classList.toggle('compact', etc);
  $('#etcBox').classList.toggle('hidden', !etc);
  $('#relDesc').classList.toggle('hidden', etc);
  syncInput('#inEtc', s.form.etc);
}

const KIND_ICON = { '학교': 'users-blue', '직장': 'wallet-blue', '가족·친척': 'mail-blue' };
function affilPresets(s) {
  const who = s.side ? s.side.label.replace(/측$/, '') : '';
  return isWedding()
    ? [['학교', '대학교 동기'], ['학교', '고등학교 동창'], ['직장', '회사 동료'], ['직장', '거래처'], ['가족·친척', `${who} 친가`], ['가족·친척', `${who} 외가`]]
    : [['직장', '고인 직장'], ['직장', `${who} 회사`], ['학교', `${who} 동창`], ['가족·친척', '친가'], ['가족·친척', '외가'], ['학교', '지인 모임']];
}
function renderAffil(s) {
  syncInput('#inAffil', s.form.affiliation);
  $('#affilGrid').innerHTML = affilPresets(s).map(([k, v]) =>
    `<button class="affil ${s.form.affiliation === v ? 'on' : ''}" data-act="affil" data-value="${esc(v)}">
      <span class="kind"><img src="${img(KIND_ICON[k])}" alt="">${k}</span><i class="ck"></i><b>${esc(v)}</b></button>`).join('');
}

function renderAmount(s) {
  const f = s.form;
  $('#amtGrid').innerHTML = CONFIG.AMOUNTS.map(a =>
    `<button class="amt ${!f.customAmount && f.amount === a ? 'on' : ''}" data-act="amount" data-value="${a}">${a / 10000} 만</button>`).join('');
  $('#amtCustomBtn').classList.toggle('hidden', f.customAmount);
  $('#amtCustomBox').classList.toggle('hidden', !f.customAmount);
  $('#amtShow').textContent = won(f.amount);
  $$('#paySeg button').forEach(b => {
    const on = b.dataset.value === f.payMethod;
    b.classList.toggle('on', on);
    b.querySelector('img').src = img(b.dataset.value === 'CASH' ? (on ? 'mail-blue' : 'mail-gray') : (on ? 'wallet-blue' : 'wallet-gray'));
  });
  $('#payTip span').textContent = f.payMethod === 'TRANSFER'
    ? '미리 계좌로 보내셨다면 봉투 없이 식권만 받아 가세요.'
    : '계좌로 미리 보내셨다면 [계좌이체 완료]를 눌러 주세요.';
  $('#mealArea').classList.toggle('hidden', !mealOn());
  $('#mealRow').innerHTML = [0, 1, 2, 3, 4].map(n => `<button class="meal ${f.mealCount === n ? 'on' : ''}" data-act="meal" data-value="${n}">${n}</button>`).join('');
}

function renderConfirm(s) {
  const f = s.form;
  const rel = f.relation === '기타' && f.etc.trim() ? `기타 (${f.etc.trim()})` : f.relation;
  const rows = [['성함', f.name, 0], ['관계', rel, 1], ['소속', f.affiliation, 2],
    ['금액', `${won(f.amount)}원`, 3], ['전달 방식', PAY[f.payMethod], 3]];
  if (mealOn()) rows.push(['식사 인원', `${f.mealCount}명 · 식권 ${f.mealCount}장`, 3]);
  $('#confirmCard').innerHTML = rows.map(([k, v, step]) =>
    `<div class="c-row"><span class="k">${k}</span><span class="v">${esc(v)}</span><button class="edit" data-act="goto-step" data-value="${step}">수정</button></div>`).join('');
}

function renderStepNav(s) {
  $('#stepNo').textContent = s.step + 1;
  $$('#progress .bars i').forEach((b, i) => b.classList.toggle('on', i <= s.step));
  const last = s.step === STEPS.length - 1;
  const btn = $('#nextBtn');
  btn.classList.toggle('final', last);
  btn.querySelector('span').textContent = last ? (s.submitting ? '접수 중…' : '접수 완료') : '다음';
  btn.querySelector('img').src = img(last ? 'check-white' : 'chevron-right-white');
  btn.disabled = s.submitting || !stepValid(s);
}

function renderDone(s) {
  const d = s.done;
  if (!d) return;
  $('#doneThanks').textContent = `${d.name} 님, ${isWedding() ? '와 주셔서 감사합니다' : '조문해 주셔서 감사합니다'}`;
  $('#doneNo').textContent = receiptLabel(d.receiptNo);
  $('#doneMsg').innerHTML = d.payMethod === 'CASH'
    ? `<img src="${img('mail-navy')}" alt="">봉투에 이 번호를 적어 드릴게요`
    : `<img src="${img('wallet-navy')}" alt="">계좌이체로 봉투 없이 진행돼요`;
  const meal = mealOn() && d.mealCount > 0;
  $('#doneTicket').classList.toggle('hidden', !meal);
  if (meal) $('#doneTicket span').textContent = `식권 ${d.mealCount}장을 받아 가세요`;
  $('#doneSec').textContent = `${Math.max(s.doneLeft, 0)}초`;
  $('.done-timer .ring').style.setProperty('--p', `${(Math.max(s.doneLeft, 0) / CONFIG.KIOSK_DONE_SEC) * 100}%`);
}

function renderHelper(s) {
  $('#hNo').textContent = s.helperNo;
  const box = $('#hResult');
  if (s.helperError) {
    box.innerHTML = `<div class="empty"><b>${esc(s.helperError)}</b><small class="muted">번호를 다시 확인해 주세요</small></div>`;
    return;
  }
  const g = s.helperGuest;
  if (!g) {
    box.innerHTML = `<div class="empty">번호를 입력하고 <b>조회</b>를 눌러 주세요<br><small class="muted">QR 접수는 5001번부터, 태블릿 접수는 1번부터예요</small></div>`;
    return;
  }
  let action;
  if (g.mealCount === 0) action = `<div class="h-state none">식사 인원이 없어요</div>`;
  else if (s.helperIssued) action = `<div class="h-state ok"><img class="ic" src="${img('check-green')}" alt="">식권 ${g.mealCount}장 지급 완료 (${g.ticketIssuedAt})</div>`;
  else if (g.ticketIssuedAt) action = `<div class="h-state warn"><img class="ic" src="${img('info-red')}" alt="">이미 지급됨 (${g.ticketIssuedAt})</div>`;
  else action = `<button class="btn btn-primary" data-act="issue-ticket"><img class="ic" src="${img('check-white')}" alt="">식권 ${g.mealCount}장 지급</button>`;
  box.innerHTML = `
    <div><span class="h-no">${receiptLabel(g.receiptNo)}</span><span class="h-name">${esc(g.name)}</span></div>
    <div class="h-tags"><span class="badge ${CHANNEL_BADGE[g.entryChannel]}">${CHANNEL[g.entryChannel] || g.entryChannel}</span>
      <span class="badge ${g.payMethod === 'TRANSFER' ? 'b-transfer' : 'b-cash'}">${PAY[g.payMethod]}</span>
      <span class="badge b-kiosk">${esc(g.side)}</span></div>
    <div class="h-info">
      <div><small>식사 인원 · 식권</small><b>${g.mealCount}명 · ${g.mealCount}장</b></div>
      <div><small>봉투</small><b>${g.payMethod === 'CASH' ? `봉투에 ${g.receiptNo} 기입` : '봉투 없음 (이체)'}</b></div>
    </div>
    <div class="h-action">${action}</div>`;
}

/** 입력칸은 사용자가 치는 중이면 덮어쓰지 않음 */
function syncInput(sel, value) {
  const el = $(sel);
  if (el && document.activeElement !== el && el.value !== value) el.value = value;
}

function stepValid(s) {
  const f = s.form;
  switch (STEPS[s.step]) {
    case 's-name': return f.name.trim().length > 0;
    case 's-relation': return !!f.relation;
    case 's-affil': return f.affiliation.trim().length > 0;
    case 's-amount': return f.amount > 0;
    default: return true;
  }
}

/* ===================== 3. 동작 ===================== */
const actions = {
  async loadEvent() {
    if (!S().code) return store.set({ screen: 's-start' });
    try {
      const { event, sides } = await EventService.publicByCode(S().code);
      store.set({ event, sides });
      if (event.status !== 'OPEN') toast('지금은 접수 기간이 아니에요. 관리자에게 [접수 시작]을 요청해 주세요.', true);
    } catch (e) {
      $('#evTitle').textContent = '행사를 불러오지 못했어요';
      toast(e.message, true);
      store.set({ screen: 's-start' });
    }
  },

  go(screen) { store.set({ screen }); },

  goEntry() {
    stopTimers('idle', 'done', 'connect', 'connectPoll', 'kakao');
    store.set({ screen: 's-entry', side: null, step: 0, form: emptyForm(), kakao: null, kakaoEditing: null, done: null, connect: null, submitting: false });
  },

  /* --- 태블릿 연결 (관리자 승인) --- */
  async startConnect() {
    const r = await KioskService.requestConnect(S().code);
    store.set({ screen: 's-connect', connect: { requestId: r.requestId, code: r.code, left: r.expiresIn } });
    stopTimers('connect', 'connectPoll');
    timers.connect = setInterval(() => {
      const c = S().connect;
      if (!c) return;
      if (c.left <= 1) { actions.startConnect(); return; }       // 코드 만료 → 새 코드
      store.set({ connect: { ...c, left: c.left - 1 } });
    }, 1000);
    timers.connectPoll = setInterval(async () => {
      const c = S().connect;
      if (!c) return;
      const st = await KioskService.connectStatus(c.requestId);
      if (st.approved) { stopTimers('connect', 'connectPoll'); toast('태블릿이 연결됐어요'); store.set({ screen: 's-start', connect: null }); }
    }, 3000);
  },
  openPin() { $('#pinModal').classList.remove('hidden'); $('#pinInput').value = ''; $('#pinInput').focus(); },
  closePin() { $('#pinModal').classList.add('hidden'); },
  async submitPin() {
    try {
      await KioskService.enterWithPin(S().code, $('#pinInput').value.trim());
      actions.closePin();
      stopTimers('connect', 'connectPoll');
      toast('입장 PIN으로 연결됐어요');
      store.set({ screen: 's-start', connect: null });
    } catch (e) { toast(e.message, true); }
  },

  /* --- 카카오 --- */
  openKakao() {
    store.set({ screen: 's-kakao' });
    let left = 292;
    stopTimers('kakao');
    timers.kakao = setInterval(() => {
      left = left <= 0 ? 300 : left - 1;
      $('#kakaoLeft').textContent = `${String(Math.floor(left / 60)).padStart(2, '0')}:${String(left % 60).padStart(2, '0')}`;
    }, 1000);
  },
  async kakaoLogin() {
    // TODO(백엔드): location.href = KakaoService.authorizeUrl(...) 로 바꾸고, 돌아오면 KakaoService.me() 호출
    try {
      const me = await KakaoService.me();
      stopTimers('kakao');
      store.set({ screen: 's-kakao-done', kakao: me, kakaoEditing: null });
    } catch (e) { toast(e.message, true); }
  },
  toggleKakaoEdit(field) {
    const s = S();
    if (s.kakaoEditing === field) {
      const v = ($('[data-kakao-field]')?.value || '').trim();
      const val = field === 'phone' ? v.replace(/[^\d]/g, '') : v;
      store.set({ kakao: { ...s.kakao, [field]: val, ...(field === 'name' ? { nameFromKakao: false } : {}) }, kakaoEditing: null });
    } else store.set({ kakaoEditing: field });
  },
  kakaoContinue() {
    const k = S().kakao || {};
    store.set({ screen: 's-start', form: { ...emptyForm(), name: k.name || '', affiliation: k.affiliation || '' } });
  },

  /* --- 입력 단계 --- */
  pickSide(sideId) {
    const side = S().sides.find(s => s.sideId === sideId);
    const keep = S().kakao ? S().form : emptyForm();             // 카카오 정보가 있으면 유지
    store.set({ side, step: 0, form: keep, screen: STEPS[0], submitting: false });
    setTimeout(() => $('#inName').focus(), 60);
    actions.bumpIdle();
  },
  gotoStep(step) { store.set({ step, screen: STEPS[step] }); },
  prev() { const s = S(); s.step === 0 ? store.set({ screen: 's-start', side: null }) : actions.gotoStep(s.step - 1); },
  next() {
    const s = S();
    if (!stepValid(s) || s.submitting) return;
    if (s.step < STEPS.length - 1) actions.gotoStep(s.step + 1);
    else actions.submit();
  },

  async submit() {
    const s = S(), f = s.form;
    store.set({ submitting: true });                              // 두 번 눌러도 한 번만 저장
    let affiliation = f.affiliation.trim();
    if (f.relation === '기타' && f.etc.trim()) affiliation = `${affiliation} · ${f.etc.trim()}`.slice(0, 50);
    try {
      const { receiptNo } = await KioskService.submit({
        eventId: s.event.eventId, sideId: s.side.sideId,
        name: f.name.trim(), relation: f.relation, affiliation,
        amount: f.amount, payMethod: f.payMethod, mealCount: mealOn() ? f.mealCount : 0,
      });
      stopTimers('idle');
      store.set({ screen: 's-done', submitting: false, doneLeft: CONFIG.KIOSK_DONE_SEC,
        done: { receiptNo, name: f.name.trim(), payMethod: f.payMethod, mealCount: mealOn() ? f.mealCount : 0 } });
      stopTimers('done');
      timers.done = setInterval(() => {
        const left = S().doneLeft - 1;
        if (left < 0) return actions.goEntry();
        store.set({ doneLeft: left });
      }, 1000);
    } catch (e) {
      toast(e.message, true);
      store.set({ submitting: false });
    }
  },
  extendDone() { store.set(s => ({ doneLeft: Math.min(s.doneLeft + 5, 15) })); },

  /** 60초 동안 아무 입력이 없으면 처음으로 */
  bumpIdle() {
    stopTimers('idle');
    if (!STEPS.includes(S().screen)) return;
    timers.idle = setTimeout(() => { toast('60초 동안 입력이 없어 처음 화면으로 돌아왔어요'); actions.goEntry(); }, CONFIG.KIOSK_IDLE_MS);
  },

  /* --- 도우미 메뉴 --- */
  openHelper() {
    // TODO(백엔드): 입장 PIN 확인 API가 생기면 여기서 PIN을 먼저 물어보기
    store.set({ screen: 's-helper', helperNo: '', helperGuest: null, helperIssued: false, helperError: '' });
  },
  helperKey(k) {
    const s = S();
    if (k === 'back') store.set({ helperNo: s.helperNo.slice(0, -1) });
    else if (k === 'go') actions.helperLookup();
    else if (s.helperNo.length < 5) store.set({ helperNo: s.helperNo + k });
  },
  async helperLookup() {
    const s = S();
    if (!s.helperNo) return toast('번호를 입력해 주세요', true);
    try {
      const g = await KioskService.findForHelper(s.event.eventId, Number(s.helperNo));
      store.set({ helperGuest: g, helperIssued: false, helperError: '' });
    } catch (e) { store.set({ helperGuest: null, helperError: e.message }); }
  },
  async issueTicket() {
    const s = S(), g = s.helperGuest;
    try {
      const r = await KioskService.issueTicket(s.event.eventId, g.receiptNo);
      store.set({ helperGuest: { ...g, ticketIssuedAt: r.issuedAt }, helperIssued: true });
      toast(`식권 ${r.mealCount}장 지급 완료`);
    } catch (e) { toast(e.message, true); actions.helperLookup(); }
  },
};

/* ===================== 4. 이벤트 연결 ===================== */
const stage = $('#stage');

// 버튼 클릭: data-act 이름 → 동작
on(stage, 'click', '[data-act]', (e, el) => {
  const v = el.dataset.value;
  const map = {
    'connect': () => actions.startConnect(),
    'direct': () => actions.go('s-start'),
    'kakao': () => actions.openKakao(),
    'kakao-login': () => actions.kakaoLogin(),
    'kakao-edit': () => actions.toggleKakaoEdit(v),
    'kakao-other': () => actions.openKakao(),
    'kakao-continue': () => actions.kakaoContinue(),
    'back-entry': () => actions.goEntry(),
    'pin': () => actions.openPin(),
    'pin-cancel': () => actions.closePin(),
    'pin-ok': () => actions.submitPin(),
    'pick-side': () => actions.pickSide(Number(v)),
    'fill': () => fillInput(el.dataset.target, el.textContent),
    'clear': () => fillInput(el.dataset.target, ''),
    'relation': () => { setForm({ relation: v }); if (v === '기타') setTimeout(() => $('#inEtc').focus(), 50); },
    'affil': () => setForm({ affiliation: v }),
    'amount': () => setForm({ amount: Number(v), customAmount: false }),
    'custom-amount': () => { setForm({ customAmount: true, amount: 0 }); $('#inAmount').value = ''; $('#inAmount').focus(); },
    'pay': () => setForm({ payMethod: v }),
    'meal': () => setForm({ mealCount: Number(v) }),
    'goto-step': () => actions.gotoStep(Number(v)),
    'prev': () => actions.prev(),
    'next': () => actions.next(),
    'open-helper': () => actions.openHelper(),
    'close-helper': () => actions.goEntry(),
    'issue-ticket': () => actions.issueTicket(),
    'key': () => actions.helperKey(v),
  };
  (map[el.dataset.act] || (() => {}))();
});

// 입력칸: data-field 이름 → form 값
on(stage, 'input', '[data-field]', (e, el) => setForm({ [el.dataset.field]: el.value }));
$('#inAmount').addEventListener('input', e => {
  const n = Number(e.target.value.replace(/[^\d]/g, ''));
  e.target.value = n ? won(n) : '';
  setForm({ amount: n, customAmount: true });
});
$('#pinInput').addEventListener('keydown', e => { if (e.key === 'Enter') actions.submitPin(); });

function fillInput(id, value) {
  const el = $('#' + id);
  el.value = value;
  el.dispatchEvent(new Event('input', { bubbles: true }));
  el.focus();
}

// 완료 화면을 누르면 5초 연장, 입력 중 아무 조작이나 하면 60초 타이머 다시 시작
$('#s-done').addEventListener('pointerdown', () => actions.extendDone());
['pointerdown', 'keydown'].forEach(ev => document.addEventListener(ev, () => actions.bumpIdle()));

// 도우미 키패드 만들기
$('#keypad').innerHTML = [1, 2, 3, 4, 5, 6, 7, 8, 9].map(n => `<button data-act="key" data-value="${n}">${n}</button>`).join('')
  + `<button data-act="key" data-value="back"><img src="${img('backspace')}" alt="지우기"></button>`
  + `<button data-act="key" data-value="0">0</button><button class="go" data-act="key" data-value="go">조회</button>`;

// 화면 크기 맞추기 (1024×768 → 기기 화면)
function fitStage() {
  const sc = Math.min(innerWidth / 1024, innerHeight / 768);
  stage.style.transform = `scale(${sc})`;
}
addEventListener('resize', fitStage);

/* ===================== 시작 ===================== */
store.subscribe(render);
fitStage();
render(S());
actions.loadEvent();
