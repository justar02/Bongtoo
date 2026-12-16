/* =========================================================
   봉투 · 현장 접수대 태블릿 웹
   구성: 1. 상태 → 2. 도우미 함수 → 3. 화면 그리기 → 4. 동작(서버 호출) → 5. 타이머 → 6. 이벤트 연결
   화면 순서: connect(승인 대기) ⇄ pin(입장 PIN) → side(측 선택) → start(간편/직접) → form(1~5단계) → done(완료)
             side(측 선택) ⇄ helper(도우미 메뉴: 번호로 확인 · 식권 지급)
   ========================================================= */
const C = TABLET_CONFIG;

/* ===================== 1. 상태 ===================== */
const emptyForm = () => ({
  name: '',
  relation: '',            // 친척 | 지인 | 직장 | 기타
  relationDetail: '',      // 기타일 때 직접 입력
  affiliation: '',
  amount: 0,
  amountCustom: false,     // 기타 금액 직접 입력 중인지
  payMethod: 'CASH',       // CASH(현장 봉투) | TRANSFER(계좌이체 완료)
  mealCount: 1,
});

const state = {
  screen: 'connect',
  connect: { code: '', left: 0, error: '' },
  pin: { value: '', eventCode: new URLSearchParams(location.search).get('code') || '', error: '', busy: false },
  event: null,             // { eventId, title, eventAt, venueName, checkinCode, ... }
  sides: [],
  affiliations: [],
  side: null,              // { sideId, label }
  step: 1,
  editing: false,          // 5단계에서 [수정]으로 들어왔는지
  form: emptyForm(),
  busy: false,
  done: null,              // { receiptNo, name, mealCount }
  doneLeft: 0,
  idleLeft: C.IDLE_LIMIT_SEC,
  helper: { no: '', guest: null, error: '', busy: false, justIssued: false },   // 도우미 메뉴
};

/* ===================== 2. 도우미 함수 ===================== */
const $ = sel => document.querySelector(sel);
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const img = name => C.IMG + name + '.png';
const won = n => Number(n || 0).toLocaleString('ko-KR');
const man = n => (n % 10000 === 0 ? `${n / 10000}만` : `${won(n)}원`);
const receipt = n => '#' + String(n).padStart(C.RECEIPT_DIGITS, '0');
const sideTone = label => (/신부/.test(label) ? 'bride' : 'groom');
const sideCode = label => (/신부/.test(label) ? 'BRIDE' : /신랑/.test(label) ? 'GROOM' : 'SIDE');

function fmtEventAt(v) {
  if (!v) return '';
  const d = new Date(String(v).replace(' ', 'T'));
  if (isNaN(d)) return v;
  const day = '일월화수목금토'[d.getDay()];
  return `${d.getFullYear()}.${String(d.getMonth() + 1).padStart(2, '0')}.${String(d.getDate()).padStart(2, '0')} (${day}) ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

let toastTimer;
function toast(msg, isError = false) {
  const t = $('#toast');
  t.textContent = msg;
  t.className = 'toast show' + (isError ? ' err' : '');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (t.className = 'toast'), 2600);
}

/** 단계별 입력 검사: 문제가 없으면 '' , 있으면 안내 문구 */
function stepError(step, f) {
  if (step === 1 && !f.name.trim()) return '성함을 입력해 주세요.';
  if (step === 2 && !f.relation) return '관계를 선택해 주세요.';
  if (step === 2 && f.relation === '기타' && !f.relationDetail.trim()) return '관계를 직접 입력해 주세요.';
  if (step === 3 && !f.affiliation.trim()) return '소속을 선택하거나 입력해 주세요.';
  if (step === 4 && !(f.amount > 0)) return '금액을 선택해 주세요.';
  return '';
}
const relationText = f => (f.relation === '기타' ? `기타 · ${f.relationDetail.trim()}` : f.relation);

/* ===================== 3. 화면 그리기 ===================== */
function render() {
  const s = state;
  const html = {
    connect: viewConnect, pin: viewPin, side: viewSide, start: viewStart, form: viewForm, done: viewDone, helper: viewHelper,
  }[s.screen](s);
  $('#screen').innerHTML = html;
  $('#screen').dataset.screen = s.screen;
  afterRender();
}

function header(s, { progress = false, helperBtn = false } = {}) {
  if (!s.event) return '';
  return `
  <header class="top">
    <div class="ev">
      <div class="logo"><img src="${img('logo-envelope')}" alt=""></div>
      <div><b>${esc(s.event.title)}</b><small>${esc(fmtEventAt(s.event.eventAt))} · ${esc(s.event.venueName || '')}</small></div>
      ${s.side ? `<span class="side-chip ${sideTone(s.side.label)}"><img src="${img('users-blue')}" alt="">${esc(s.side.label)} 접수</span>` : ''}
    </div>
    ${helperBtn ? `<button class="helper-btn" data-act="openHelper"><img src="${img('lock-gray')}" alt="">도우미 메뉴</button>` : ''}
    ${progress ? `<div class="progress"><span>${s.step} / 5</span>${[1, 2, 3, 4, 5].map(n => `<i class="${n <= s.step ? 'on' : ''}"></i>`).join('')}</div>` : ''}
  </header>`;
}

/* --- 관리자 승인 대기 --- */
function viewConnect(s) {
  const c = s.connect;
  const mm = String(Math.floor(c.left / 60)).padStart(2, '0'), ss = String(c.left % 60).padStart(2, '0');
  return `
  <div class="center">
    <div class="lock-ic"><img src="${img('lock-blue')}" alt=""></div>
    <h1>관리자 승인을 <em>기다리고 있어요</em></h1>
    <p class="sub">관리자 휴대폰의 행사 관리 화면에서 아래 연결 코드를 확인하고 [승인]을 눌러 주세요.</p>
    <div class="code-row">
      <div class="code-card">
        <small>연결 코드</small>
        <div class="digits">${(c.code || '····').split('').map(d => `<span>${esc(d)}</span>`).join('')}</div>
        <p class="timer"><img class="spin" src="${img('spinner')}" alt="">${c.code ? `<b>${mm}:${ss}</b> 안에 승인하지 않으면 코드가 바뀌어요` : esc(c.error || '연결 코드를 받는 중이에요…')}</p>
      </div>
      ${c.code && window.qrcode ? `
      <div class="approve-qr">
        ${qrFor(new URL(`../admin/approve.html?code=${c.code}`, location.href).toString())}
        <small>관리자 휴대폰으로<br>찍으면 바로 승인 화면</small>
      </div>` : ''}
    </div>
  </div>
  <footer class="bottom">
    <button class="btn line" data-act="newCode"><img src="${img('refresh')}" alt="">코드 새로 받기</button>
    <button class="btn line grow" data-act="goPin"><img src="${img('lock-navy')}" alt="">입장 PIN으로 대신 연결</button>
  </footer>`;
}

/* --- 입장 PIN --- */
function viewPin(s) {
  const p = s.pin;
  const keys = ['1', '2', '3', '4', '5', '6', '7', '8', '9', 'clear', '0', 'back'];
  return `
  <div class="center pin">
    <div class="lock-ic"><img src="${img('lock-blue')}" alt=""></div>
    <h1>입장 <em>PIN</em>을 입력해 주세요</h1>
    <p class="sub">관리자가 행사 설정에서 정한 4자리 번호예요.</p>
    ${new URLSearchParams(location.search).get('code') || C.MOCK ? '' : `
      <label class="ev-code">행사 코드<input id="eventCode" maxlength="20" autocomplete="off" placeholder="관리자 화면 · 행사 설정의 코드" value="${esc(p.eventCode)}"></label>`}
    <div class="dots ${p.error ? 'shake' : ''}">${[0, 1, 2, 3].map(i => `<i class="${i < p.value.length ? 'on' : ''}"></i>`).join('')}</div>
    <p class="pin-err">${esc(p.error)}</p>
    <div class="keypad">
      ${keys.map(k => k === 'back' ? `<button data-key="back"><img src="${img('backspace')}" alt="지우기"></button>`
        : k === 'clear' ? `<button data-key="clear" class="sm">전체 지움</button>`
        : `<button data-key="${k}" ${p.busy ? 'disabled' : ''}>${k}</button>`).join('')}
    </div>
  </div>
  <footer class="bottom">
    <button class="btn line" data-act="goConnect"><img src="${img('chevron-left')}" alt="">승인 대기로</button>
  </footer>`;
}

/* --- 측 선택 (첫 화면) --- */
function viewSide(s) {
  return `
  ${header(s, { helperBtn: true })}
  <div class="side-wrap">
    <p class="thanks">와 주셔서 감사합니다</p>
    <h1>어느 쪽 <em>하객</em>이신가요?</h1>
    <div class="side-cards n${s.sides.length}">
      ${s.sides.map(sd => `
        <button class="side-card ${sideTone(sd.label)}" data-side="${sd.sideId}">
          <div class="sc-top"><span class="sc-ic"><img src="${img(sideTone(sd.label) === 'bride' ? 'mail-gold' : 'mail-blue')}" alt=""></span><span class="sc-code">${sideCode(sd.label)}</span></div>
          <b class="sc-label">${esc(sd.label)}</b>
          <small>축의금 접수 · 방명록 작성</small>
          <span class="sc-go">여기서 직접 입력 <img src="${img(sideTone(sd.label) === 'bride' ? 'chevron-right-gold' : 'chevron-right-blue')}" alt=""></span>
          ${s.event.checkinCode && window.qrcode ? `<span class="sc-qr">${qrSvg(sd.sideId)}<small>줄이 길면 이 QR로<br>휴대폰에서 바로 접수하세요</small></span>` : ''}
        </button>`).join('')}
    </div>
  </div>`;
}
function qrFor(url) {
  const q = qrcode(0, 'M'); q.addData(url); q.make();
  return q.createSvgTag({ cellSize: 2, margin: 0, scalable: true });
}
function qrSvg(sideId) {
  const sd = state.sides.find(x => x.sideId === sideId) || {};
  const url = new URL(`../qr/index.html?code=${encodeURIComponent(state.event.checkinCode)}&s=${sd.sortOrder || 1}`, location.href).toString();
  const q = qrcode(0, 'M'); q.addData(url); q.make();
  return q.createSvgTag({ cellSize: 2, margin: 0, scalable: true });
}

/* --- 간편 로그인 / 직접 입력 선택 --- */
function viewStart(s) {
  return `
  ${header(s)}
  <div class="center start">
    <h1>선택하신 <em>${esc(s.side.label)}</em>으로 접수 시작할게요</h1>
    <p class="sub">간편 로그인하면 이름이 자동으로 입력돼요. 공용 태블릿이라 접수가 끝나면 자동으로 로그아웃돼요.</p>
    <div class="social">
      <button class="sbtn kakao" data-social="KAKAO"><img src="${img('kakao')}" alt="">카카오로 시작</button>
      <button class="sbtn naver" data-social="NAVER"><b>N</b>네이버로 시작</button>
      <button class="sbtn google" data-social="GOOGLE"><b class="g">G</b>Google로 시작</button>
    </div>
    <div class="or">회원가입 없이</div>
    <button class="sbtn plain" data-act="manual"><img src="${img('pencil-navy')}" alt="">직접 입력하기</button>
  </div>
  <footer class="bottom">
    <button class="btn line" data-act="toSide"><img src="${img('chevron-left')}" alt="">이전</button>
  </footer>`;
}

/* --- 1~5단계 입력 --- */
function viewForm(s) {
  const body = [null, stepName, stepRelation, stepAffiliation, stepAmount, stepConfirm][s.step](s);
  const err = stepError(s.step, s.form);
  const nextLabel = s.step === 5 ? `<img src="${img('check-white')}" alt="">접수 완료`
    : s.editing ? '확인 화면으로' : `다음 <img src="${img('chevron-right-white')}" alt="">`;
  return `
  ${header(s, { progress: true })}
  <section class="step">${body}</section>
  <p class="idle-warn ${state.idleLeft <= C.IDLE_WARN_SEC ? 'show' : ''}" id="idleWarn"><img src="${img('info-gray')}" alt=""><span>${state.idleLeft}초 후 처음 화면으로 돌아가요. 화면을 눌러 계속하세요.</span></p>
  <footer class="bottom">
    <button class="btn line" data-act="prev"><img src="${img('chevron-left')}" alt="">이전</button>
    <button class="btn primary grow" id="nextBtn" data-act="next" ${err || s.busy ? 'disabled' : ''}>${s.busy ? '접수 중…' : nextLabel}</button>
  </footer>`;
}

function stepName(s) {
  return `
    <h2><em>성함</em>을 입력해 주세요</h2>
    <p class="sub">단체라면 단체명을 입력해 주세요 (예: OO회사 개발팀 일동)</p>
    <div class="big-input">
      <input id="fName" maxlength="50" autocomplete="off" placeholder="예: 김민수" value="${esc(s.form.name)}">
      <button class="clear" data-act="clearName" aria-label="지우기"><img src="${img('close-gray')}" alt=""></button>
    </div>
    <p class="hint"><img src="${img('info-gray')}" alt="">${C.IDLE_LIMIT_SEC}초 동안 입력이 없으면 처음 화면으로 돌아가요.</p>`;
}

function stepRelation(s) {
  const f = s.form;
  return `
    <h2>신랑·신부와 <em>어떤 관계</em>인가요?</h2>
    <p class="sub">하나만 골라 주세요</p>
    <div class="rel-cards ${f.relation === '기타' ? 'compact' : ''}">
      ${C.RELATIONS.map(r => `
        <button class="rel ${f.relation === r.value ? 'on' : ''}" data-relation="${r.value}">
          <span class="ic"><img src="${img(r.icon)}" alt=""></span><i class="radio"></i>
          <b>${r.value}</b><small>${r.desc}</small>
        </button>`).join('')}
    </div>
    ${f.relation === '기타' ? `
      <div class="big-input detail">
        <span class="tag">직접 입력</span>
        <input id="fRelDetail" maxlength="20" autocomplete="off" placeholder="예: 신랑 어머니 지인" value="${esc(f.relationDetail)}">
        <button class="clear" data-act="clearRel" aria-label="지우기"><img src="${img('close-gray')}" alt=""></button>
      </div>` : ''}`;
}

function stepAffiliation(s) {
  const f = s.form;
  return `
    <h2><em>소속</em>을 알려 주세요</h2>
    <p class="sub">같은 이름을 구분하는 데 쓰여요 · 목록에 없으면 직접 입력해 주세요</p>
    <div class="big-input">
      <img class="lead" src="${img('pencil-gray')}" alt="">
      <input id="fAff" maxlength="50" autocomplete="off" placeholder="예: 가천대 컴공 24학번" value="${esc(f.affiliation)}">
      <button class="clear" data-act="clearAff" aria-label="지우기"><img src="${img('close-gray')}" alt=""></button>
    </div>
    ${s.affiliations.length ? `
      <p class="label">자주 쓰는 소속</p>
      <div class="aff-grid">
        ${s.affiliations.map(a => `<button class="aff ${f.affiliation === a ? 'on' : ''}" data-aff="${esc(a)}"><i class="radio"></i>${esc(a)}</button>`).join('')}
      </div>` : ''}`;
}

function stepAmount(s) {
  const f = s.form;
  return `
    <h2>마음을 <em>어떻게</em> 전하시나요?</h2>
    <div class="amount-grid">
      <div>
        <p class="label">금액</p>
        <div class="amounts">
          ${C.AMOUNTS.map(a => `<button class="amt ${!f.amountCustom && f.amount === a ? 'on' : ''}" data-amount="${a}">${man(a)}</button>`).join('')}
        </div>
        ${f.amountCustom
          ? `<div class="big-input custom"><input id="fAmount" inputmode="numeric" autocomplete="off" placeholder="금액 입력 (원)" value="${f.amount ? won(f.amount) : ''}"><span class="unit">원</span></div>`
          : `<button class="amt-custom" data-act="customAmount"><img src="${img('pencil-gray')}" alt="">기타 금액 직접 입력</button>`}
      </div>
      <div>
        <p class="label">전달 방식</p>
        <div class="seg">
          <button class="${f.payMethod === 'CASH' ? 'on' : ''}" data-pay="CASH"><img src="${img(f.payMethod === 'CASH' ? 'mail-blue' : 'mail-gray')}" alt="">현장 봉투</button>
          <button class="${f.payMethod === 'TRANSFER' ? 'on' : ''}" data-pay="TRANSFER"><img src="${img(f.payMethod === 'TRANSFER' ? 'wallet-blue' : 'wallet-gray')}" alt="">계좌이체 완료</button>
        </div>
        <div class="picked"><small>선택한 금액</small><b id="pickedAmt">${won(f.amount)}</b><span>원</span></div>
        <p class="label"><img src="${img('ticket-navy')}" alt="">식사 인원 <small>본인 포함 · 식권 수</small></p>
        <div class="meals">
          ${Array.from({ length: C.MEAL_MAX + 1 }, (_, n) => `<button class="${f.mealCount === n ? 'on' : ''}" data-meal="${n}">${n}</button>`).join('')}
        </div>
        ${f.payMethod === 'TRANSFER' ? `<p class="note"><img src="${img('info-blue')}" alt="">계좌이체 내역은 접수대 도우미가 확인해요. 이체 화면을 보여 주세요.</p>` : ''}
      </div>
    </div>`;
}

function stepConfirm(s) {
  const f = s.form;
  const rows = [
    ['성함', f.name.trim(), 1],
    ['관계', relationText(f), 2],
    ['소속', f.affiliation.trim(), 3],
    ['금액', `${won(f.amount)}원`, 4],
    ['전달 방식', f.payMethod === 'CASH' ? '현장 봉투' : '계좌이체 완료', 4],
    ['식사 인원', f.mealCount ? `${f.mealCount}명 · 식권 ${f.mealCount}장` : '식사 안 함', 4],
  ];
  return `
    <h2>입력하신 내용이 <em>맞나요?</em></h2>
    <div class="confirm">
      ${rows.map(([k, v, step]) => `
        <div class="row"><span class="k">${k}</span><b class="v">${esc(v)}</b><button class="edit" data-edit="${step}"><img src="${img('pencil-blue')}" alt="">수정</button></div>`).join('')}
    </div>
    <p class="hint"><img src="${img('info-gray')}" alt="">접수 완료를 누르면 접수 번호가 나와요. 봉투에 그 번호를 적어 드려요.</p>`;
}

/* --- 접수 완료 --- */
function viewDone(s) {
  const d = s.done;
  return `
  ${header(s)}
  <div class="center done">
    <div class="ok"><img src="${img('check-blue')}" alt=""></div>
    <h1>${esc(d.name)} 님, 와 주셔서 감사합니다</h1>
    <div class="receipt">
      <small>접수 번호</small>
      <b>${receipt(d.receiptNo)}</b>
      <span class="memo"><img src="${img('mail-navy')}" alt="">봉투에 이 번호를 적어 드릴게요</span>
    </div>
    ${d.mealCount > 0 ? `<span class="meal-badge"><img src="${img('ticket-green')}" alt="">식권 ${d.mealCount}장을 받아 가세요</span>` : ''}
    <p class="count"><b id="doneLeft">${s.doneLeft}</b>초 후 처음 화면으로 돌아가요 · 화면을 누르면 ${C.DONE_EXTEND_SEC}초 늘어나요</p>
  </div>`;
}

/* --- 도우미 메뉴: 접수 번호로 확인하고 식권 지급 --- */
function viewHelper(s) {
  const h = s.helper, g = h.guest;
  const keys = ['1', '2', '3', '4', '5', '6', '7', '8', '9', 'back', '0', 'go'];
  let result = `<div class="h-empty"><img src="${img('search')}" alt=""><b>접수 번호를 입력하세요</b><small>하객 휴대폰 화면이나 봉투의 번호 (예: 5001)</small></div>`;
  if (h.error) result = `<div class="h-empty err"><img src="${img('info-red')}" alt=""><b>${esc(h.error)}</b><small>번호를 다시 확인해 주세요</small></div>`;
  if (g) {
    const via = { QR_WEB: 'QR 휴대폰', KIOSK: '태블릿', ADMIN: '관리자' }[g.entryChannel] || g.entryChannel;
    let action;
    if (g.mealCount === 0) action = `<div class="h-state">식사 인원 0명 · 지급할 식권이 없어요</div>`;
    else if (g.ticketIssuedAt) action = `<div class="h-state ${h.justIssued ? 'ok' : 'warn'}"><img src="${img(h.justIssued ? 'check-green' : 'info-gold')}" alt="">${h.justIssued ? `식권 ${g.mealCount}장 지급 완료` : `이미 받았어요 (${esc(g.ticketIssuedAt)})`}</div>`;
    else action = `<button class="btn primary h-give" data-act="giveTicket" ${h.busy ? 'disabled' : ''}><img src="${img('ticket-navy')}" alt="">식권 ${g.mealCount}장 지급</button>`;
    result = `
      <div class="h-guest">
        <span class="h-no">${receipt(g.receiptNo)}</span>
        <b class="h-name">${esc(g.name)}</b>
        <div class="h-meta"><span>${esc(g.side)}</span><span>${esc(via)} 접수</span><span>식사 ${g.mealCount}명</span></div>
        ${action}
      </div>`;
  }
  return `
  ${header(s)}
  <div class="helper">
    <div class="h-left">
      <h2><em>도우미</em> 메뉴</h2>
      <p class="sub">접수 번호로 하객을 확인하고 식권을 드려요</p>
      <div class="h-display">${h.no ? esc(h.no) : '<span>번호</span>'}</div>
      <div class="keypad h-pad">
        ${keys.map(k => k === 'back' ? `<button data-hkey="back"><img src="${img('backspace')}" alt="지우기"></button>`
          : k === 'go' ? `<button data-hkey="go" class="go">확인</button>`
          : `<button data-hkey="${k}">${k}</button>`).join('')}
      </div>
    </div>
    <div class="h-right">${result}</div>
  </div>
  <footer class="bottom">
    <button class="btn line" data-act="toSide"><img src="${img('chevron-left')}" alt="">접수 화면으로</button>
  </footer>`;
}

/** 그린 뒤 처리: 입력칸 포커스 */
function afterRender() {
  if (state.screen !== 'form') return;
  const target = { 1: '#fName', 2: '#fRelDetail', 3: '#fAff', 4: '#fAmount' }[state.step];
  const el = target && $(target);
  if (el && (state.step !== 3 || !state.form.affiliation)) {
    el.focus();
    const v = el.value; el.value = ''; el.value = v;      // 커서를 맨 끝으로
  }
}

/** 글자 입력 중에는 화면 전체를 다시 그리지 않고 [다음] 버튼만 갱신 (키보드가 닫히지 않게) */
function refreshNext() {
  const btn = $('#nextBtn');
  if (btn) btn.disabled = !!stepError(state.step, state.form) || state.busy;
}

/* ===================== 4. 동작 (서버 호출 포함) ===================== */
const actions = {
  /* --- 연결 --- */
  async requestCode() {
    stopConnectTimers();
    state.connect = { code: '', left: 0, error: '' };
    render();
    try {
      const r = await Api.requestConnect();
      state.connect = { code: String(r.code), left: r.expiresIn || C.CONNECT_CODE_SEC, error: '' };
      startConnectTimers();
    } catch (e) {
      state.connect.error = e.message;
    }
    if (state.screen === 'connect') render();
  },

  async checkApproved() {
    try {
      const r = await Api.connectStatus();
      if (r.approved) await actions.enterEvent();
    } catch (e) { /* 다음 확인 때 다시 시도 */ }
  },

  async submitPin() {
    const p = state.pin;
    const code = (new URLSearchParams(location.search).get('code') || p.eventCode).trim();
    if (!code && !C.MOCK) { p.error = '행사 코드를 먼저 입력해 주세요.'; p.value = ''; return render(); }
    p.busy = true; render();
    try {
      await Api.enterWithPin(code, p.value);
      p.busy = false;
      await actions.enterEvent();
    } catch (e) {
      Object.assign(p, { busy: false, value: '', error: e.message });
      render();
    }
  },

  /** 승인 또는 PIN 성공 → 행사 정보 불러와서 측 선택 화면으로 */
  async enterEvent() {
    stopConnectTimers();
    try {
      const r = await Api.loadEvent();
      Object.assign(state, { event: r.event, sides: r.sides || [], affiliations: r.affiliations || [] });
      actions.toSide();
    } catch (e) {
      toast(e.message, true);
      state.screen = 'connect';
      actions.requestCode();
    }
  },

  /* --- 화면 이동 --- */
  toSide() {
    stopDone();
    Object.assign(state, { screen: 'side', side: null, step: 1, editing: false, form: emptyForm(), busy: false, done: null });
    render();
  },
  chooseSide(sideId) {
    state.side = state.sides.find(s => String(s.sideId) === String(sideId));
    Object.assign(state, { screen: 'form', step: 1, editing: false });   // 태블릿은 비회원: 측 선택 후 바로 입력
    resetIdle(); render();
  },
  social(provider) {
    // TODO(백엔드): 카카오·네이버·구글 OAuth 연동 후 이름을 받아 form.name 에 넣고,
    //              접수 완료(또는 처음으로 복귀) 시 소셜 세션을 로그아웃 처리
    toast(`${{ KAKAO: '카카오', NAVER: '네이버', GOOGLE: 'Google' }[provider]} 간편 로그인은 준비 중이에요. 직접 입력으로 진행할게요.`);
    actions.manual();
  },
  manual() { Object.assign(state, { screen: 'form', step: 1, editing: false }); resetIdle(); render(); },

  prev() {
    if (state.editing) { Object.assign(state, { step: 5, editing: false }); return render(); }
    if (state.step === 1) { state.screen = 'side'; return render(); }   // 1단계에서 이전 → 측 선택으로
    state.step -= 1; render();
  },
  async next() {
    const err = stepError(state.step, state.form);
    if (err) return toast(err, true);
    if (state.step === 5) return actions.submit();
    if (state.editing) { Object.assign(state, { step: 5, editing: false }); return render(); }
    state.step += 1; render();
  },
  edit(step) { Object.assign(state, { step: Number(step), editing: true }); render(); },

  /* --- 도우미 메뉴 --- */
  openHelper() { state.helper = { no: '', guest: null, error: '', busy: false, justIssued: false }; state.screen = 'helper'; resetIdle(); render(); },
  helperKey(k) {
    const h = state.helper;
    if (k === 'go') return actions.helperLookup();
    h.no = k === 'back' ? h.no.slice(0, -1) : (h.no.length < 5 ? h.no + k : h.no);
    render();
  },
  async helperLookup() {
    const h = state.helper;
    if (!h.no) return toast('번호를 입력해 주세요', true);
    try { Object.assign(h, { guest: await Api.findReceipt(Number(h.no)), error: '', justIssued: false }); }
    catch (e) { Object.assign(h, { guest: null, error: e.message }); }
    render();
  },
  async giveTicket() {
    const h = state.helper;
    h.busy = true; render();
    try { Object.assign(h, { guest: await Api.issueTicket(h.guest.receiptNo), busy: false, justIssued: true }); toast('식권 지급을 기록했어요'); }
    catch (e) { h.busy = false; toast(e.message, true); await actions.helperLookup(); return; }
    render();
  },

  /* --- 접수 완료 → 서버 저장 → 번호 받기 --- */
  async submit() {
    if (state.busy) return;
    const f = state.form;
    const body = {
      sideId: state.side.sideId,
      name: f.name.trim(),
      relation: f.relation,                                           // 친척 | 지인 | 직장 | 기타
      relationDetail: f.relation === '기타' ? f.relationDetail.trim() : null,
      affiliation: f.affiliation.trim(),
      amount: f.amount,
      payMethod: f.payMethod,                                         // CASH | TRANSFER
      mealCount: f.mealCount,
    };
    state.busy = true; render();
    try {
      const r = await Api.submitGuest(body);
      Object.assign(state, { busy: false, screen: 'done', done: { receiptNo: r.receiptNo, name: body.name, mealCount: body.mealCount } });
      startDone();
    } catch (e) {
      state.busy = false; render();
      toast(e.message, true);
      if (e.status === 401) { state.event = null; state.screen = 'connect'; actions.requestCode(); }   // 태블릿 연결이 끊김
    }
  },
};

/* ===================== 5. 타이머 ===================== */
let connectTick, connectPoll, idleTick, doneTick;

function startConnectTimers() {
  connectTick = setInterval(() => {
    state.connect.left -= 1;
    if (state.connect.left <= 0) return actions.requestCode();      // 시간 끝 → 새 코드
    const t = document.querySelector('.timer b');
    if (t) t.textContent = `${String(Math.floor(state.connect.left / 60)).padStart(2, '0')}:${String(state.connect.left % 60).padStart(2, '0')}`;
  }, 1000);
  connectPoll = setInterval(() => { if (state.screen === 'connect') actions.checkApproved(); }, C.CONNECT_POLL_MS);
}
function stopConnectTimers() { clearInterval(connectTick); clearInterval(connectPoll); }

/** 60초 미입력 → 처음 화면 (간편/직접 선택 화면과 입력 단계에서만) */
function resetIdle() {
  state.idleLeft = C.IDLE_LIMIT_SEC;
  const w = $('#idleWarn'); if (w) w.classList.remove('show');
}
idleTick = setInterval(() => {
  if (!['start', 'form', 'helper'].includes(state.screen) || state.busy) return;
  state.idleLeft -= 1;
  const w = $('#idleWarn');
  if (w) { w.classList.toggle('show', state.idleLeft <= C.IDLE_WARN_SEC); w.querySelector('span').textContent = `${state.idleLeft}초 후 처음 화면으로 돌아가요. 화면을 눌러 계속하세요.`; }
  if (state.idleLeft <= 0) { toast('입력이 없어 처음 화면으로 돌아왔어요.'); actions.toSide(); }
}, 1000);

function startDone() {
  state.doneLeft = C.DONE_SEC;
  render();
  doneTick = setInterval(() => {
    state.doneLeft -= 1;
    if (state.doneLeft <= 0) return actions.toSide();
    const el = $('#doneLeft'); if (el) el.textContent = state.doneLeft;
  }, 1000);
}
function stopDone() { clearInterval(doneTick); }

/* ===================== 6. 이벤트 연결 ===================== */
const screen = $('#screen');

// 버튼 클릭 (화면이 바뀌어도 동작하도록 #screen 한 곳에서 처리)
screen.addEventListener('click', e => {
  const el = e.target.closest('button');
  if (!el || el.disabled) return;
  const d = el.dataset, f = state.form;

  if (d.act === 'newCode') return actions.requestCode();
  if (d.act === 'goPin') { stopConnectTimers(); Object.assign(state.pin, { value: '', error: '' }); state.screen = 'pin'; return render(); }
  if (d.act === 'goConnect') { state.screen = 'connect'; return actions.requestCode(); }
  if (d.key) {
    const p = state.pin;
    p.error = '';
    if (d.key === 'back') p.value = p.value.slice(0, -1);
    else if (d.key === 'clear') p.value = '';
    else if (p.value.length < 4) p.value += d.key;
    render();
    if (p.value.length === 4) actions.submitPin();
    return;
  }
  if (d.side) return actions.chooseSide(d.side);
  if (d.act === 'openHelper') return actions.openHelper();
  if (d.hkey) return actions.helperKey(d.hkey);
  if (d.act === 'giveTicket') return actions.giveTicket();
  if (d.social) return actions.social(d.social);
  if (d.act === 'manual') return actions.manual();
  if (d.act === 'toSide') return actions.toSide();
  if (d.act === 'prev') return actions.prev();
  if (d.act === 'next') return actions.next();
  if (d.edit) return actions.edit(d.edit);

  if (d.act === 'clearName') { f.name = ''; return render(); }
  if (d.act === 'clearRel') { f.relationDetail = ''; return render(); }
  if (d.act === 'clearAff') { f.affiliation = ''; return render(); }
  if (d.relation) { f.relation = d.relation; if (d.relation !== '기타') f.relationDetail = ''; return render(); }
  if (d.aff !== undefined) { f.affiliation = d.aff; return render(); }
  if (d.amount) { f.amount = Number(d.amount); f.amountCustom = false; return render(); }
  if (d.act === 'customAmount') { f.amountCustom = true; f.amount = 0; return render(); }
  if (d.pay) { f.payMethod = d.pay; return render(); }
  if (d.meal !== undefined) { f.mealCount = Number(d.meal); return render(); }
});

// 글자 입력: 상태만 바꾸고 [다음] 버튼만 갱신
screen.addEventListener('input', e => {
  const f = state.form, t = e.target;
  if (t.id === 'fName') f.name = t.value;
  if (t.id === 'fRelDetail') f.relationDetail = t.value;
  if (t.id === 'fAff') { f.affiliation = t.value; document.querySelectorAll('.aff.on').forEach(b => b.classList.remove('on')); }
  if (t.id === 'fAmount') {
    const n = Number(t.value.replace(/[^\d]/g, '').slice(0, 9));
    f.amount = n; t.value = n ? won(n) : '';
    $('#pickedAmt').textContent = won(n);
  }
  if (t.id === 'eventCode') state.pin.eventCode = t.value;
  refreshNext();
});

// 키보드 Enter = 다음
screen.addEventListener('keydown', e => {
  if (e.key === 'Enter' && state.screen === 'form' && e.target.tagName === 'INPUT') { e.preventDefault(); actions.next(); }
});

// 아무 곳이나 터치하면: 입력 화면은 60초 다시 시작, 완료 화면은 5초 연장
document.addEventListener('pointerdown', () => {
  if (state.screen === 'done') {
    state.doneLeft += C.DONE_EXTEND_SEC;
    const el = $('#doneLeft'); if (el) el.textContent = state.doneLeft;
  } else resetIdle();
}, true);
document.addEventListener('keydown', resetIdle, true);

/* --- 태블릿 화면 크기에 맞춰 1024×768 무대를 확대·축소 --- */
let fitW = 0, fitH = 0;
function fitStage(force) {
  const w = document.documentElement.clientWidth || innerWidth;
  const h = document.documentElement.clientHeight || innerHeight;
  const typing = document.activeElement && document.activeElement.tagName === 'INPUT';
  // 키보드만 올라온 경우(폭은 그대로, 높이만 줄어듦)는 화면을 줄이지 않음. 회전 등은 그대로 반영
  if (typing && force !== true && w === fitW && h < fitH) return;
  fitW = w; fitH = h;
  const k = Math.min(w / 1024, h / 768);
  document.documentElement.style.setProperty('--k', k);
}
addEventListener('resize', () => fitStage());
addEventListener('orientationchange', () => setTimeout(() => fitStage(true), 300));   // 아이패드 회전 후 크기가 늦게 바뀌는 경우
addEventListener('pageshow', () => fitStage(true));
document.addEventListener('focusout', () => setTimeout(() => fitStage(true), 300));   // 키보드 내려간 뒤 다시 맞춤

/* ===================== 시작 ===================== */
fitStage();
if (C.MOCK) document.body.classList.add('mock');
// 새로고침해도 이미 연결된 태블릿이면 바로 측 선택 화면으로
Api.loadEvent()
  .then(r => { Object.assign(state, { event: r.event, sides: r.sides || [], affiliations: r.affiliations || [] }); if (C.MOCK) throw new Error('mock'); actions.toSide(); })
  .catch(() => { state.event = null; actions.requestCode(); });
