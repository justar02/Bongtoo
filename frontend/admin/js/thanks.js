/* =========================================================
   관리자 웹: 감사 문자
   - 받는 사람 : 카카오·네이버 간편 로그인으로 QR 접수 + "감사 문자 받기" 동의 + 연락처 있는 하객만
   - 문자 끝에 하객마다 다른 감사 카드 링크가 자동으로 붙어요 (thanks/index.html?t=...)
   - 감사 카드에서 결혼식 사진 공개 스위치 · 즉시 발송 · 예약 발송 · 발송 내역(예약 취소)
   admin.js 보다 먼저 불러와요. (store, S 는 admin.js 것을 실행할 때 씀)

   파일 구성: 1. 상태 → 2. 화면 그리기 → 3. 동작 → 4. 이벤트 연결
   ========================================================= */

/* ===================== 1. 상태 ===================== */
const thanksStore = createStore({
  eventId: null,
  data: null,            // 서버 overview (null = 아직 안 불러옴)
  tab: 'all',            // all | KAKAO | NAVER | SENT
  selected: [],          // 고른 하객 번호(guestId)
  showAll: false,        // 목록 7명까지만 → "N명 더 보기"
  tone: 'polite',        // polite | warm | short
  text: '',
  edited: false,         // 문구를 직접 고쳤는지 (톤 버튼 누를 때 확인)
  reserve: false,
  reserveAt: '',
  sending: false,
  polishing: false,
  history: null,         // 발송 내역 (null = 닫힘)
});
const T = () => thanksStore.get();
const TH_PAGE = 7;
const PROVIDER = { KAKAO: '카카오', NAVER: '네이버' };

/** "김신랑♥이신부 결혼식" → "김신랑·이신부" (서명용) */
function thanksSign() {
  const title = S().event?.title || '';
  const sign = title.replace(/\s*(결혼식|장례식|웨딩|wedding)\s*$/i, '').replace(/\s*[♥♡❤]\s*/g, '·').trim();
  return sign || '저희';
}
function thanksTemplates() {
  const sign = thanksSign();
  return isWedding() ? {
    polite: `{이름} 님, 바쁘신 중에도 저희 결혼식에 와 주셔서 진심으로 감사드립니다. 보내 주신 따뜻한 마음 오래 간직하며 행복하게 살겠습니다.\n- ${sign} 드림`,
    warm: `{이름} 님! 저희 결혼식에 함께해 주셔서 정말 고마워요. 덕분에 평생 잊지 못할 하루가 되었어요. 서로 아끼며 예쁘게 잘 살게요.\n- ${sign} 드림`,
    short: `{이름} 님, 결혼식에 와 주셔서 감사합니다. 행복하게 잘 살겠습니다.\n- ${sign} 드림`,
  } : {
    polite: `{이름} 님, 바쁘신 중에도 찾아와 위로해 주셔서 진심으로 감사드립니다. 보내 주신 마음 잊지 않겠습니다.\n- 유족 일동 드림`,
    warm: `{이름} 님, 먼 길 와 주시고 함께 슬퍼해 주셔서 큰 힘이 되었습니다. 깊이 감사드립니다.\n- 유족 일동 드림`,
    short: `{이름} 님, 조문해 주셔서 감사합니다.\n- 유족 일동 드림`,
  };
}
/** 예약 기본값: 내일 오전 10시 (datetime-local 형식) */
function defaultReserveAt() {
  const d = new Date(); d.setDate(d.getDate() + 1); d.setHours(10, 0, 0, 0);
  const p = n => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
}
const fmtShort = v => { const t = String(v || ''); return t.length >= 16 ? `${Number(t.slice(5, 7))}/${Number(t.slice(8, 10))} ${t.slice(11, 16)}` : t; };
const fmtReserve = v => { if (!v) return ''; const d = new Date(v); return `${d.getMonth() + 1}월 ${d.getDate()}일 (${'일월화수목금토'[d.getDay()]}) ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; };

/* ===================== 2. 화면 그리기 ===================== */
function thanksSkeleton() {
  return `
  <div class="head"><div><h1>감사 문자</h1>
      <p>카카오·네이버 <b class="th-strong">간편 로그인으로 접수한 하객에게만</b> 보낼 수 있어요. 직접 입력·태블릿 접수 하객은 연락 동의가 없어 목록에 나오지 않아요.</p></div>
    <div class="acts">
      <button class="btn btn-line" data-act="thanks-refresh"><img class="ic ic-sm" src="${img('refresh')}" alt="">새로고침</button>
      <button class="btn btn-line" data-act="thanks-history">발송 내역 보기</button>
    </div></div>
  <div class="kpis th-kpis" id="thKpis"></div>
  <div class="th-grid">
    <section class="box" aria-label="받는 사람">
      <div class="box-title th-title"><span>받는 사람</span><span class="ch-chips" id="thTabs"></span></div>
      <label class="th-all" id="thAllWrap"><input type="checkbox" id="thAll"><span>안 보낸 하객 전체 선택</span></label>
      <div id="thTable"></div>
      <p class="th-note" id="thNote"></p>
    </section>
    <section class="box th-compose" aria-label="문자 내용">
      <div class="box-title"><span>문자 내용</span></div>
      <div class="th-mode" id="thMode"></div>
      <label class="th-switch-row"><div><b>감사 카드에서 결혼식 사진 공개</b><small id="thPhotoSub"></small></div>
        <input type="checkbox" role="switch" class="th-switch" id="thPhoto"></label>
      <div class="th-label-row"><span class="th-label">문구</span>
        <span class="th-tones" id="thTones"></span></div>
      <label for="thText" class="sr-only">감사 문자 문구</label>
      <textarea id="thText" class="th-text" maxlength="1000"></textarea>
      <div class="th-vars">
        <span class="muted">넣을 수 있는 값</span>
        <button type="button" class="th-var" data-act="thanks-var" data-value="{이름}">{이름}</button>
        <button type="button" class="th-var" data-act="thanks-var" data-value="{측}">{측}</button>
        <span class="th-sp"></span>
        <span id="thPolishWrap"></span>
      </div>
      <div class="th-count" id="thCount"></div>
      <div class="th-label" id="thPrevTitle">미리 보기</div>
      <div class="th-preview" id="thPreview"></div>
      <div class="th-foot">
        <label class="th-reserve"><input type="checkbox" id="thReserve"><b>예약 발송</b>
          <input type="datetime-local" id="thReserveAt" class="th-dt"></label>
        <span class="th-sp"></span>
        <button class="btn btn-primary th-send" id="thSend" data-act="thanks-send"></button>
      </div>
    </section>
  </div>
  <div id="thHistory"></div>`;
}

/** 지금 탭 기준 목록 */
function thanksRows(d, tab) {
  return d.guests.filter(g => tab === 'all' ? true : tab === 'SENT' ? g.status !== 'READY' : g.provider === tab);
}

function updateThanks() {
  if (!$('#thKpis')) return;
  const t = T(), d = t.data;
  if (!d) {
    $('#thTable').innerHTML = '<p class="muted" style="padding:30px;text-align:center">하객을 불러오는 중이에요…</p>';
    return;
  }
  const sel = new Set(t.selected);
  const ready = d.guests.filter(g => g.status === 'READY');
  const done = d.guests.length - ready.length;
  const kakao = d.guests.filter(g => g.provider === 'KAKAO').length;
  const naver = d.guests.length - kakao;

  // 요약 카드
  const card = (title, val, unit, sub, color) => `<div class="box kpi"><div class="t">${title}</div>
    <div class="v" style="color:${color}">${val}<small>${unit}</small></div><div class="s">${sub}</div></div>`;
  $('#thKpis').innerHTML =
      card('보낼 수 있는 하객', won(d.guests.length), '명', `카카오 ${kakao}명 · 네이버 ${naver}명`, 'var(--primary)')
    + card('이번에 보낼 하객', won(sel.size), '명 선택', `이미 보낸·예약 ${done}명 · 선택 안 함 ${ready.length - sel.size}명`, '#1E7A4E')
    + card('보낼 수 없는 하객', won(d.notEligible), '명',
        `직접 입력·태블릿 접수${d.socialNoAgree > 0 ? ` · 간편 로그인했지만 동의 안 함 ${d.socialNoAgree}명` : ''}`, '#8A6205');

  // 탭
  const counts = { all: d.guests.length, KAKAO: kakao, NAVER: naver, SENT: done };
  $('#thTabs').innerHTML = [['all', '전체'], ['KAKAO', '카카오'], ['NAVER', '네이버'], ['SENT', '보냄·예약']]
    .map(([k, label]) => `<button class="${t.tab === k ? 'on' : ''}" data-act="thanks-tab" data-value="${k}">${label} <small>${counts[k]}</small></button>`).join('');

  // 전체 선택
  const all = $('#thAll');
  all.checked = ready.length > 0 && ready.every(g => sel.has(g.guestId));
  all.indeterminate = !all.checked && ready.some(g => sel.has(g.guestId));
  all.disabled = !ready.length;

  // 표
  const rows = thanksRows(d, t.tab);
  const shown = t.showAll ? rows : rows.slice(0, TH_PAGE);
  const status = g => g.status === 'SENT' ? `<span class="badge b-open">보냄 · ${fmtShort(g.sentAt)}</span>`
    : g.status === 'RESERVED' ? `<span class="badge b-wait">예약 · ${fmtShort(g.scheduledAt)}</span>`
    : sel.has(g.guestId) ? '<span class="badge b-ready">보낼 예정</span>' : '<span class="badge b-closed">선택 안 함</span>';
  $('#thTable').innerHTML = !d.guests.length
    ? `<div class="th-empty"><b>아직 감사 문자를 받을 수 있는 하객이 없어요</b>
        <span>하객이 QR 접수 화면에서 카카오·네이버로 로그인하고 "감사 문자 받기"에 동의하면 여기에 나와요.</span></div>`
    : !rows.length ? '<p class="muted" style="padding:30px;text-align:center">이 탭에 해당하는 하객이 없어요</p>'
    : `<table class="tbl th-tbl"><thead><tr><th><span class="sr-only">선택</span></th><th>로그인</th><th>이름</th><th>측</th><th>관계</th><th>연락처</th><th>상태</th></tr></thead><tbody>
      ${shown.map(g => `<tr class="${g.status !== 'READY' ? 'th-done' : 'click'}" ${g.status === 'READY' ? `data-act="thanks-pick" data-value="${g.guestId}"` : ''}>
        <td><input type="checkbox" ${sel.has(g.guestId) ? 'checked' : ''} ${g.status !== 'READY' ? 'disabled' : ''} aria-label="${esc(g.name)} 선택" tabindex="-1"></td>
        <td><span class="badge th-${g.provider}">${PROVIDER[g.provider] || g.provider}</span></td>
        <td class="strong">${esc(g.name)}</td><td>${esc(g.side)}</td><td>${esc(g.relation)}</td>
        <td class="muted num">${esc(g.phone)}</td><td>${status(g)}</td></tr>`).join('')}</tbody></table>
      ${rows.length > TH_PAGE ? `<button class="th-more" data-act="thanks-more">${t.showAll ? '접기' : `${rows.length - TH_PAGE}명 더 보기`}</button>` : ''}`;
  $('#thNote').textContent = d.notEligible > 0
    ? `간편 로그인으로 감사 문자에 동의하지 않은 하객 ${d.notEligible}명은 연락 동의가 없어 이 목록에 나오지 않아요. 이 하객들은 하객 목록에서 확인할 수 있어요.`
    : '간편 로그인 + 감사 문자에 동의한 하객만 이 목록에 나와요.';

  // 보내는 방법 · 사진 공개
  $('#thMode').innerHTML = `<span class="th-mode-ic">✉</span><div><b>문자 + 감사 카드 링크</b><small>문자 끝에 하객마다 다른 감사 카드 링크가 자동으로 붙어요</small></div>
    <span class="badge ${d.mode === 'SMS' ? 'b-open' : 'b-wait'}">${d.mode === 'SMS' ? '실제 발송' : '테스트 모드'}</span>`;
  $('#thMode').title = d.modeLabel || '';
  $('#thPhoto').checked = !!d.photoPublic;
  $('#thPhotoSub').textContent = `켜면 카드에 사진 보기 · ZIP 받기 버튼이 나와요 (사진 ${won(d.photoCount || 0)}장)`;

  // 문구
  $('#thTones').innerHTML = [['polite', '정중하게'], ['warm', '다정하게'], ['short', '짧게']]
    .map(([k, label]) => `<button type="button" class="th-tone ${t.tone === k ? 'on' : ''}" data-act="thanks-tone" data-value="${k}">${label}</button>`).join('');
  const ta = $('#thText');
  if (ta.value !== t.text) ta.value = t.text;
  $('#thPolishWrap').innerHTML = d.aiEnabled
    ? `<button type="button" class="th-polish" data-act="thanks-polish" ${t.polishing ? 'disabled' : ''}><img src="${img('bongbot-face')}" alt="">${t.polishing ? '다듬는 중…' : '봉봇에게 다듬기'}</button>`
    : '';
  $('#thCount').textContent = `${won(t.text.length)} / 1,000자 · 링크는 자동`;

  // 미리 보기: 고른 첫 하객 (없으면 목록 첫 하객)
  const first = d.guests.find(g => sel.has(g.guestId)) || d.guests[0] || { name: '홍길동', side: '신랑측' };
  $('#thPrevTitle').textContent = `미리 보기 · ${first.name} 님이 받는 문자`;
  const body = t.text.replaceAll('{이름}', first.name).replaceAll('{측}', first.side || '').trim();
  $('#thPreview').innerHTML = `<div class="th-bubble"><b>[${esc(d.eventTitle)}] 감사 인사</b>${esc(body).replace(/\n/g, '<br>')}
    <br><br>▶ 감사 카드 · 결혼식 사진 보기<br><span class="th-link">${esc(d.cardBase || location.origin)}/thanks/index.html?t=…</span></div>`;

  // 예약 · 보내기
  $('#thReserve').checked = t.reserve;
  const dt = $('#thReserveAt');
  dt.disabled = !t.reserve;
  if (dt.value !== t.reserveAt) dt.value = t.reserveAt;
  const btn = $('#thSend');
  btn.disabled = t.sending || !sel.size || !t.text.trim();
  btn.textContent = t.sending ? '보내는 중…' : !sel.size ? '받는 사람을 골라 주세요'
    : t.reserve ? `선택한 ${sel.size}명 예약하기` : `선택한 ${sel.size}명에게 보내기`;

  // 발송 내역
  $('#thHistory').innerHTML = t.history === null ? '' : `<section class="box th-history" aria-label="발송 내역">
    <div class="box-title"><span>발송 내역<small>최근 300건</small></span><button class="link" data-act="thanks-history-close">닫기 ×</button></div>
    ${!t.history.length ? '<p class="muted" style="padding:20px;text-align:center">아직 보낸 감사 문자가 없어요</p>'
      : `<table class="tbl"><thead><tr><th>접수 번호</th><th>이름</th><th>연락처</th><th>상태</th><th>보낸·예약 시각</th><th>내용</th><th></th></tr></thead><tbody>
      ${t.history.map(h => `<tr><td class="no">${receiptLabel(h.receiptNo, 4)}</td><td class="strong">${esc(h.name)}</td><td class="muted num">${esc(h.phone)}</td>
        <td>${{ SENT: '<span class="badge b-open">보냄</span>', TEST: '<span class="badge b-ready">테스트 발송</span>', RESERVED: '<span class="badge b-wait">예약</span>',
                FAILED: `<span class="badge th-fail" title="${esc(h.error || '')}">실패</span>`, CANCELED: '<span class="badge b-closed">예약 취소</span>' }[h.status] || esc(h.status)}</td>
        <td class="num">${esc(h.status === 'RESERVED' ? h.scheduledAt : h.sentAt || h.createdAt)}</td>
        <td class="th-msg" title="${esc(h.text)}">${esc(h.text.split('\n')[1] || h.text)}</td>
        <td>${h.status === 'RESERVED' ? `<button class="btn btn-danger btn-sm" data-act="thanks-cancel" data-value="${h.msgId}">예약 취소</button>` : ''}</td></tr>`).join('')}
      </tbody></table>`}</section>`;
}

/* ===================== 3. 동작 ===================== */
const thanksActions = {
  async load(silent = true) {
    const eventId = S().eventId;
    if (!eventId) return;
    const first = T().eventId !== eventId;
    if (first) thanksStore.set({ eventId, data: null, selected: [], tab: 'all', showAll: false, history: null,
      tone: 'polite', text: thanksTemplates().polite, edited: false, reserve: false, reserveAt: defaultReserveAt() });
    try {
      const data = await ThanksApi.overview(eventId);
      const ready = new Set(data.guests.filter(g => g.status === 'READY').map(g => g.guestId));
      // 처음엔 안 보낸 하객 전부 선택 · 새로고침 땐 선택 유지 (이미 보낸 하객은 빠짐)
      const selected = first || !T().data ? [...ready] : T().selected.filter(id => ready.has(id));
      thanksStore.set({ data, selected });
      if (T().history !== null) thanksActions.openHistory();
      if (!silent) toast('새로고침했어요');
    } catch (e) {
      toast(e.status === 500 ? '감사 문자 정보를 불러오지 못했어요 (서버 오류). 서버 로그(app.log)를 확인해 주세요.' : e.message, true);
      thanksStore.set({ data: { guests: [], notEligible: 0, socialNoAgree: 0, mode: 'TEST', eventTitle: S().event?.title || '', photoCount: 0 } });
    }
  },
  setTab(tab) { thanksStore.set({ tab, showAll: false }); },
  toggle(guestId) {
    const sel = new Set(T().selected);
    sel.has(guestId) ? sel.delete(guestId) : sel.add(guestId);
    thanksStore.set({ selected: [...sel] });
  },
  toggleAll(on) {
    const ready = T().data.guests.filter(g => g.status === 'READY').map(g => g.guestId);
    thanksStore.set({ selected: on ? ready : [] });
  },
  setTone(tone) {
    if (T().edited && !confirm('직접 고친 문구가 있어요. 이 문구로 바꿀까요?')) return;
    thanksStore.set({ tone, text: thanksTemplates()[tone], edited: false });
  },
  insertVar(v) {
    const ta = $('#thText');
    const s = ta.selectionStart ?? ta.value.length, e = ta.selectionEnd ?? s;
    const text = ta.value.slice(0, s) + v + ta.value.slice(e);
    thanksStore.set({ text, edited: true });
    ta.focus(); ta.setSelectionRange(s + v.length, s + v.length);
  },
  async polish() {
    const t = T();
    if (!t.text.trim()) return toast('다듬을 문구를 먼저 써 주세요', true);
    thanksStore.set({ polishing: true });
    try {
      const { text } = await ThanksApi.polish(S().eventId, t.text, t.tone);
      thanksStore.set({ text, edited: true });
      toast('봉봇이 문구를 다듬었어요. 확인하고 보내 주세요');
    } catch (e) { toast(e.message, true); }
    thanksStore.set({ polishing: false });
  },
  async setPhotoPublic(on) {
    try {
      await ThanksApi.setPhotoPublic(S().eventId, on);
      thanksStore.set(s => ({ data: { ...s.data, photoPublic: on } }));
      toast(on ? '감사 카드에서 결혼식 사진을 볼 수 있어요' : '감사 카드에서 사진을 숨겼어요');
    } catch (e) { toast(e.message, true); updateThanks(); }
  },
  async send() {
    const t = T(), d = t.data;
    const n = t.selected.length;
    if (!n || !t.text.trim() || t.sending) return;
    if (t.reserve) {
      if (!t.reserveAt) return toast('예약 시각을 골라 주세요', true);
      if (new Date(t.reserveAt) < new Date(Date.now() + 5 * 60000)) return toast('예약 시각은 지금부터 5분 뒤 이후로 골라 주세요', true);
    }
    const when = t.reserve ? `${fmtReserve(t.reserveAt)}에 ` : '지금 바로 ';
    const testNote = d.mode === 'SMS' ? '' : '\n\n※ 지금은 테스트 모드라 실제 문자는 가지 않고 발송 기록만 남아요.';
    if (!confirm(`선택한 ${n}명에게 ${when}감사 문자를 보낼까요?\n한 번 보낸 하객에게는 다시 보낼 수 없어요.${testNote}`)) return;
    thanksStore.set({ sending: true });
    try {
      const r = await ThanksApi.send(S().eventId, { guestIds: t.selected, text: t.text, scheduledAt: t.reserve ? t.reserveAt : null });
      const msg = r.reserved ? `${r.reserved}명 예약했어요 · ${fmtReserve(t.reserveAt)}에 보내요`
        : `${r.sent}명에게 보냈어요${r.failed ? ` · 실패 ${r.failed}명 (발송 내역에서 확인)` : ''}${r.test ? ' (테스트 모드 · 실제 문자는 안 감)' : ''}`;
      toast(msg, !!r.failed);
      thanksStore.set({ selected: [] });
      await thanksActions.load();
    } catch (e) { toast(e.message, true); }
    thanksStore.set({ sending: false });
  },
  async openHistory() {
    try {
      const history = await ThanksApi.history(S().eventId);
      thanksStore.set({ history });
      if (!openHistoryScrolled) { openHistoryScrolled = true; setTimeout(() => $('#thHistory')?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 50); }
    } catch (e) { toast(e.message, true); }
  },
  closeHistory() { openHistoryScrolled = false; thanksStore.set({ history: null }); },
  async cancel(msgId) {
    if (!confirm('이 예약을 취소할까요? 취소하면 이 하객에게 다시 보낼 수 있어요.')) return;
    try {
      await ThanksApi.cancel(S().eventId, [msgId]);
      toast('예약을 취소했어요');
      await thanksActions.load();
      await thanksActions.openHistory();
    } catch (e) { toast(e.message, true); }
  },
};
let openHistoryScrolled = false;

/* ===================== 4. 이벤트 연결 ===================== */
thanksStore.subscribe(() => { if (S().view === 'thanks') updateThanks(); });
on($('#content'), 'change', '#thAll', (e, el) => thanksActions.toggleAll(el.checked));
on($('#content'), 'change', '#thPhoto', (e, el) => thanksActions.setPhotoPublic(el.checked));
on($('#content'), 'change', '#thReserve', (e, el) => thanksStore.set({ reserve: el.checked }));
on($('#content'), 'change', '#thReserveAt', (e, el) => thanksStore.set({ reserveAt: el.value }));
on($('#content'), 'input', '#thText', (e, el) => thanksStore.set({ text: el.value, edited: true }));
