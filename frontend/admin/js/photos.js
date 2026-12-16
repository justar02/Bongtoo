/* =========================================================
   관리자 웹: 결혼식 사진 · 봉봇(챗봇)
   - 사진 화면 : 하객이 QR 웹에서 올린 사진 보기 · 여러 장 선택해서 지우기 / 선택 다운로드 · 전체 ZIP 다운로드
   - 봉봇      : 오른쪽 아래 로봇 버튼. "결혼식에서 업로드된 사진 zip으로 줘" → 바로 다운로드
   admin.js 보다 먼저 불러와요. (store, S, actions 는 admin.js 것을 실행할 때 씀)

   파일 구성: 1. 상태 → 2. 화면 그리기 → 3. 동작 → 4. 봉봇 → 5. 이벤트 연결
   ========================================================= */

/* ===================== 1. 상태 ===================== */
const photoStore = createStore({
  eventId: null,
  list: null,            // 사진 목록 (null = 아직 안 불러옴)
  stats: null,           // { count, totalBytes, uploaders }
  storage: '',           // 저장소 이름 (예: S3 bongtoo-photos)
  selected: [],          // 선택한 사진 번호들
  lastPicked: null,      // Shift+클릭으로 범위 선택할 때 기준
  deleting: false,
});
const P = () => photoStore.get();
const chatStore = createStore({ open: false, busy: false, messages: [] });

const QUICK_SAYS = ['결혼식에서 업로드된 사진 zip으로 줘', '사진 몇 장이야?', '하객 몇 명 왔어?'];
const fmtBytes = n => (n >= 1 << 30 ? `${(n / (1 << 30)).toFixed(1)}GB` : n >= 1 << 20 ? `${(n / (1 << 20)).toFixed(1)}MB` : `${Math.round(n / 1024)}KB`);
const CHECK_SVG = '<svg viewBox="0 0 24 24"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>';

/* ===================== 2. 화면 그리기 ===================== */
function photosSkeleton() {
  return `
  <div class="head"><div><h1>결혼식 사진</h1><p id="phSub">하객이 QR 화면에서 올린 사진을 모아 봐요</p></div>
    <div class="acts">
      <button class="btn btn-line" data-act="photo-refresh"><img class="ic ic-sm" src="${img('refresh')}" alt="">새로고침</button>
      <button class="btn btn-primary" data-act="photo-zip"><img class="ic ic-sm" src="${img('nav-download')}" alt="" style="filter:brightness(0) invert(1)">전체 사진 ZIP 다운로드</button>
    </div></div>
  <div class="kpis ph-kpis" id="phKpis"></div>
  <div class="box">
    <div class="box-title ph-title"><span>사진 모아 보기<small id="phGridSub"></small></span>
      <span class="ph-tools" id="phTools"></span></div>
    <div id="phGallery"></div>
  </div>`;
}

function updatePhotos() {
  if (!$('#phKpis')) return;
  const p = P();
  if (!p.list) {
    $('#phGallery').innerHTML = '<p class="muted" style="padding:30px;text-align:center">사진을 불러오는 중이에요…</p>';
    return;
  }
  const st = p.stats || { count: 0, totalBytes: 0, uploaders: 0 };
  const last = p.list.length ? p.list[p.list.length - 1].createdAt : null;
  $('#phSub').textContent = `하객이 QR 화면에서 올린 사진을 모아 봐요 · 저장소: ${p.storage}`;
  const card = (t, val, unit, sub, color, soft, icon) => `<div class="box kpi"><div class="t">${t}</div>
    <div class="v" style="color:${color}">${val}<small>${unit}</small></div><div class="s">${sub}</div>
    <div class="i" style="background:${soft}"><img src="${img(icon)}" alt=""></div></div>`;
  $('#phKpis').innerHTML =
      card('모인 사진', won(st.count), '장', '하객 QR 화면 → 결혼식 사진 올리기', 'var(--primary)', '#EEF2FF', 'nav-photos-on')
    + card('사진 올린 하객', won(st.uploaders), '명', '이름을 적고 올린 하객 기준', '#12A38A', '#E3F6F2', 'users-gray')
    + card('사진 용량', fmtBytes(Number(st.totalBytes)), '', 'ZIP 다운로드 크기와 비슷해요', 'var(--navy)', '#F1F3F8', 'nav-download')
    + card('마지막 업로드', last ? last.slice(11, 16) : '-', '', last ? last.slice(0, 10) : '아직 사진이 없어요', '#B07D0A', '#FFF6DC', 'refresh');

  // 선택 도구: 선택한 게 있으면 "N장 선택됨 · 전체 선택 · 선택 해제 · 선택 삭제"
  const sel = new Set(p.selected), n = sel.size, all = p.list.length;
  $('#phGridSub').textContent = all ? `${all}장 · 올린 순서` : '';
  $('#phTools').innerHTML = !all ? '' : n
    ? `<b class="ph-count">${n}장 선택됨</b>
       ${n < all ? `<button class="btn btn-line btn-sm" data-act="photo-select-all">전체 선택</button>` : ''}
       <button class="btn btn-line btn-sm" data-act="photo-select-clear">선택 해제</button>
       <button class="btn btn-primary btn-sm" data-act="photo-zip-selected">선택 다운로드 (${n})</button>
       <button class="btn btn-danger btn-sm" data-act="photo-del-selected" ${p.deleting ? 'disabled' : ''}>${p.deleting ? '지우는 중…' : `선택 삭제 (${n})`}</button>`
    : `<span class="ph-hint">사진 왼쪽 위 동그라미를 눌러 여러 장 고를 수 있어요</span>
       <button class="btn btn-line btn-sm" data-act="photo-select-all">전체 선택</button>`;

  $('#phGallery').innerHTML = all ? `<div class="ph-gallery ${n ? 'selecting' : ''}">${p.list.map(x => `
    <figure class="ph ${sel.has(x.photoId) ? 'on' : ''}" data-act="photo-open" data-value="${x.photoId}">
      <img loading="lazy" src="${PhotoApi.imageUrl(p.eventId, x.photoId, true)}" alt="">
      <button class="ph-check" data-act="photo-select" data-value="${x.photoId}" aria-label="사진 선택">${CHECK_SVG}</button>
      <figcaption><b>${esc(x.uploaderName || '하객')}</b><small>${esc(x.createdAt.slice(5, 16))}</small></figcaption>
      <button class="ph-del" data-act="photo-del" data-value="${x.photoId}" title="사진 지우기" aria-label="사진 지우기">×</button>
    </figure>`).join('')}</div>`
    : `<div class="ph-empty"><img src="${img('nav-photos')}" alt=""><b>아직 올라온 사진이 없어요</b>
       <p>하객이 QR 접수 화면에서 <b>'결혼식 사진 올리기'</b>를 누르면 여기에 모여요.<br>접수 후 완료 화면에도 사진 올리기 버튼이 있어요.</p></div>`;
}

/* ===================== 3. 동작 ===================== */
const photoActions = {
  /** 사진 화면을 열거나 행사를 바꿨을 때 */
  async load(silent = true) {
    const id = S().eventId;
    if (!id) return;
    if (P().eventId !== id) photoStore.set({ eventId: id, list: null, stats: null, selected: [], lastPicked: null });
    try {
      const d = await PhotoApi.list(id);
      if (S().eventId !== id) return;
      const alive = new Set(d.photos.map(x => x.photoId));
      photoStore.set(s => ({ list: d.photos, stats: d.stats, storage: d.storage, selected: s.selected.filter(i => alive.has(i)) }));
      if (!silent) toast('새로고침했어요');
    } catch (e) {
      photoStore.set({ list: [] });
      toast(e.message, true);
    }
  },

  download(url) {
    const a = document.createElement('a');
    a.href = url;
    a.download = '';
    document.body.appendChild(a);
    a.click();
    a.remove();
  },

  zip() {
    const n = P().stats?.count ?? 0;
    toast(n ? `사진 ${n}장을 ZIP으로 묶어서 내려받아요` : '아직 사진이 없어요. 안내 파일만 들어 있어요');
    photoActions.download(PhotoApi.zipUrl(S().eventId));
  },

  /** 고른 사진만 ZIP 으로 */
  zipSelected() {
    const ids = P().selected;
    if (!ids.length) return toast('다운로드할 사진을 골라 주세요', true);
    toast(`고른 사진 ${ids.length}장을 ZIP으로 묶어서 내려받아요`);
    photoActions.download(PhotoApi.zipUrl(S().eventId, ids));
  },

  /** 한 장 선택/해제 (Shift 를 누른 채 누르면 그 사이를 한 번에) */
  toggle(photoId, shift) {
    const p = P(), ids = p.list.map(x => x.photoId);
    const sel = new Set(p.selected);
    if (shift && p.lastPicked != null && ids.includes(p.lastPicked)) {
      const [a, b] = [ids.indexOf(p.lastPicked), ids.indexOf(photoId)].sort((x, y) => x - y);
      ids.slice(a, b + 1).forEach(i => sel.add(i));
    } else if (sel.has(photoId)) {
      sel.delete(photoId);
    } else {
      sel.add(photoId);
    }
    photoStore.set({ selected: ids.filter(i => sel.has(i)), lastPicked: photoId });
  },
  selectAll() { photoStore.set({ selected: P().list.map(x => x.photoId) }); },
  clearSelection() { photoStore.set({ selected: [], lastPicked: null }); },

  /** 선택한 사진 여러 장 한 번에 지우기 */
  async removeSelected() {
    const ids = P().selected;
    if (!ids.length || P().deleting) return;
    if (!confirm(`선택한 사진 ${ids.length}장을 지울까요?\n저장소(S3)에서도 지워져서 되돌릴 수 없어요.`)) return;
    photoStore.set({ deleting: true });
    try {
      const { deleted } = await PhotoApi.removeMany(S().eventId, ids);
      photoStore.set({ selected: [], lastPicked: null });
      toast(`사진 ${deleted}장을 지웠어요`);
      await photoActions.load();
    } catch (e) {
      toast(e.message, true);
    } finally {
      photoStore.set({ deleting: false });
    }
  },

  async remove(photoId) {
    if (!confirm('이 사진을 지울까요?\n저장소(S3)에서도 지워져서 되돌릴 수 없어요.')) return;
    try {
      await PhotoApi.remove(S().eventId, photoId);
      closeModal();
      toast('사진을 지웠어요');
      await photoActions.load();
    } catch (e) { toast(e.message, true); }
  },

  /** 사진 누르기: 고르는 중이면 선택, 아니면 크게 보기 */
  open(photoId, shift) {
    const p = P();
    if (p.selected.length && !$('#modalRoot .ph-viewer')) return photoActions.toggle(photoId, shift);
    const i = p.list.findIndex(x => x.photoId === photoId);
    const x = p.list[i];
    if (!x) return;
    $('#modalRoot').innerHTML = `
      <div class="modal-back"><div class="modal ph-viewer">
        <img src="${PhotoApi.imageUrl(p.eventId, x.photoId, false)}" alt="">
        <div class="ph-v-bar">
          <span><b>${esc(x.uploaderName || '하객')}</b> · ${esc(x.createdAt)} · ${i + 1} / ${p.list.length}</span>
          <span class="ph-v-btns">
            ${i > 0 ? `<button class="btn btn-line btn-sm" data-act="photo-open" data-value="${p.list[i - 1].photoId}">‹ 이전</button>` : ''}
            ${i < p.list.length - 1 ? `<button class="btn btn-line btn-sm" data-act="photo-open" data-value="${p.list[i + 1].photoId}">다음 ›</button>` : ''}
            <a class="btn btn-line btn-sm" href="${PhotoApi.imageUrl(p.eventId, x.photoId, false)}" download="사진_${x.photoId}.jpg">내려받기</a>
            <button class="btn btn-danger btn-sm" data-act="photo-del" data-value="${x.photoId}">지우기</button>
            <button class="btn btn-line btn-sm" data-act="close-modal">닫기</button>
          </span>
        </div>
      </div></div>`;
  },
};

/* ===================== 4. 봉봇 ===================== */
function botSay(text, actions = []) {
  chatStore.set(s => ({ messages: [...s.messages, { from: 'bot', text, actions }] }));
}

function renderChat(c) {
  $('#botPanel').classList.toggle('open', c.open);
  $('#botFab').classList.toggle('hidden', c.open);
  $('#scrollFab').classList.toggle('bot-open', c.open);
  $('#botLog').innerHTML = c.messages.map(m => `
    <div class="msg ${m.from}">
      ${m.from === 'bot' ? `<img class="av" src="${img('bongbot-face')}" alt="">` : ''}
      <div class="bubble">${esc(m.text)}
        ${m.actions && m.actions.length ? `<div class="msg-acts">${m.actions.map(a => `<button class="btn btn-sm ${a.type === 'download' ? 'btn-primary' : 'btn-line'}"
          data-act="bot-action" data-type="${a.type}" data-url="${esc(a.url || '')}" data-label="${esc(a.label)}">${esc(a.label)}</button>`).join('')}</div>` : ''}
      </div>
    </div>`).join('') + (c.busy ? '<div class="msg bot"><img class="av" src="' + img('bongbot-face') + '" alt=""><div class="bubble typing"><i></i><i></i><i></i></div></div>' : '');
  $('#botLog').scrollTop = $('#botLog').scrollHeight;
  $('#botSend').disabled = c.busy;
}

const chat = {
  toggle(open) {
    chatStore.set({ open });
    if (open && !chatStore.get().messages.length) {
      const name = S().me?.name ? `${S().me.name} 님, ` : '';
      botSay(`${name}안녕하세요! 사진 도우미 봉봇이에요 🤖\n하객이 올린 결혼식 사진을 ZIP으로 모아 드리고, 사진 수와 접수 현황을 알려 드려요. 아래 버튼을 누르거나 편하게 말해 주세요.`);
    }
    if (open) setTimeout(() => $('#botInput').focus(), 50);
  },

  async send(text) {
    const msg = (text ?? $('#botInput').value).trim();
    if (!msg || chatStore.get().busy) return;
    if (!S().eventId) return botSay('먼저 왼쪽에서 행사를 골라 주세요.');
    $('#botInput').value = '';
    chatStore.set(s => ({ busy: true, messages: [...s.messages, { from: 'me', text: msg }] }));
    try {
      const d = await PhotoApi.chat(S().eventId, msg);
      chatStore.set({ busy: false });
      botSay(d.reply, d.actions);
      d.actions.filter(a => a.auto).forEach(a => chat.run(a));
    } catch (e) {
      chatStore.set({ busy: false });
      botSay(`앗, 처리하지 못했어요. ${e.message}`);
    }
  },

  /** 봉봇이 준 버튼 실행 */
  run(a) {
    ({
      'download': () => photoActions.download(a.url),
      'say': () => chat.send(a.label),
      'view': () => actions.setView(a.url),
    }[a.type] || (() => {}))();
  },
};

/* ===================== 5. 이벤트 연결 ===================== */
photoStore.subscribe(() => { if (S().view === 'photos') updatePhotos(); });
chatStore.subscribe(renderChat);

document.addEventListener('DOMContentLoaded', () => {
  $('#botQuick').innerHTML = QUICK_SAYS.map(t => `<button class="chip" data-bot-say="${esc(t)}">${esc(t)}</button>`).join('');
  $('#botFab').addEventListener('click', () => chat.toggle(true));
  $('#botClose').addEventListener('click', () => chat.toggle(false));
  $('#botForm').addEventListener('submit', e => { e.preventDefault(); chat.send(); });
  $('#botQuick').addEventListener('click', e => { const b = e.target.closest('[data-bot-say]'); if (b) chat.send(b.dataset.botSay); });
  $('#botLog').addEventListener('click', e => {
    const b = e.target.closest('[data-act="bot-action"]');
    if (b) { e.stopPropagation(); chat.run({ type: b.dataset.type, url: b.dataset.url, label: b.dataset.label }); }
  });
  // Esc: 선택 해제
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape' && S().view === 'photos' && P().selected.length && !$('#modalRoot .modal')) photoActions.clearSelection();
  });
  renderChat(chatStore.get());
});
