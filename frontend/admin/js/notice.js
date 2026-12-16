/* =====================================================================
 * 관리자 상단: 알림(종) · 프로필 메뉴
 *  - 알림: 운영자(admin)·신랑·신부가 관리자 화면에서 "수정"한 내용 (서버 event_notice)
 *          금액 정정 · 접수 삭제 · 수동 추가 · 식권 수량 변경/지급 취소 · 행사 설정 · 접수 상태
 *  - 빨간 숫자 = 다른 사람이 한 수정 중 아직 안 본 것 (내가 한 수정은 안 셈)
 *  - 30초 자동 새로고침 때 같이 불러오고, 새 알림이 오면 화면 아래 안내도 띄워요
 *  - 프로필(이름) 누르면: 행사 설정 · 로그아웃
 * ===================================================================== */

const KIND = {
  GUEST_ADD: ['추가', 'k-add'],
  GUEST_EDIT: ['정정', 'k-edit'],
  GUEST_DELETE: ['삭제', 'k-del'],
  MEAL_CHANGE: ['식권', 'k-meal'],
  TICKET_CANCEL: ['식권', 'k-meal'],
  SETTINGS: ['설정', 'k-set'],
  STATUS: ['상태', 'k-set'],
};

const noticeState = { items: [], ready: true, maxId: 0, loadedFor: null };

/* 계정·행사별로 "어디까지 봤는지" 기억 (브라우저에 저장) */
const seenKey = () => `bongtoo.noticeSeen.${(S().me && S().me.loginId) || ''}.${S().eventId}`;
function getSeen() { try { return Number(localStorage.getItem(seenKey())) || 0; } catch (e) { return 0; } }
function setSeen(id) { try { localStorage.setItem(seenKey(), id); } catch (e) { /* 저장 안 돼도 괜찮음 */ } }

const unreadCount = () => {
  const seen = getSeen();
  return noticeState.items.filter(n => !n.mine && n.id > seen).length;
};

/** "2026-12-17 00:40:12" → 방금 / 5분 전 / 14:20 / 12.16 14:20 */
function whenText(s) {
  const d = new Date(String(s).replace(' ', 'T'));
  if (isNaN(d)) return '';
  const min = Math.floor((Date.now() - d) / 60000);
  const hm = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  if (min < 1) return '방금';
  if (min < 60) return `${min}분 전`;
  if (new Date().toDateString() === d.toDateString()) return hm;
  return `${d.getMonth() + 1}.${d.getDate()} ${hm}`;
}

const roleText = r => (r === 'ADMIN' ? '운영자' : '혼주');

const noticeActions = {
  /** 서버에서 최근 알림 불러오기 (새로고침 때마다) */
  async load() {
    const eventId = S().eventId;
    if (!eventId) return;
    let r;
    try { r = await NoticeApi.list(eventId); } catch (e) { return; }   // 알림이 안 돼도 다른 화면은 그대로
    if (eventId !== S().eventId) return;                                // 그 사이 행사를 바꿨으면 버림

    const items = r.data || [];
    const first = noticeState.loadedFor !== eventId;
    if (!first) {
      const fresh = items.filter(n => n.id > noticeState.maxId && !n.mine);
      if (fresh.length === 1) toast(`🔔 ${fresh[0].actorName} 님 · ${fresh[0].message}`);
      else if (fresh.length > 1) toast(`🔔 새 알림 ${fresh.length}건이 있어요`);
    }
    Object.assign(noticeState, {
      items, ready: r.ready !== false, loadedFor: eventId,
      maxId: items.length ? items[0].id : 0,
    });
    renderBell();
    if (!$('#noticePop').hidden) { renderNoticePop(); setSeen(noticeState.maxId); renderBell(); }
  },

  toggle() {
    const pop = $('#noticePop');
    if (!pop.hidden) return closePops();
    closePops();
    renderNoticePop();
    pop.hidden = false;
    $('#bellBtn').setAttribute('aria-expanded', 'true');
    setSeen(noticeState.maxId);   // 열어 보면 다 읽음 (목록의 "새" 표시는 이번엔 남겨 둠)
    renderBell();
  },

  /** 알림 누르기: 하객 관련이면 상세 창, 설정·상태면 행사 설정 화면 */
  open(id) {
    const n = noticeState.items.find(x => x.id === id);
    closePops();
    if (!n) return;
    if (n.kind === 'SETTINGS' || n.kind === 'STATUS') return actions.setView('settings');
    if (n.kind === 'GUEST_DELETE') return actions.setView('guests');
    const m = /^#(\d+)/.exec(n.message);
    if (m) openDetail(Number(m[1]));
  },
};

function renderBell() {
  const c = unreadCount();
  const dot = $('#bellCount');
  dot.hidden = c === 0;
  dot.textContent = c > 9 ? '9+' : String(c);
  $('#bellBtn').setAttribute('aria-label', c ? `알림 ${c}건 안 읽음` : '알림');
}

function renderNoticePop() {
  const seen = noticeState.prevSeen != null ? noticeState.prevSeen : getSeen();
  noticeState.prevSeen = null;
  const list = noticeState.items;
  let body;
  if (!noticeState.ready) {
    body = '<div class="np-empty">알림 기능 준비 중이에요<small>서버 DB에 <b>DB/11_add_event_notice.sql</b> 을 실행해 주세요</small></div>';
  } else if (!list.length) {
    body = '<div class="np-empty">아직 수정 알림이 없어요<small>운영자·신랑·신부가 금액 정정, 삭제, 식권 수량, 행사 설정 등을 바꾸면 여기에 보여요</small></div>';
  } else {
    body = `<ul class="np-list">${list.map(n => {
      const [label, cls] = KIND[n.kind] || ['수정', 'k-set'];
      const isNew = !n.mine && n.id > seen;
      return `<li><button type="button" class="np-item${isNew ? ' new' : ''}" data-notice="${n.id}">
        <span class="np-kind ${cls}">${label}</span>
        <span class="np-body">
          <span class="np-who"><b>${esc(n.mine ? '나' : n.actorName)}</b>${n.mine ? '' : `<em>${roleText(n.actorRole)}</em>`}<time>${whenText(n.createdAt)}</time></span>
          <span class="np-msg">${esc(n.message)}</span>
        </span>
      </button></li>`;
    }).join('')}</ul>`;
  }
  $('#noticePop').innerHTML = `<div class="np-head"><b>알림</b><small>이 행사에서 수정된 내용 · 최근 30건</small></div>${body}`;
}

function renderUserPop() {
  const me = S().me || {};
  const name = me.name || me.loginId || '';
  const admin = me.role === 'ADMIN';
  $('#userPop').innerHTML = `
    <div class="up-head">
      <span class="avatar">${esc(name ? name[0].toUpperCase() : '?')}</span>
      <span><b>${esc(name)} 님</b><small>${esc(me.loginId || '')} · ${admin ? '운영자 · 모든 행사 관리' : '혼주 · 내 행사 관리'}</small></span>
    </div>
    <button type="button" class="up-item" data-um="settings">
      <svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/></svg>
      행사 설정
    </button>
    <button type="button" class="up-item danger" data-um="logout">
      <svg viewBox="0 0 24 24"><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9"/></svg>
      로그아웃
    </button>`;
}

function closePops() {
  $('#noticePop').hidden = true;
  $('#userPop').hidden = true;
  $('#bellBtn').setAttribute('aria-expanded', 'false');
  $('#userBtn').setAttribute('aria-expanded', 'false');
}

/* ---------- 이벤트 연결 ---------- */
$('#bellBtn').addEventListener('click', e => {
  e.stopPropagation();
  noticeState.prevSeen = getSeen();   // 이번에 열 때까지 안 읽은 것에 "새" 표시
  noticeActions.toggle();
});
$('#noticePop').addEventListener('click', e => {
  e.stopPropagation();
  const b = e.target.closest('[data-notice]');
  if (b) noticeActions.open(Number(b.dataset.notice));
});
$('#userBtn').addEventListener('click', e => {
  e.stopPropagation();
  const pop = $('#userPop');
  if (!pop.hidden) return closePops();
  closePops();
  renderUserPop();
  pop.hidden = false;
  $('#userBtn').setAttribute('aria-expanded', 'true');
});
$('#userPop').addEventListener('click', e => {
  e.stopPropagation();
  const b = e.target.closest('[data-um]');
  if (!b) return;
  closePops();
  if (b.dataset.um === 'settings') actions.setView('settings');
  if (b.dataset.um === 'logout') actions.logout();
});
document.addEventListener('click', closePops);
document.addEventListener('keydown', e => { if (e.key === 'Escape') closePops(); });
