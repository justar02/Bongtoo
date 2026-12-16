/* =========================================================
   관리자 웹: 대시보드 · 하객 목록 · 상세/금액 정정 · 봉투 대조 · 식권 수령 현황 · 수동 추가 · 행사 설정
   주소: admin/index.html  (로그인 필요 — 안 돼 있으면 login.html로 이동)
         index.html?new=1 → 새 행사 만들기 창 열기

   파일 구성
     1. 상태(state)       : 화면에 필요한 값은 전부 store 안에만 둬요
     2. 화면 그리기(render): 화면별 뼈대는 한 번만 만들고, 바뀌는 부분만 다시 그려요
                            (입력 중인 칸이 지워지지 않게)
     3. 동작(actions)     : 서버 호출 + state 변경 (services.js 사용)
     4. 창(drawer/modal)  : 상세·정정 서랍, 수동 추가 창, 새 행사 창
     5. 이벤트 연결(events): data-act → actions
   ========================================================= */

/* ===================== 1. 상태 ===================== */
const store = createStore({
  me: null,              // { loginId, name }
  events: [],            // 내 행사 목록
  eventId: null,
  event: null,           // 행사 상세 (EventService.detail 의 event)
  sides: [],
  view: 'dashboard',     // dashboard | guests | verify | tickets | photos | thanks | settings
  stats: null,           // { total, bySide, byChannel, ticket }
  guests: [],            // 하객 전체 (목록 화면에서 걸러 보기)
  filters: { q: '', channel: '', side: '', relation: '', pay: '', verified: '' },
  page: 1,
  verify: { no: '', guest: null, error: '', tab: 'all' },
  unverified: [],
  tickets: { tab: 'waiting', q: '' },   // 식권 화면: waiting(미수령) | issued(수령 완료), 검색어
  ticketBusy: null,      // 지급 중인 접수 번호 (버튼 두 번 눌림 방지)
  lastRefresh: null,
});
const S = () => store.get();
const PAGE_SIZE = 12;
const CH_COLOR = { QR_WEB: '#12A38A', KIOSK: '#4466EE', ADMIN: '#B3B8C8' };
const QUICK = [50000, 70000, 100000, 150000, 200000, 300000, 500000];
const isWedding = () => S().event?.eventType === 'WEDDING';
const sideLabel = id => (S().sides.find(s => s.sideId === Number(id)) || {}).label || '';
let refreshTimer = null;

/* ===================== 2. 화면 그리기 ===================== */
const PANEL_TITLE = {
  dashboard: '오늘의<br>접수 현황이에요.',
  guests: '하객을<br>찾고 관리하세요.',
  verify: '봉투 번호로<br>바로 대조해요.',
  tickets: '식권 수령을<br>한눈에 확인해요.',
  photos: '결혼식 사진을<br>모아 보고 받아요.',
  thanks: '감사 인사를<br>한 번에 보내요.',
  settings: '행사 준비를<br>한곳에서 끝내요.',
};

function render(s) {
  renderRail(s);
  renderPanel(s);
  renderTopbar(s);
  const content = $('#content');
  if (!s.event) { content.innerHTML = `<div class="box" style="text-align:center;padding:60px">행사를 불러오는 중이에요…</div>`; content.dataset.view = ''; return; }
  // 화면이 바뀌었을 때만 뼈대를 새로 만듦
  const key = `${s.view}:${s.eventId}`;
  if (content.dataset.view !== key) {
    content.dataset.view = key;
    content.innerHTML = { dashboard: dashboardSkeleton, guests: guestsSkeleton, verify: verifySkeleton, tickets: ticketsSkeleton, photos: photosSkeleton, thanks: thanksSkeleton, settings: settingsSkeleton }[s.view](s);
  }
  ({ dashboard: updateDashboard, guests: updateGuests, verify: updateVerify, tickets: updateTickets, photos: updatePhotos, thanks: updateThanks, settings: updateSettings })[s.view](s);
}

function renderRail(s) {
  $$('.rail [data-view]').forEach(b => {
    const on = b.dataset.view === s.view;
    b.classList.toggle('on', on);
    const ic = b.querySelector('img');
    ic.src = img(`nav-${ic.dataset.ic}${on ? '-on' : ''}`);
  });
}

function renderPanel(s) {
  $('#panelTitle').innerHTML = PANEL_TITLE[s.view];
  const e = s.event;
  if (!e) return;
  $('#evType').textContent = e.eventType === 'WEDDING' ? '결혼식 · WEDDING' : '장례식 · FUNERAL';
  $('#evTitle').textContent = e.title;
  $('#evAt').textContent = fmtEventAt(e.eventAt);
  $('#evPlace').textContent = e.venueName;
  $('#evSides').textContent = s.sides.map(x => x.label).join(' · ');
  const sel = $('#evSelect');
  const isAdmin = s.me?.role === 'ADMIN';   // 운영자는 모든 행사 → 누구 행사인지 같이 표시
  const opts = s.events.map(ev => `<option value="${ev.eventId}" ${ev.eventId === s.eventId ? 'selected' : ''}>${esc(ev.title)}${isAdmin && ev.ownerName ? ' · ' + esc(ev.ownerName) : ''}</option>`).join('')
    + `<option value="new">+ 새 행사 만들기</option>`;
  if (sel.innerHTML !== opts) sel.innerHTML = opts;

  const unv = s.stats?.total?.unverifiedCount ?? null;
  const st = e.status;
  const steps = [
    ['행사 준비', '측 설정 · 입장 PIN · QR 배너 출력', 'done'],
    ['접수 진행', 'QR 웹 · 태블릿 · 식권 지급', st === 'OPEN' ? 'now' : st === 'CLOSED' ? 'done' : ''],
    ['봉투 대조', '접수 번호 입력 → 금액 확인 → 체크', st === 'CLOSED' ? (unv === 0 ? 'done' : 'now') : ''],
    ['정산 마감', '측별 CSV 다운로드 · 접수 종료', st === 'CLOSED' && unv === 0 ? 'done' : ''],
    ['감사 인사', '간편 로그인 하객에게 감사 문자', st === 'CLOSED' && unv === 0 ? 'now' : ''],
  ];
  $('#flow').innerHTML = steps.map(([t, d, c], i) => `<div class="st ${c}"><b>0${i + 1}</b>
    <h4>${t}${c === 'done' ? '<span class="badge b-open">완료</span>' : c === 'now' ? '<span class="badge b-ready">진행 중</span>' : ''}</h4><small>${d}</small></div>`).join('');
  $('#refreshTxt').textContent = `30초마다 자동 새로고침${s.lastRefresh ? ' · ' + s.lastRefresh + ' 갱신' : ''}`;
}

function renderTopbar(s) {
  const e = s.event;
  const who = s.me ? (s.me.name || s.me.loginId) : '';
  $('#userName').innerHTML = who ? `${esc(who)} 님${s.me.role === 'ADMIN' ? '<span class="role-badge">운영자</span>' : ''}` : '';
  $('#avatar').textContent = who ? who[0].toUpperCase() : '?';
  if (!e) return;
  const when = fmtEventAt(e.eventAt).replace(/^(\d{4})\.(\d{2})\.(\d{2})/, (m, y, mo, d) => `${Number(mo)}월 ${Number(d)}일`);
  $('#notice').innerHTML = s.view === 'verify'
    ? '<b>행사 후 정산 단계</b> · 실물 봉투와 계좌 입금 내역을 DB 금액과 1:1로 맞춰 보세요.'
    : `${isWedding() ? '예식' : '발인'} <b>${esc(when)}</b> · 하객 화면과 태블릿에는 금액·연락처가 표시되지 않습니다.`;
  const chip = $('#statusChip');
  chip.className = 'status ' + e.status;
  chip.textContent = { READY: '접수 전 READY', OPEN: '접수 중 OPEN', CLOSED: '접수 종료 CLOSED' }[e.status];
}

/* ---------- 대시보드 ---------- */
function dashboardSkeleton() {
  return `
  <div class="head"><div><h1>대시보드</h1><p>실시간 접수 현황 · 측별 · 경로별 · 식권</p></div>
    <div class="acts">
      <button class="btn btn-line" data-act="refresh"><img class="ic ic-sm" src="${img('refresh')}" alt="">새로고침</button>
      <button class="btn btn-line" data-act="open-add"><img class="ic ic-sm" src="${img('plus')}" alt="">수동 추가</button>
      <button class="btn btn-primary" data-act="csv"><img class="ic ic-sm" src="${img('download-white')}" alt="">CSV 다운로드</button>
    </div></div>
  <div class="kpis" id="kpis"></div>
  <div class="grid-2">
    <div class="box"><div class="box-title"><span>측별 현황<small id="sideSub"></small></span><button class="link" data-act="view" data-value="guests">하객 목록 ›</button></div><div class="sides" id="sidesBox"></div></div>
    <div class="box"><div class="box-title"><span>접수 경로별<small>POS처럼 한 장부에서, 경로로 나눠 조회</small></span></div><div id="chBox"></div></div>
  </div>
  <div class="grid-73">
    <div class="box"><div class="box-title"><span>최근 접수<small>접수 번호 순</small></span><button class="link" data-act="view" data-value="guests">전체 보기 ›</button></div><div id="recentBox"></div></div>
    <div class="box"><div class="box-title"><span>전달 방식</span></div><div id="donutBox"></div></div>
  </div>`;
}

function updateDashboard(s) {
  const st = s.stats;
  if (!st) return;
  const t = st.total, tk = st.ticket;
  const sideSub = st.bySide.map(x => `${x.side} ${x.guestCount}`).join(' · ');
  const verified = t.guestCount - t.unverifiedCount;
  const kpi = (title, val, unit, sub, icon, iconBg, bar, barColor) => `<div class="box kpi">
    <div class="t">${title}</div><div class="i" style="background:${iconBg}"><img src="${img(icon)}" alt=""></div>
    <div class="v num">${val}<small>${unit}</small></div><div class="s">${sub}</div>
    ${bar != null ? `<div class="bar"><i style="width:${bar}%;background:${barColor}"></i></div>` : ''}</div>`;
  $('#kpis').innerHTML =
    kpi('총 하객', won(t.guestCount), '명', sideSub, 'users-gray', '#EEF2FF')
    + kpi('총 금액', won(t.totalAmount), '원', `현장 봉투 ${t.cashCount}건 · 계좌이체 ${t.transferCount}건`, 'wallet-teal', '#E2F6F1')
    + kpi('식권 지급', `${won(tk.issued)}<small style="font-size:16px;color:var(--gray)"> / ${won(tk.totalMeals)}</small>`, '장',
      `미수령 ${tk.notIssued}장`, 'ticket-green-lg', '#E4F7EE', tk.totalMeals ? tk.issued / tk.totalMeals * 100 : 0, '#1E9E62')
    + kpi('봉투 미대조', won(t.unverifiedCount), '건', `대조 완료 ${verified} / ${t.guestCount}`, 'mail-check-gold', '#FFF6DC',
      t.guestCount ? verified / t.guestCount * 100 : 0, '#E8B520');

  $('#sideSub').textContent = `${isWedding() ? '결혼식' : '장례식'} · ${st.bySide.length}개 측`;
  const sumAll = st.bySide.reduce((a, x) => a + Number(x.totalAmount), 0) || 1;
  $('#sidesBox').innerHTML = st.bySide.map((x, i) => {
    const side = s.sides.find(sd => sd.label === x.side);
    const pct = (Number(x.totalAmount) / sumAll * 100).toFixed(1);
    return `<div class="side-box ${i % 2 ? 'bride' : ''}">
      <div class="top"><span>${esc(x.side)}</span><a href="${GuestService.csvUrl(s.eventId, side?.sideId)}">CSV ↓</a></div>
      <div class="amt num">${won(x.totalAmount)}<small> 원</small></div>
      <div class="meta"><b>하객 ${x.guestCount}명</b>이체 ${x.transferCount}</div>
      <div class="ratio"><span>전체 금액 비중</span><span>${pct}%</span></div>
      <div class="ratio-bar"><i style="width:${pct}%"></i></div></div>`;
  }).join('');

  const total = st.byChannel.reduce((a, x) => a + Number(x.guestCount), 0) || 1;
  const order = ['QR_WEB', 'KIOSK', 'ADMIN'];
  const ch = order.map(k => st.byChannel.find(x => x.entryChannel === k) || { entryChannel: k, guestCount: 0, totalAmount: 0 });
  $('#chBox').innerHTML = `
    <div class="stack-bar">${ch.map(x => `<i style="width:${x.guestCount / total * 100}%;background:${CH_COLOR[x.entryChannel]}"></i>`).join('')}</div>
    <div class="legend">${ch.map(x => `${CHANNEL[x.entryChannel]} ${(x.guestCount / total * 100).toFixed(1)}%`).join(' · ')}</div>
    ${ch.map(x => `<div class="ch-row"><span class="badge ${CHANNEL_BADGE[x.entryChannel]}">${CHANNEL[x.entryChannel]}</span>
      <div class="track"><i style="width:${x.guestCount / total * 100}%;background:${CH_COLOR[x.entryChannel]}"></i></div>
      <span class="n">${x.guestCount}명</span><span class="m num">${won(x.totalAmount)}원</span></div>`).join('')}
    <div class="legend" style="margin-top:8px">번호대 · 태블릿·관리자 #0001~ / QR #5001~</div>`;

  const recent = [...s.guests].sort((a, b) => b.receiptNo - a.receiptNo).slice(0, 6);
  $('#recentBox').innerHTML = guestTable(recent, { compact: true });

  const cash = Number(t.cashCount), tr = Number(t.transferCount), all = cash + tr || 1;
  const pct = Math.round(cash / all * 100);
  $('#donutBox').innerHTML = `<div class="donut-wrap">
    <div class="donut" style="background:conic-gradient(#4466EE 0 ${pct}%, #F3C537 0)"><div class="hole"><div><b>${pct}%</b><small>현장 봉투</small></div></div></div>
    <div><div class="lg-item"><i style="background:#4466EE"></i><div><small class="muted">현장 봉투</small><b>${cash} 건</b></div></div>
      <div class="lg-item"><i style="background:#F3C537"></i><div><small class="muted">계좌이체 완료</small><b>${tr} 건</b></div></div></div></div>
    ${tr ? `<div class="warn-box"><img class="ic ic-sm" src="${img('info-gold')}" alt="">계좌이체 ${tr}건은 입금 내역과 대조가 필요해요</div>` : ''}`;
}

/* ---------- 하객 표 (대시보드·목록 공통) ---------- */
function guestTable(rows, { compact = false } = {}) {
  if (!rows.length) return `<p class="muted" style="padding:30px;text-align:center">조건에 맞는 하객이 없어요</p>`;
  return `<table class="tbl"><thead><tr>
    <th>접수 번호</th><th>경로</th><th>이름</th>${compact ? '' : '<th>측</th><th>관계</th>'}<th>소속</th>
    <th class="r">금액</th><th>전달 방식</th><th>식사</th>${compact ? '' : '<th>봉투 확인</th>'}</tr></thead><tbody>
    ${rows.map(g => `<tr class="click" data-act="detail" data-value="${g.receiptNo}">
      <td class="no">${receiptLabel(g.receiptNo, 4)}</td>
      <td><span class="badge ${CHANNEL_BADGE[g.entryChannel]}">${CHANNEL[g.entryChannel]}</span></td>
      <td class="strong">${esc(g.name)}${compact ? `<span class="side-s">${esc(g.side)}</span>` : ''}</td>
      ${compact ? '' : `<td>${esc(g.side)}</td><td>${esc(g.relation)}</td>`}
      <td>${esc(g.affiliation)}</td>
      <td class="r strong num">${won(g.amount)}원</td>
      <td><span class="badge ${g.payMethod === 'TRANSFER' ? 'b-transfer' : 'b-cash'}">${PAY[g.payMethod]}</span></td>
      <td>${g.mealCount ? `${g.mealCount}명` : '<span class="muted">-</span>'}</td>
      ${compact ? '' : `<td><button class="vchk ${isOn(g.verified) ? 'on' : ''}" data-act="toggle-verify" data-value="${g.receiptNo}" title="봉투 대조"></button></td>`}
    </tr>`).join('')}</tbody></table>`;
}

/* ---------- 식권 수령 현황 (미수령 · 수령 완료) ----------
   하객 목록(GuestService.list)의 mealCount · ticketIssuedAt 으로 나눠서 보여 줘요.
   식권 지급은 이 화면의 [지급] 버튼이나 접수대 태블릿 [도우미 메뉴] 어디서 해도 한 번만 돼요.
   이 화면은 30초마다 자동으로 새로고침돼요. */
const ticketTime = v => { const t = String(v || ''); return t.length > 8 ? t.slice(11, 16) : t.slice(0, 5); };   // '2026-12-12 12:31:05' → '12:31'
function ticketGroups(s) {
  const meal = s.guests.filter(g => g.mealCount > 0);
  const issued = meal.filter(g => g.ticketIssuedAt).sort((a, b) => String(b.ticketIssuedAt).localeCompare(String(a.ticketIssuedAt)));
  const waiting = meal.filter(g => !g.ticketIssuedAt).sort((a, b) => a.receiptNo - b.receiptNo);
  const sheets = list => list.reduce((t, g) => t + g.mealCount, 0);
  return { meal, issued, waiting, sheets };
}
function ticketsSkeleton(s) {
  return `
  <div class="head"><div><h1>식권</h1><p>식사 인원이 있는 하객의 식권 수령 현황 · 여기서 바로 지급하거나 접수대 태블릿 [도우미 메뉴]에서 지급해요 · 장수를 누르면 수량을 고칠 수 있어요</p></div>
    <div class="acts"><button class="btn btn-line" data-act="refresh"><img class="ic ic-sm" src="${img('refresh')}" alt="">새로고침</button></div></div>
  <div id="tkOff"></div>
  <div class="kpis tk-kpis" id="tkKpis"></div>
  <div class="box">
    <div class="filters">
      <div class="ch-chips" id="tkTabs"></div>
      <label class="search"><img class="ic ic-sm" src="${img('search')}" alt=""><input data-ticket-q value="${esc(s.tickets.q)}" placeholder="이름 · 접수 번호 검색"></label>
    </div>
    <div id="tkTable"></div>
  </div>`;
}
function updateTickets(s) {
  const { meal, issued, waiting, sheets } = ticketGroups(s);
  const pct = meal.length ? Math.round(sheets(issued) / sheets(meal) * 100) : 0;
  $('#tkOff').innerHTML = isOn(s.event.mealTicketEnabled) ? ''
    : `<div class="tk-off"><img class="ic ic-sm" src="${img('info-gold')}" alt="">이 행사는 식권 사용이 꺼져 있어요. 행사 설정에서 켤 수 있어요.</div>`;
  const card = (t, v, sub, color, soft, icon, w) => `<div class="box kpi"><div class="t">${t}</div>
    <div class="v" style="color:${color}">${v}<small>장</small></div><div class="s">${sub}</div>
    ${w === undefined ? '' : `<div class="bar"><i style="width:${w}%;background:${color}"></i></div>`}
    <div class="i" style="background:${soft}"><img src="${img(icon)}" alt=""></div></div>`;
  $('#tkKpis').innerHTML =
      card('식권 대상', won(sheets(meal)), `식사 인원이 있는 하객 ${meal.length}명`, 'var(--navy)', '#EEF2FF', 'ticket-navy')
    + card('수령 완료', won(sheets(issued)), `${issued.length}명 · 전체의 ${pct}%`, '#1E9E62', '#E4F7EE', 'ticket-green', pct)
    + card('미수령', won(sheets(waiting)), `${waiting.length}명 · 접수대에서 번호 확인 후 지급`, '#B07D0A', '#FFF6DC', 'info-gold');

  const tab = s.tickets.tab;
  $('#tkTabs').innerHTML = [['waiting', '미수령', waiting.length], ['issued', '수령 완료', issued.length]]
    .map(([k, t, n]) => `<button class="${tab === k ? 'on' : ''}" data-act="ticket-tab" data-value="${k}">${t} <small>${n}</small></button>`).join('');

  const q = s.tickets.q.trim();
  const list = (tab === 'issued' ? issued : waiting)
    .filter(g => !q || g.name.includes(q) || String(g.receiptNo).includes(q.replace(/^#0*/, '')));
  if (!list.length) {
    $('#tkTable').innerHTML = `<p class="muted" style="padding:30px;text-align:center">${q ? '검색 결과가 없어요'
      : tab === 'issued' ? '아직 식권을 받아 간 하객이 없어요' : '미수령 하객이 없어요 · 모두 받아 갔어요 👍'}</p>`;
    return;
  }
  $('#tkTable').innerHTML = `<table class="tbl"><thead><tr>
    <th>접수 번호</th><th>경로</th><th>이름</th><th>측</th><th>소속</th><th class="r">식권</th><th>${tab === 'issued' ? '수령 시각' : '상태'}</th><th class="r">${tab === 'issued' ? '' : '지급'}</th></tr></thead><tbody>
    ${list.map(g => `<tr class="click" data-act="detail" data-value="${g.receiptNo}">
      <td class="no">${receiptLabel(g.receiptNo, 4)}</td>
      <td><span class="badge ${CHANNEL_BADGE[g.entryChannel]}">${CHANNEL[g.entryChannel]}</span></td>
      <td class="strong">${esc(g.name)}</td><td>${esc(g.side)}</td><td>${esc(g.affiliation)}</td>
      <td class="r strong num"><button class="tk-qty" data-act="ticket-qty" data-value="${g.receiptNo}" title="식권 수량 변경" aria-label="${esc(g.name)} 님 식권 ${g.mealCount}장 · 수량 변경">${g.mealCount}장<img class="ic ic-sm" src="${img('pencil-gray')}" alt=""></button></td>
      <td>${tab === 'issued'
        ? `<span class="badge b-open"><img class="ic ic-sm" src="${img('check-green')}" alt="">${ticketTime(g.ticketIssuedAt)}</span>`
        : `<span class="badge b-wait">미수령</span>`}</td>
      <td class="r">${tab === 'issued'
        ? `<button class="btn btn-line btn-sm tk-cancel" data-act="ticket-cancel" data-value="${g.receiptNo}">지급 취소</button>`
        : `<button class="btn btn-primary btn-sm tk-give" data-act="ticket-give" data-value="${g.receiptNo}" ${s.ticketBusy === g.receiptNo ? 'disabled' : ''}>
             <img class="ic ic-sm" src="${img('check-white')}" alt="">식권 ${g.mealCount}장 지급</button>`}</td>
    </tr>`).join('')}</tbody></table>`;
}

/* ---------- 하객 목록 ---------- */
function guestsSkeleton(s) {
  const f = s.filters;
  const sel = (key, label, opts) => `<select data-filter="${key}"><option value="">${label} 전체</option>
    ${opts.map(([v, t]) => `<option value="${esc(v)}" ${f[key] === String(v) ? 'selected' : ''}>${esc(t)}</option>`).join('')}</select>`;
  return `
  <div class="head"><div><h1>하객 목록</h1><p id="gCount"></p></div>
    <div class="acts">
      <button class="btn btn-line" data-act="open-add"><img class="ic ic-sm" src="${img('plus')}" alt="">수동 추가</button>
      <button class="btn btn-primary" data-act="csv"><img class="ic ic-sm" src="${img('download-white')}" alt="">CSV 다운로드</button>
    </div></div>
  <div class="box">
    <div class="filters">
      <label class="search"><img class="ic ic-sm" src="${img('search')}" alt=""><input data-filter="q" value="${esc(f.q)}" placeholder="이름 · 소속 검색"></label>
      <div class="ch-chips" id="chChips"></div>
      ${sel('side', '측', s.sides.map(x => [x.sideId, x.label]))}
      ${sel('relation', '관계', ['친척', '지인', '직장', '기타'].map(x => [x, x]))}
      ${sel('pay', '전달 방식', [['CASH', '현장 봉투'], ['TRANSFER', '계좌이체']])}
      ${sel('verified', '봉투 확인', [['1', '대조 완료'], ['0', '미대조']])}
    </div>
    <div id="gTable"></div>
    <div class="pager"><span id="gRange"></span><div class="pages" id="gPages"></div><span>삭제한 하객 제외 (deleted_at)</span></div>
  </div>`;
}

function filteredGuests(s) {
  const f = s.filters, q = f.q.trim();
  return s.guests.filter(g =>
    (!q || g.name.includes(q) || g.affiliation.includes(q) || String(g.receiptNo) === q.replace('#', ''))
    && (!f.channel || g.entryChannel === f.channel)
    && (!f.side || g.side === sideLabel(f.side))
    && (!f.relation || g.relation === f.relation)
    && (!f.pay || g.payMethod === f.pay)
    && (f.verified === '' || (isOn(g.verified) ? '1' : '0') === f.verified));
}

function updateGuests(s) {
  const list = filteredGuests(s);
  const cnt = k => s.guests.filter(g => !k || g.entryChannel === k).length;
  $('#gCount').textContent = `전체 ${s.guests.length}명 · 이름·소속 검색과 경로·측·대조 필터`;
  $('#chChips').innerHTML = [['', '전체'], ['QR_WEB', 'QR 웹'], ['KIOSK', '태블릿'], ['ADMIN', '수동 관리']]
    .map(([k, t]) => `<button class="${s.filters.channel === k ? 'on' : ''}" data-act="channel" data-value="${k}">${t} <small>${cnt(k)}</small></button>`).join('');
  const pages = Math.max(1, Math.ceil(list.length / PAGE_SIZE));
  const page = Math.min(s.page, pages);
  const rows = list.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);
  $('#gTable').innerHTML = guestTable(rows);
  $('#gRange').textContent = `${list.length}명 중 ${list.length ? (page - 1) * PAGE_SIZE + 1 : 0}-${(page - 1) * PAGE_SIZE + rows.length}`;
  $('#gPages').innerHTML = Array.from({ length: pages }, (_, i) => `<button class="${i + 1 === page ? 'on' : ''}" data-act="page" data-value="${i + 1}">${i + 1}</button>`).join('');
}

/* ---------- 봉투 대조 ---------- */
function verifySkeleton(s) {
  const pad = [1, 2, 3, 4, 5, 6, 7, 8, 9].map(n => `<button data-act="vkey" data-value="${n}">${n}</button>`).join('')
    + `<button data-act="vkey" data-value="back"><img src="${img('undo')}" alt="지우기"></button><button data-act="vkey" data-value="0">0</button><button class="go" data-act="vkey" data-value="go">조회</button>`;
  return `
  <div class="head"><div><h1>봉투 대조 모드</h1><p>봉투 번호 입력 → 금액 확인 → 체크. 이름으로 찾을 필요가 없어요.</p></div>
    <div class="acts">
      <button class="btn btn-line" data-act="view" data-value="guests"><img class="ic ic-sm" src="${img('nav-guests')}" alt="">이체 하객만 보기</button>
      <button class="btn btn-primary" data-act="csv"><img class="ic ic-sm" src="${img('download-white')}" alt="">CSV 다운로드</button>
    </div></div>
  <div class="verify">
    <div class="box">
      <div class="box-title"><span>봉투에 적힌 접수 번호<small>#0001~ 태블릿·관리자 · #5001~ QR 웹</small></span></div>
      <div class="vk-show"><span id="vNo"></span><i class="cursor" style="width:3px;height:40px;background:var(--primary);animation:blink 1s infinite"></i><span class="tagx" id="vTag"></span></div>
      <div class="vk-pad">${pad}</div>
    </div>
    <div class="box" id="vResult"></div>
    <div style="display:grid;gap:16px;align-content:start">
      <div class="box"><div class="donut-wrap" id="vProgress"></div></div>
      <div class="box"><div class="box-title"><span>미대조 목록<small id="uvCount"></small></span></div>
        <div class="ch-chips" id="uvTabs" style="margin-bottom:8px"></div><div class="uv-list" id="uvList"></div></div>
      <div class="box"><div class="box-title"><span>측별 CSV 다운로드</span></div>
        <div style="display:flex;gap:6px;flex-wrap:wrap">
          <a class="btn btn-line btn-sm" href="${GuestService.csvUrl(s.eventId)}">전체</a>
          ${s.sides.map(x => `<a class="btn btn-line btn-sm" href="${GuestService.csvUrl(s.eventId, x.sideId)}">${esc(x.label)}</a>`).join('')}
        </div></div>
    </div>
  </div>
  <style>@keyframes blink{50%{opacity:0}}</style>`;
}

function updateVerify(s) {
  const v = s.verify;
  $('#vNo').textContent = v.no;
  $('#vTag').innerHTML = v.no ? (Number(v.no) >= 5001 ? '<span class="badge b-qr">QR 번호대</span>' : '<span class="badge b-kiosk">태블릿 번호대</span>') : '';
  const box = $('#vResult');
  if (v.error) box.innerHTML = `<div style="height:100%;display:grid;place-items:center;text-align:center;color:var(--text)"><div><b>${esc(v.error)}</b><p class="muted" style="margin-top:6px;font-size:13px">봉투 번호를 다시 확인해 주세요</p></div></div>`;
  else if (!v.guest) box.innerHTML = `<div style="height:100%;display:grid;place-items:center;text-align:center;color:var(--text)"><div>왼쪽 키패드로 봉투 번호를 입력하고<br><b>조회</b>를 눌러 주세요</div></div>`;
  else {
    const g = v.guest, done = isOn(g.verified);
    box.innerHTML = `
      <div style="display:flex;gap:6px;justify-content:space-between"><div class="d-tags">
        <span class="badge ${CHANNEL_BADGE[g.entryChannel]}">${CHANNEL[g.entryChannel]}</span>
        <span class="badge ${g.payMethod === 'TRANSFER' ? 'b-transfer' : 'b-cash'}">${PAY[g.payMethod]}</span>
        <span class="badge ${done ? 'b-open' : 'b-wait'}">${done ? '대조 완료' : '미대조'}</span></div><small class="muted">조회 결과 1건</small></div>
      <div class="vr-no" style="margin-top:14px"><b>${receiptLabel(g.receiptNo, 4)}</b><span>${esc(g.name)}</span></div>
      <p class="vr-sub">${esc(g.side)} · ${esc(g.affiliation)}</p>
      <div class="vr-amt"><small>하객이 입력한 금액</small><div class="big num">${won(g.amount)} <small>원</small></div>
        <div class="meta"><div><span>경로</span>${CHANNEL[g.entryChannel]}</div><div><span>전달 방식</span>${PAY[g.payMethod]}</div><div><span>측</span>${esc(g.side)}</div></div></div>
      <p class="muted" style="font-size:12px;margin-top:12px;display:flex;gap:6px;align-items:center"><img class="ic ic-sm" src="${img('mail-gray')}" alt="">봉투 실물 금액과 같은지 확인한 뒤 체크하세요.</p>
      <div class="vr-btns">
        ${done ? `<button class="btn btn-line" data-act="vunverify"><img class="ic ic-sm" src="${img('undo')}" alt="">대조 해제</button>`
               : `<button class="btn btn-primary" data-act="vverify"><img class="ic ic-sm" src="${img('check-white')}" alt="">금액 일치 · 대조 완료</button>`}
        <button class="btn btn-line" style="border-color:var(--primary);color:var(--primary)" data-act="detail" data-value="${g.receiptNo}"><img class="ic ic-sm" src="${img('pencil-blue')}" alt="">금액 다름 · 정정하기</button>
      </div>`;
  }
  const t = s.stats?.total;
  if (t) {
    const done = t.guestCount - t.unverifiedCount, pct = t.guestCount ? Math.round(done / t.guestCount * 100) : 0;
    $('#vProgress').innerHTML = `<div class="donut" style="width:120px;height:120px;background:conic-gradient(#4466EE 0 ${pct}%, #EEF0F6 0)"><div class="hole" style="width:88px;height:88px"><div><b>${pct}%</b><small>${done} / ${t.guestCount}</small></div></div></div>
      <div><b style="font-size:16px">대조 진행률</b><p class="muted" style="font-size:12px;margin-top:6px;line-height:1.6">미대조 ${t.unverifiedCount}건이 0건이 되면<br>정산 완료예요.</p></div>`;
  }
  const tab = v.tab;
  const list = s.unverified.filter(x => tab === 'all' || x.payMethod === tab);
  $('#uvCount').textContent = `${s.unverified.length}건`;
  $('#uvTabs').innerHTML = [['all', '전체'], ['CASH', '현장 봉투'], ['TRANSFER', '이체']]
    .map(([k, l]) => `<button class="${tab === k ? 'on' : ''}" data-act="uvtab" data-value="${k}">${l}</button>`).join('');
  $('#uvList').innerHTML = list.length ? list.map(x => `<div class="uv-row" data-act="vpick" data-value="${x.receiptNo}">
      <b class="no">${receiptLabel(x.receiptNo, 4)}</b><span>${esc(x.name)}</span>
      ${x.payMethod === 'TRANSFER' ? '<span class="badge b-transfer">이체</span>' : '<span></span>'}<span class="amt num">${won(x.amount)}</span></div>`).join('')
    : '<p class="muted" style="text-align:center;padding:20px;font-size:13px">미대조 봉투가 없어요 🎉</p>';
}

/* ---------- 행사 설정 ---------- */
function settingsSkeleton(s) {
  const e = s.event;
  const at = String(e.eventAt || '').replace(' ', 'T').slice(0, 16);
  const infoLocked = s.me?.role !== 'ADMIN';   // 행사 정보(행사명·일시·장소·주소)는 운영자(ADMIN)만 바꿀 수 있어요 (서버도 다시 확인)
  const lockAttr = infoLocked ? 'disabled aria-describedby="stInfoHelp"' : '';
  const kioskUrl = pageUrl('../tablet/index.html', { code: e.checkinCode });
  return `
  <div class="head"><div><h1>행사 설정</h1><p>행사 정보 · 측 · 접수 상태 · 입장 PIN · 식권 · QR 배너</p></div>
    <div class="acts">
      <a class="btn btn-line" href="${kioskUrl}" target="_blank">미리보기</a>
      <button class="btn btn-primary" data-act="save-settings"><img class="ic ic-sm" src="${img('check-white')}" alt="">변경 저장</button>
    </div></div>
  <div class="settings">
    <div style="display:grid;gap:16px">
      <div class="box">
        <div class="box-title"><span>행사 정보${infoLocked ? `<span class="lock-tag"><img class="ic ic-sm" src="${img('lock-navy')}" alt="">운영자만 수정</span>` : ''}</span>
          <div class="seg" style="width:200px"><button class="${e.eventType === 'WEDDING' ? 'on' : ''}" disabled>결혼식</button><button class="${e.eventType === 'FUNERAL' ? 'on' : ''}" disabled>장례식</button></div></div>
        ${infoLocked ? '<p class="help info-lock" id="stInfoHelp"><img class="ic ic-sm" src="' + img('info-gold') + '" alt="">행사명·일시·장소·주소를 바꾸려면 운영자(admin)에게 요청해 주세요</p>' : ''}
        <div class="f-grid">
          <div class="field"><label for="stTitle">행사명 <span class="req">*</span></label><input class="input" id="stTitle" value="${esc(e.title)}" ${lockAttr}></div>
          <div class="field"><label for="stAt">일시 <span class="req">*</span></label><div class="input-icon"><img class="ic ic-sm" src="${img('calendar-navy')}" alt=""><input class="input" id="stAt" type="datetime-local" value="${esc(at)}" ${lockAttr}></div></div>
          <div class="field"><label for="stPlace">장소 <span class="req">*</span></label><div class="input-icon"><img class="ic ic-sm" src="${img('pin-navy')}" alt=""><input class="input" id="stPlace" value="${esc(e.venueName)}" ${lockAttr}></div></div>
          <div class="field"><label for="stAddr">주소</label><div class="addr-row"><input class="input" id="stAddr" value="${esc(e.venueAddress || '')}" placeholder="${infoLocked ? '' : '주소 검색으로 도로명 주소 넣기'}" ${lockAttr}>${infoLocked ? '' : `<button type="button" class="btn btn-line addr-btn" data-act="place-search" data-value="#stPlace|#stAddr"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/></svg>주소 검색</button>`}</div></div>
        </div>
      </div>
      <div class="box">
        <div class="box-title"><span>측 설정<small>QR이 측마다 따로 · 버튼 순서</small></span></div>
        ${s.sides.map(x => `<div class="side-item"><img class="ic ic-sm" src="${img('drag')}" alt=""><span class="ord">${x.sortOrder}</span>${esc(x.label)}<small>하객 ${s.guests.filter(g => g.side === x.label).length}명</small></div>`).join('')}
        <p class="muted" style="font-size:11px;margin-top:6px">장례식은 상주별로 측을 추가하세요 (예: 장남 OOO, 차남 OOO). 측 추가·수정 API는 준비 중이에요.</p>
      </div>
      <div class="box">
        <div class="box-title"><span>접수 번호대<small>번호만 봐도 경로가 보여요</small></span></div>
        <div class="ranges">
          <div class="range"><div><span class="badge b-kiosk"><img class="ic ic-sm" src="${img('tablet-blue')}" alt="">태블릿</span> <b>#0001~</b></div><div><small>마지막</small><span class="last">${receiptLabel(e.lastKioskNo || 0, 4)}</span></div></div>
          <div class="range qr"><div><span class="badge b-qr"><img class="ic ic-sm" src="${img('qr-teal')}" alt="">QR 웹</span> <b>#5001~</b></div><div><small>마지막</small><span class="last">#${e.lastQrNo || 5000}</span></div></div>
        </div>
        <div class="info-list">· 태블릿·관리자 접수는 <b>#0001</b>부터, QR 접수는 <b>#5001</b>부터 매겨져요.<br>· 같은 행사 안에서 번호는 겹치지 않고, 번호대와 경로가 어긋나면 저장되지 않아요.<br>· 도우미는 봉투에 이 번호를 그대로 적어요 → 대조 · 식권 지급에 사용</div>
      </div>
    </div>
    <div style="display:grid;gap:16px">
      <div class="box">
        <div class="box-title"><span>접수 상태</span><span id="stBadge"></span></div>
        <div class="stepper" id="stStepper"></div>
        <div class="status-act" id="stAct"></div>
        <div style="margin-top:10px">
          <div class="opt"><div class="oi"><img src="${img('qr-teal')}" alt=""></div><div class="t">QR 웹 접수 허용<small>하객이 휴대폰으로 바로 접수 (#5001~)</small></div><label class="switch"><input type="checkbox" id="stQr" ${isOn(e.qrCheckinEnabled) ? 'checked' : ''}><span></span></label></div>
          <div class="opt"><div class="oi"><img src="${img('ticket-green')}" alt=""></div><div class="t">식권 사용<small>결혼식 기본 ON · 장례식 기본 OFF</small></div><label class="switch"><input type="checkbox" id="stMeal" ${isOn(e.mealTicketEnabled) ? 'checked' : ''}><span></span></label></div>
          <div class="opt"><div class="oi"><img src="${img('lock-blue')}" alt=""></div><div class="t">태블릿 입장 PIN<small>도우미 입장 · 도우미 메뉴 재확인 (해시 저장)</small></div><span class="muted" style="letter-spacing:4px">••••••</span><button class="btn btn-line btn-sm" disabled title="재발급 API 준비 중">재발급</button></div>
        </div>
      </div>
      <div class="box">
        <div class="box-title"><span>측별 QR 배너</span><button class="btn btn-primary btn-sm" data-act="print"><img class="ic ic-sm" src="${img('printer-white')}" alt="">A4 인쇄</button></div>
        <div class="banners" id="banners">${s.sides.map((x, i) => {
          const url = pageUrl('../qr/index.html', { code: e.checkinCode, s: x.sortOrder });
          return `<div class="banner ${i % 2 ? 'bride' : ''}"><b>${esc(x.label)}</b><div class="qr">${qrSvg(url, 130)}</div><small>${esc(url)}</small></div>`;
        }).join('')}</div>
        <p class="muted" style="font-size:11px;margin-top:10px">* "줄 서는 동안 휴대폰으로 접수하세요 → 접수대에서는 화면만 보여주시면 됩니다!"</p>
        <div class="field" style="margin-top:14px"><label>태블릿 접수 주소</label>
          <div class="copy-row"><input class="input" readonly value="${esc(kioskUrl)}"><button class="btn btn-line btn-sm" data-act="copy" data-value="${esc(kioskUrl)}">복사</button></div></div>
      </div>
    </div>
  </div>`;
}

function updateSettings(s) {
  const st = s.event.status;
  const idx = { READY: 0, OPEN: 1, CLOSED: 2 }[st];
  $('#stBadge').innerHTML = `<span class="badge ${{ READY: 'b-ready', OPEN: 'b-open', CLOSED: 'b-closed' }[st]}">${st} · ${{ READY: '접수 전', OPEN: '접수 중', CLOSED: '접수 종료' }[st]}</span>`;
  const step = (i, code, name) => `<div class="s ${i < idx ? 'done' : i === idx ? 'now' : ''}"><div class="dot">${i < idx ? `<img class="ic ic-sm" src="${img('check-blue')}" alt="">` : i + 1}</div><b>${code}</b>${name}</div>`;
  $('#stStepper').innerHTML = step(0, 'READY', '접수 전') + `<div class="ln ${idx >= 1 ? 'on' : ''}"></div>` + step(1, 'OPEN', '접수 중') + `<div class="ln ${idx >= 2 ? 'on' : ''}"></div>` + step(2, 'CLOSED', '접수 종료');
  $('#stAct').innerHTML = {
    READY: `<img class="ic ic-sm" src="${img('info-gold')}" alt="">접수를 시작하면 태블릿·QR 접수가 열려요<button class="btn btn-primary" data-act="set-status" data-value="OPEN">접수 시작</button>`,
    OPEN: `<img class="ic ic-sm" src="${img('info-gold')}" alt="">종료하면 태블릿 입장과 QR 웹 접수가 모두 막혀요<button class="btn btn-danger" data-act="set-status" data-value="CLOSED">접수 종료</button>`,
    CLOSED: `<img class="ic ic-sm" src="${img('info-gold')}" alt="">접수가 끝났어요. 봉투 대조를 진행하세요<button class="btn btn-line" data-act="set-status" data-value="OPEN">다시 열기</button>`,
  }[st];
}

/* ===================== 3. 동작 ===================== */
const actions = {
  async init() {
    try {
      store.set({ me: await AuthService.me() });
    } catch (e) {
      location.replace('login.html');
      return;
    }
    await actions.loadEvents();
    if (param('new') === '1' || !S().events.length) openNewEvent();
  },

  async loadEvents(selectId) {
    try {
      const events = await EventService.myEvents();
      store.set({ events });
      if (!events.length) return;
      const saved = Number(selectId || localStorage.getItem('bongtoo.eventId'));
      const pick = events.find(e => e.eventId === saved) || events[0];
      await actions.selectEvent(pick.eventId);
    } catch (e) { toast(e.message, true); }
  },

  async selectEvent(eventId) {
    try { localStorage.setItem('bongtoo.eventId', eventId); } catch (e) { /* 저장 안 돼도 괜찮음 */ }
    store.set({ eventId, event: null, stats: null, guests: [], unverified: [], verify: { no: '', guest: null, error: '', tab: 'all' }, page: 1 });
    try {
      const { event, sides } = await EventService.detail(eventId);
      store.set({ event, sides });
      await actions.refresh(true);
      if (S().view === 'photos') photoActions.load();
      if (S().view === 'thanks') thanksActions.load();
    } catch (e) { toast(e.message, true); }
    clearInterval(refreshTimer);
    refreshTimer = setInterval(() => actions.refresh(true), CONFIG.AUTO_REFRESH_MS);
  },

  /** 통계 · 하객 목록 · 미대조 목록 다시 불러오기 */
  async refresh(silent = false) {
    const id = S().eventId;
    if (!id) return;
    try {
      const [stats, guests, uv, detail] = await Promise.all([
        GuestService.stats(id), GuestService.list(id), GuestService.unverified(id), EventService.detail(id),
      ]);
      const now = new Date();
      store.set({ stats, guests, unverified: uv.data, event: detail.event, sides: detail.sides,
        lastRefresh: `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}` });
      noticeActions.load();   // 상단 종 알림도 같이 (notice.js)
      if (!silent) toast('새로고침했어요');
    } catch (e) { if (!silent) toast(e.message, true); }
  },

  /** 식권 지급 (관리자 화면) → 목록 새로고침 */
  async issueTicket(no) {
    if (S().ticketBusy) return;
    store.set({ ticketBusy: no });
    try {
      const g = await GuestService.issueTicket(S().eventId, no);
      toast(`#${String(no).padStart(4, '0')} ${g.name} 님 식권 ${g.mealCount}장 지급했어요`);
    } catch (e) { toast(e.message, true); }
    store.set({ ticketBusy: null });
    await actions.refresh(true);
  },

  /** 식권 지급 취소 (잘못 줬을 때) */
  async cancelTicket(no) {
    const g = S().guests.find(x => x.receiptNo === no);
    if (!confirm(`#${String(no).padStart(4, '0')} ${g ? g.name : ''} 님의 식권 지급을 취소할까요?\n미수령 목록으로 다시 옮겨져요.`)) return;
    try { await GuestService.cancelTicket(S().eventId, no); toast('지급을 취소했어요'); }
    catch (e) { toast(e.message, true); }
    await actions.refresh(true);
  },

  setView(view) {
    store.set({ view });
    scrollTo(0, 0);
    if (view === 'photos') photoActions.load();      // 사진 화면은 열 때 불러오기 (photos.js)
    if (view === 'thanks') thanksActions.load();     // 감사 문자 화면도 열 때 불러오기 (thanks.js)
  },
  setFilter(key, value) { store.set(s => ({ filters: { ...s.filters, [key]: value }, page: 1 })); },

  async toggleVerify(no) {
    const g = S().guests.find(x => x.receiptNo === no);
    try {
      await GuestService.verify(S().eventId, no, !isOn(g?.verified));
      await actions.refresh(true);
    } catch (e) { toast(e.message, true); }
  },

  /* 봉투 대조 키패드 */
  vkey(k) {
    const v = S().verify;
    if (k === 'go') return actions.vLookup();
    const no = k === 'back' ? v.no.slice(0, -1) : (v.no.length < 5 ? v.no + k : v.no);
    store.set({ verify: { ...v, no } });
  },
  async vLookup(no) {
    const v = S().verify;
    const n = Number(no ?? v.no);
    if (!n) return toast('봉투 번호를 입력해 주세요', true);
    try {
      const guest = await GuestService.byReceipt(S().eventId, n);
      store.set({ verify: { ...v, no: String(n), guest, error: '' } });
    } catch (e) { store.set({ verify: { ...v, no: String(n), guest: null, error: e.message } }); }
  },
  async vSetVerified(flag) {
    const v = S().verify;
    try {
      await GuestService.verify(S().eventId, v.guest.receiptNo, flag);
      toast(flag ? `${receiptLabel(v.guest.receiptNo, 4)} 대조 완료` : '대조를 해제했어요');
      await actions.refresh(true);
      if (flag) store.set({ verify: { ...S().verify, no: '', guest: null } });
      else actions.vLookup(v.guest.receiptNo);
    } catch (e) { toast(e.message, true); }
  },

  async setStatus(status) {
    if (status === 'CLOSED' && !confirm('접수를 종료할까요? 태블릿과 QR 접수가 모두 막혀요.')) return;
    try { await EventService.setStatus(S().eventId, status); await actions.refresh(true); toast('접수 상태를 바꿨어요'); }
    catch (e) { toast(e.message, true); }
  },

  async saveSettings() {
    const body = {
      title: $('#stTitle').value.trim(), eventAt: $('#stAt').value, venueName: $('#stPlace').value.trim(),
      venueAddress: $('#stAddr').value.trim(), qrCheckinEnabled: $('#stQr').checked, mealTicketEnabled: $('#stMeal').checked,
    };
    try {
      await EventService.saveSettings(S().eventId, body);
      await actions.refresh(true);
      await actions.loadEventsQuiet();
      $('#content').dataset.view = '';                 // 설정 화면 다시 그리기
      render(S());
      toast('저장했어요');
    } catch (e) { toast(e.message, true); }
  },
  async loadEventsQuiet() { try { store.set({ events: await EventService.myEvents() }); } catch (e) { /* 무시 */ } },

  csv(sideId) { location.href = GuestService.csvUrl(S().eventId, sideId); },

  printBanners() {
    const area = $('#printArea');
    area.innerHTML = $('#banners').outerHTML;
    area.classList.remove('hidden');
    window.print();
    area.classList.add('hidden');
  },

  async logout() {
    try { await AuthService.logout(); } catch (e) { /* 이미 로그아웃이어도 이동 */ }
    location.href = 'login.html';
  },
};

/* ===================== 4. 창: 상세·정정 서랍 / 수동 추가 / 새 행사 ===================== */
function closeModal() { $('#modalRoot').innerHTML = ''; }

/* --- 하객 상세 · 금액 정정 --- */
async function openDetail(no) {
  const s = S();
  let g;
  try { g = await GuestService.byReceipt(s.eventId, no); } catch (e) { return toast(e.message, true); }
  const row = s.guests.find(x => x.receiptNo === no) || {};
  g = { ...row, ...g };
  const local = { amount: g.amount, payMethod: g.payMethod };

  $('#modalRoot').innerHTML = `
    <div class="drawer-back" data-act="close-modal"></div>
    <aside class="drawer">
      <div class="d-body">
        <div style="display:flex;justify-content:space-between">
          <div class="d-tags"><span class="badge ${CHANNEL_BADGE[g.entryChannel]}">${CHANNEL[g.entryChannel]}</span>
            <span class="badge ${g.payMethod === 'TRANSFER' ? 'b-transfer' : 'b-cash'}">${PAY[g.payMethod]}</span>
            <span class="badge ${isOn(g.verified) ? 'b-open' : 'b-wait'}">${isOn(g.verified) ? '대조 완료' : '미대조'}</span></div>
          <button class="x-btn" data-act="close-modal"><img class="ic ic-sm" src="${img('x-navy')}" alt="닫기"></button></div>
        <div class="d-title"><b>${receiptLabel(g.receiptNo, 4)}</b><span>${esc(g.name)}</span></div>
        <div class="d-grid">
          <div><small>측</small><b>${esc(g.side)}</b></div><div><small>관계</small><b>${esc(g.relation || '-')}</b></div><div><small>소속</small><b>${esc(g.affiliation)}</b></div>
          <div><small>경로</small><b>${CHANNEL[g.entryChannel]}</b></div><div><small>식사</small><b>${g.mealCount ? g.mealCount + '명' : '-'}</b></div><div><small>연락처</small><b>-</b></div>
        </div>
        <div class="d-sec"><h4>금액 정정</h4>
          <div class="amt-edit"><div class="field"><label class="muted">현재 금액</label><div class="old num">${won(g.amount)}원</div></div>
            <span style="padding-bottom:14px">›</span>
            <div class="field new"><label class="blue">정정 금액</label><input class="input num" id="dAmt" inputmode="numeric" value="${won(g.amount)}"><span>원</span></div></div>
          <div class="quick" id="dQuick">${QUICK.map(a => `<button class="chip" data-act="d-quick" data-value="${a}">${a / 10000}만</button>`).join('')}</div>
        </div>
        <div class="d-sec"><h4>전달 방식</h4><div class="seg" id="dPay">
          <button data-act="d-pay" data-value="CASH">현장 봉투</button><button data-act="d-pay" data-value="TRANSFER">계좌이체</button></div></div>
        <div class="d-sec"><h4>정정 사유 메모 <span class="req">*</span></h4>
          <textarea class="input" id="dMemo" maxlength="100" placeholder="예: 봉투 대조 중 실물 5만 원 확인. 하객 입력 실수로 판단"></textarea>
          <p class="help" style="margin-top:6px">메모는 정정·삭제 이력으로 [정정] / [삭제] 표시와 함께 쌓여요.</p></div>
      </div>
      <div class="d-foot">
        <button class="btn btn-danger" data-act="d-delete"><img class="ic ic-sm" src="${img('trash-red')}" alt="">삭제</button>
        <span class="sp"></span>
        <button class="btn btn-line" data-act="close-modal">취소</button>
        <button class="btn btn-primary" data-act="d-save">정정 저장</button>
      </div>
    </aside>`;

  const paint = () => {
    $('#dAmt').value = won(local.amount);
    $$('#dQuick .chip').forEach(b => b.classList.toggle('on', Number(b.dataset.value) === local.amount));
    $$('#dPay button').forEach(b => b.classList.toggle('on', b.dataset.value === local.payMethod));
  };
  paint();
  $('#dAmt').addEventListener('input', e => { local.amount = Number(e.target.value.replace(/[^\d]/g, '')); e.target.value = local.amount ? won(local.amount) : ''; $$('#dQuick .chip').forEach(b => b.classList.toggle('on', Number(b.dataset.value) === local.amount)); });

  modalHandlers = {
    'd-quick': v => { local.amount = Number(v); paint(); },
    'd-pay': v => { local.payMethod = v; paint(); },
    'd-save': async () => {
      try {
        await GuestService.correct(S().eventId, g.receiptNo, { amount: local.amount, payMethod: local.payMethod, memo: $('#dMemo').value.trim() });
        toast('정정했어요'); closeModal(); await actions.refresh(true);
        if (S().verify.guest?.receiptNo === g.receiptNo) actions.vLookup(g.receiptNo);
      } catch (e) { toast(e.message, true); }
    },
    'd-delete': async () => {
      const memo = $('#dMemo').value.trim();
      if (!memo) return toast('삭제 사유를 메모에 적어 주세요', true);
      if (!confirm(`${receiptLabel(g.receiptNo, 4)} ${g.name} 님을 삭제할까요? (목록에서만 숨겨져요)`)) return;
      try { await GuestService.remove(S().eventId, g.receiptNo, memo); toast('삭제했어요'); closeModal(); await actions.refresh(true); }
      catch (e) { toast(e.message, true); }
    },
  };
}

/* --- 하객 수동 추가 --- */
function openAdd() {
  const s = S();
  const f = { sideId: s.sides[0]?.sideId, relation: '친척', name: '', affiliation: '', amount: 50000, payMethod: 'CASH', mealCount: 1, ticketIssued: true, memo: '' };
  $('#modalRoot').innerHTML = `
    <div class="modal-back"><div class="modal" style="max-width:720px">
      <div class="modal-head"><div><h3>하객 수동 추가</h3><p class="muted" style="font-size:12px;margin-top:4px">계좌이체 사후 추가 · 비상 종이 방명록 입력이에요. 접수 경로는 <b>수동 관리</b>로 저장돼요.</p></div>
        <button class="x-btn" data-act="close-modal"><img class="ic ic-sm" src="${img('x-navy')}" alt="닫기"></button></div>
      <div class="modal-body">
        <div class="next-no"><img class="ic ic-sm" src="${img('pencil-blue')}" alt="">저장하면 다음 번호 <b>${receiptLabel((s.event.lastKioskNo || 0) + 1, 4)}</b> 가 부여돼요 (태블릿·관리자 번호대 이어서)</div>
        <div class="m-grid">
          <div class="field"><label>측 <span class="req">*</span></label><div class="seg" id="aSide">${s.sides.map(x => `<button data-act="a-side" data-value="${x.sideId}">${esc(x.label)}</button>`).join('')}</div></div>
          <div class="field"><label>관계 <span class="req">*</span></label><div class="quick" id="aRel" style="margin:0">${['친척', '지인', '직장', '기타'].map(r => `<button class="chip" data-act="a-rel" data-value="${r}">${r}</button>`).join('')}</div></div>
          <div class="field"><label>이름 또는 단체명 <span class="req">*</span></label><input class="input" id="aName" maxlength="50"></div>
          <div class="field"><label>소속 <span class="req">*</span> <small class="muted">동명이인 구분용</small></label><input class="input" id="aAffil" maxlength="50"></div>
          <div class="field full"><label>금액 <span class="req">*</span></label>
            <div style="display:flex;gap:10px;align-items:center"><div class="amt-edit" style="display:block;width:220px"><div class="new"><input class="input num" id="aAmt" inputmode="numeric"><span>원</span></div></div>
            <div class="quick" id="aQuick" style="margin:0">${QUICK.map(a => `<button class="chip" data-act="a-quick" data-value="${a}">${a / 10000}만</button>`).join('')}</div></div></div>
          <div class="field"><label>전달 방식 <span class="req">*</span></label><div class="seg" id="aPay">
            <button data-act="a-pay" data-value="CASH"><img src="${img('mail-navy')}" alt="">현장 봉투</button><button data-act="a-pay" data-value="TRANSFER"><img src="${img('wallet-gray')}" alt="">계좌이체 완료</button></div></div>
          <div class="field"><label>식사 인원 · 식권</label><div style="display:flex;align-items:center;gap:12px">
            <div class="counter"><button data-act="a-meal" data-value="-1">−</button><b id="aMeal">1</b><button data-act="a-meal" data-value="1">+</button></div>
            <label class="switch"><input type="checkbox" id="aTicket" checked><span></span></label><span style="font-size:12px">현장에서 이미 지급함</span></div></div>
          <div class="field full"><label>메모</label><input class="input" id="aMemo" maxlength="100" placeholder="예: 종이 방명록 사용 · 태블릿 사용 어려움으로 수기 접수"></div>
        </div>
      </div>
      <div class="modal-foot"><button class="btn btn-line" data-act="close-modal">취소</button><button class="btn btn-primary" data-act="a-save"><img class="ic ic-sm" src="${img('plus-white')}" alt="">하객 추가</button></div>
    </div></div>`;

  const paint = () => {
    $$('#aSide button').forEach(b => b.classList.toggle('on', Number(b.dataset.value) === f.sideId));
    $$('#aRel .chip').forEach(b => b.classList.toggle('on', b.dataset.value === f.relation));
    $$('#aQuick .chip').forEach(b => b.classList.toggle('on', Number(b.dataset.value) === f.amount));
    $$('#aPay button').forEach(b => b.classList.toggle('on', b.dataset.value === f.payMethod));
    $('#aAmt').value = f.amount ? won(f.amount) : '';
    $('#aMeal').textContent = f.mealCount;
  };
  paint();
  $('#aAmt').addEventListener('input', e => { f.amount = Number(e.target.value.replace(/[^\d]/g, '')); e.target.value = f.amount ? won(f.amount) : ''; $$('#aQuick .chip').forEach(b => b.classList.toggle('on', Number(b.dataset.value) === f.amount)); });

  modalHandlers = {
    'a-side': v => { f.sideId = Number(v); paint(); },
    'a-rel': v => { f.relation = v; paint(); },
    'a-quick': v => { f.amount = Number(v); paint(); },
    'a-pay': v => { f.payMethod = v; paint(); },
    'a-meal': v => { f.mealCount = Math.min(20, Math.max(0, f.mealCount + Number(v))); paint(); },
    'a-save': async () => {
      const body = { ...f, name: $('#aName').value.trim(), affiliation: $('#aAffil').value.trim(), memo: $('#aMemo').value.trim(),
        ticketIssued: $('#aTicket').checked && f.mealCount > 0 };
      try {
        const r = await GuestService.add(S().eventId, body);
        toast(`${receiptLabel(r.receiptNo, 4)} 로 추가했어요`);
        closeModal(); await actions.refresh(true);
      } catch (e) { toast(e.message, true); }
    },
  };
}

/* --- 식권 수량 변경 (접수 때 잘못 입력한 식사 인원 고치기) --- */
function openMealChange(no) {
  const g = S().guests.find(x => x.receiptNo === no);
  if (!g) return;
  const f = { count: g.mealCount };
  const issued = !!g.ticketIssuedAt;
  $('#modalRoot').innerHTML = `
    <div class="modal-back"><div class="modal mc-modal" role="dialog" aria-labelledby="mcTitle">
      <div class="modal-head"><div><h3 id="mcTitle">식권 수량 변경</h3>
        <p class="muted" style="font-size:12px;margin-top:4px">${receiptLabel(g.receiptNo, 4)} · ${esc(g.name)} 님 · ${esc(g.side)}</p></div>
        <button class="x-btn" data-act="close-modal"><img class="ic ic-sm" src="${img('x-navy')}" alt="닫기"></button></div>
      <div class="modal-body">
        <div class="mc-row"><div><b>식권</b><small>지금 ${g.mealCount}장${issued ? ` · ${ticketTime(g.ticketIssuedAt)} 수령` : ' · 미수령'}</small></div>
          <div class="counter mc-counter"><button data-act="mc-step" data-value="-1" aria-label="한 장 줄이기">−</button><b id="mcCount" aria-live="polite">${f.count}</b><button data-act="mc-step" data-value="1" aria-label="한 장 늘리기">+</button></div></div>
        <p class="mc-note" id="mcNote"></p>
        <div class="field"><label for="mcReason">사유 <span class="muted" style="font-weight:500">(선택)</span></label>
          <input class="input" id="mcReason" maxlength="100" placeholder="예: 동반 1명 추가, 접수 때 잘못 입력"></div>
      </div>
      <div class="modal-foot"><button class="btn btn-line" data-act="close-modal">취소</button>
        <button class="btn btn-primary" data-act="mc-save" id="mcSave">변경 저장</button></div>
    </div></div>`;
  const paint = () => {
    $('#mcCount').textContent = f.count;
    const diff = f.count - g.mealCount;
    $('#mcSave').disabled = diff === 0;
    $('#mcSave').textContent = diff === 0 ? '변경 저장' : `${g.mealCount}장 → ${f.count}장으로 저장`;
    $('#mcNote').className = 'mc-note' + (issued && diff ? ' warn' : '');
    $('#mcNote').textContent = f.count === 0 ? '0장이면 식사 인원이 없는 하객이 되어 식권 목록에서 빠져요' + (issued ? ' (수령 기록도 지워져요)' : '')
      : issued && diff > 0 ? `이미 식권을 받은 하객이에요. 저장 후 추가 ${diff}장을 직접 건네 주세요`
      : issued && diff < 0 ? `이미 식권을 받은 하객이에요. 저장 후 ${-diff}장을 돌려받아 주세요`
      : '식권은 0~20장까지 정할 수 있어요';
  };
  paint();
  modalHandlers = {
    'mc-step': v => { f.count = Math.min(20, Math.max(0, f.count + Number(v))); paint(); },
    'mc-save': async () => {
      if (f.count === g.mealCount) return;
      try {
        await GuestService.changeMeal(S().eventId, no, f.count, $('#mcReason').value.trim());
        toast(`${receiptLabel(no, 4)} ${g.name} 님 식권을 ${g.mealCount}장 → ${f.count}장으로 바꿨어요`);
        closeModal();
        await actions.refresh(true);
      } catch (e) { toast(e.message, true); }
    },
  };
}

/* --- 새 행사 만들기 --- */
function openNewEvent() {
  const f = { eventType: 'WEDDING' };
  $('#modalRoot').innerHTML = `
    <div class="modal-back"><div class="modal">
      <div class="modal-head"><div><h3>새 행사 만들기</h3><p class="muted" style="font-size:12px;margin-top:4px">결혼식은 신랑측·신부측, 장례식은 상주 측이 자동으로 만들어져요.</p></div>
        ${S().events.length ? `<button class="x-btn" data-act="close-modal"><img class="ic ic-sm" src="${img('x-navy')}" alt="닫기"></button>` : ''}</div>
      <div class="modal-body"><div class="m-grid">
        <div class="field full"><label>유형 <span class="req">*</span></label><div class="seg" id="nType"><button data-act="n-type" data-value="WEDDING">결혼식</button><button data-act="n-type" data-value="FUNERAL">장례식</button></div></div>
        <div class="field full"><label>행사명 <span class="req">*</span></label><input class="input" id="nTitle" placeholder="예: 김신랑 ♥ 이신부 결혼식"></div>
        <div class="field"><label>일시 <span class="req">*</span></label><input class="input" id="nAt" type="datetime-local"></div>
        <div class="field"><label>장소 <span class="req">*</span></label><input class="input" id="nPlace" placeholder="예: 테스트웨딩홀 그랜드홀"></div>
        <div class="field"><label>주소</label><div class="addr-row"><input class="input" id="nAddr" placeholder="주소 검색으로 넣기"><button type="button" class="btn btn-line addr-btn" data-act="place-search" data-value="#nPlace|#nAddr"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/></svg>검색</button></div></div>
        <div class="field"><label>태블릿 입장 PIN <span class="req">*</span></label><input class="input" id="nPin" inputmode="numeric" maxlength="6" placeholder="숫자 4~6자리"></div>
      </div></div>
      <div class="modal-foot">${S().events.length ? '<button class="btn btn-line" data-act="close-modal">취소</button>' : '<button class="btn btn-line" data-act="logout">로그아웃</button>'}
        <button class="btn btn-primary" data-act="n-save">행사 만들기</button></div>
    </div></div>`;
  const paint = () => $$('#nType button').forEach(b => b.classList.toggle('on', b.dataset.value === f.eventType));
  paint();
  modalHandlers = {
    'n-type': v => { f.eventType = v; paint(); },
    'n-save': async () => {
      const pin = $('#nPin').value.trim();
      if (!/^\d{4,6}$/.test(pin)) return toast('입장 PIN은 숫자 4~6자리예요', true);
      try {
        const r = await EventService.create({
          eventType: f.eventType, title: $('#nTitle').value.trim(), eventAt: $('#nAt').value.replace('T', ' '),
          venueName: $('#nPlace').value.trim(), venueAddress: $('#nAddr').value.trim(),
          accessPinHash: pin,   // TODO(백엔드): 서버에서 해시로 바꿔 저장하도록 수정 필요 (지금은 받은 값 그대로 저장됨)
        });
        toast('행사를 만들었어요');
        closeModal();
        history.replaceState(null, '', 'index.html');
        await actions.loadEvents(r.eventId);
        actions.setView('settings');
      } catch (e) { toast(e.message, true); }
    },
  };
}

/* ===================== 5. 이벤트 연결 ===================== */
let modalHandlers = {};

// 본문 · 메뉴 · 창 모두 data-act 하나로 처리
on(document.body, 'click', '[data-act]', (e, el) => {
  const act = el.dataset.act, v = el.dataset.value;
  if (el.closest('#modalRoot') && modalHandlers[act]) { e.stopPropagation(); return modalHandlers[act](v); }
  const map = {
    'view': () => actions.setView(v),
    'refresh': () => actions.refresh(),
    'open-add': () => openAdd(),
    'csv': () => actions.csv(),
    'detail': () => openDetail(Number(v)),
    'channel': () => actions.setFilter('channel', v),
    'page': () => store.set({ page: Number(v) }),
    'vkey': () => actions.vkey(v),
    'vpick': () => actions.vLookup(Number(v)),
    'vverify': () => actions.vSetVerified(true),
    'vunverify': () => actions.vSetVerified(false),
    'uvtab': () => store.set(s => ({ verify: { ...s.verify, tab: v } })),
    'ticket-tab': () => store.set(s => ({ tickets: { ...s.tickets, tab: v } })),
    'ticket-give': () => actions.issueTicket(Number(v)),
    'ticket-cancel': () => actions.cancelTicket(Number(v)),
    'ticket-qty': () => openMealChange(Number(v)),
    'set-status': () => actions.setStatus(v),
    'save-settings': () => actions.saveSettings(),
    'place-search': () => { const [pl, ad] = v.split('|'); pickPlaceInto(pl, ad); },   // place.js
    'print': () => actions.printBanners(),
    'copy': () => navigator.clipboard?.writeText(v).then(() => toast('주소를 복사했어요')),
    'close-modal': () => closeModal(),
    'logout': () => actions.logout(),
    // 결혼식 사진 (photos.js)
    'photo-refresh': () => photoActions.load(false),
    'photo-zip': () => photoActions.zip(),
    'photo-open': () => photoActions.open(Number(v), e.shiftKey),
    'photo-select': () => { e.stopPropagation(); photoActions.toggle(Number(v), e.shiftKey); },
    'photo-select-all': () => photoActions.selectAll(),
    'photo-select-clear': () => photoActions.clearSelection(),
    'photo-zip-selected': () => photoActions.zipSelected(),
    'photo-del-selected': () => photoActions.removeSelected(),
    'photo-del': () => { e.stopPropagation(); photoActions.remove(Number(v)); },
    // 감사 문자 (thanks.js)
    'thanks-refresh': () => thanksActions.load(false),
    'thanks-tab': () => thanksActions.setTab(v),
    'thanks-pick': () => thanksActions.toggle(Number(v)),
    'thanks-more': () => thanksStore.set(s => ({ showAll: !s.showAll })),
    'thanks-tone': () => thanksActions.setTone(v),
    'thanks-var': () => thanksActions.insertVar(v),
    'thanks-polish': () => thanksActions.polish(),
    'thanks-send': () => thanksActions.send(),
    'thanks-history': () => thanksActions.openHistory(),
    'thanks-history-close': () => thanksActions.closeHistory(),
    'thanks-cancel': () => thanksActions.cancel(Number(v)),
  };
  (map[act] || (() => {}))();
});

// 봉투 확인 체크 버튼: 행 클릭(상세 열기)보다 먼저 처리하고, 행 클릭은 막음
document.body.addEventListener('click', e => {
  const t = e.target.closest('[data-act="toggle-verify"]');
  if (t) { e.stopImmediatePropagation(); actions.toggleVerify(Number(t.dataset.value)); }
}, true);

// 하객 목록 필터 (검색칸·선택 상자)
on($('#content'), 'input', '[data-filter="q"]', (e, el) => actions.setFilter('q', el.value));
on($('#content'), 'change', 'select[data-filter]', (e, el) => actions.setFilter(el.dataset.filter, el.value));

// 식권 화면 검색칸
on($('#content'), 'input', '[data-ticket-q]', (e, el) => store.set(s => ({ tickets: { ...s.tickets, q: el.value } })));

// 왼쪽 메뉴
$$('.rail [data-view]').forEach(b => b.addEventListener('click', () => actions.setView(b.dataset.view)));
$('#navCsv').addEventListener('click', () => actions.csv());
$('#logoutBtn').addEventListener('click', () => actions.logout());

// 왼쪽 위 "봉투" → 대시보드
$('#brandHome').addEventListener('click', () => actions.setView('dashboard'));
$('#brandHome').addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); actions.setView('dashboard'); } });

// 맨 위로(TOP): 아래로 조금 내려갔을 때만 보이기
function updateScrollFab() {
  $('#scrollFab').hidden = scrollY < 300;
}
$('#scrollFab').addEventListener('click', () => scrollTo({ top: 0, behavior: 'smooth' }));
addEventListener('scroll', updateScrollFab, { passive: true });
addEventListener('resize', updateScrollFab);
new MutationObserver(updateScrollFab).observe($('#content'), { childList: true, subtree: true });

// 행사 바꾸기
$('#evSelect').addEventListener('change', e => {
  if (e.target.value === 'new') { e.target.value = S().eventId; return openNewEvent(); }
  actions.selectEvent(Number(e.target.value));
});

// 상단 검색 → 하객 목록으로
$('#topSearch').addEventListener('keydown', e => {
  if (e.key !== 'Enter') return;
  actions.setFilter('q', e.target.value.trim());
  $('#content').dataset.view = '';
  actions.setView('guests');
});

// Esc로 창 닫기
document.addEventListener('keydown', e => { if (e.key === 'Escape' && S().events.length) closeModal(); });

/* ===================== 시작 ===================== */
store.subscribe(render);
render(S());
actions.init();
