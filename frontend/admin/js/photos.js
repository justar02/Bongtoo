/* =========================================================
   관리자 웹: 결혼식 사진 · AI 웨딩 영상 · 봉봇(챗봇)
   - 사진 화면 : 하객이 QR 웹에서 올린 사진 보기 · 지우기 · 전체 ZIP 다운로드
   - AI 영상   : 흐린/비슷한 사진은 빼고 골라서 결혼식 분위기 영상으로 (서버 ffmpeg)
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
  video: null,           // { state, progress, message, summary, finishedAt }
  videoVer: 0,           // 새 영상이 나오면 바꿔서 <video> 다시 불러오기
});
const P = () => photoStore.get();
const chatStore = createStore({ open: false, busy: false, messages: [] });
let videoTimer = null;

const QUICK_SAYS = ['결혼식에서 업로드된 사진 zip으로 줘', '사진으로 영상 만들어줘', '사진 몇 장이야?'];
const fmtBytes = n => (n >= 1 << 30 ? `${(n / (1 << 30)).toFixed(1)}GB` : n >= 1 << 20 ? `${(n / (1 << 20)).toFixed(1)}MB` : `${Math.round(n / 1024)}KB`);

/* ===================== 2. 화면 그리기 ===================== */
function photosSkeleton() {
  return `
  <div class="head"><div><h1>결혼식 사진</h1><p id="phSub">하객이 QR 화면에서 올린 사진을 모아 봐요</p></div>
    <div class="acts">
      <button class="btn btn-line" data-act="photo-refresh"><img class="ic ic-sm" src="${img('refresh')}" alt="">새로고침</button>
      <button class="btn btn-primary" data-act="photo-zip"><img class="ic ic-sm" src="${img('nav-download')}" alt="" style="filter:brightness(0) invert(1)">전체 사진 ZIP 다운로드</button>
    </div></div>
  <div class="kpis ph-kpis" id="phKpis"></div>
  <div class="box ai-video" id="aiVideo"></div>
  <div class="box">
    <div class="box-title"><span>사진 모아 보기<small id="phGridSub"></small></span></div>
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
  $('#phSub').textContent = `하객이 QR 화면에서 올린 사진을 모아 봐요 · 저장소: ${p.storage}`;
  const v = p.video || { state: 'IDLE' };
  const vLabel = { IDLE: '아직 없음', RUNNING: `만드는 중 ${v.progress}%`, DONE: '완성', FAILED: '실패' }[v.state];
  const card = (t, val, unit, sub, color, soft, icon) => `<div class="box kpi"><div class="t">${t}</div>
    <div class="v" style="color:${color}">${val}<small>${unit}</small></div><div class="s">${sub}</div>
    <div class="i" style="background:${soft}"><img src="${img(icon)}" alt=""></div></div>`;
  $('#phKpis').innerHTML =
      card('모인 사진', won(st.count), '장', '하객 QR 화면 → 결혼식 사진 올리기', 'var(--primary)', '#EEF2FF', 'nav-photos-on')
    + card('사진 올린 하객', won(st.uploaders), '명', '이름을 적고 올린 하객 기준', '#12A38A', '#E3F6F2', 'users-gray')
    + card('사진 용량', fmtBytes(Number(st.totalBytes)), '', 'ZIP 다운로드 크기와 비슷해요', 'var(--navy)', '#F1F3F8', 'nav-download')
    + card('AI 웨딩 영상', vLabel, '', v.finishedAt ? `${v.finishedAt} 완성` : '아래에서 만들 수 있어요', v.state === 'DONE' ? '#1E9E62' : v.state === 'FAILED' ? 'var(--red)' : '#B07D0A', '#FFF6DC', 'refresh');

  renderVideoBox(p, st.count);

  $('#phGridSub').textContent = p.list.length ? `${p.list.length}장 · 올린 순서` : '';
  $('#phGallery').innerHTML = p.list.length ? `<div class="ph-gallery">${p.list.map(x => `
    <figure class="ph" data-act="photo-open" data-value="${x.photoId}">
      <img loading="lazy" src="${PhotoApi.imageUrl(p.eventId, x.photoId, true)}" alt="">
      <figcaption><b>${esc(x.uploaderName || '하객')}</b><small>${esc(x.createdAt.slice(5, 16))}</small></figcaption>
      <button class="ph-del" data-act="photo-del" data-value="${x.photoId}" title="사진 지우기" aria-label="사진 지우기">×</button>
    </figure>`).join('')}</div>`
    : `<div class="ph-empty"><img src="${img('nav-photos')}" alt=""><b>아직 올라온 사진이 없어요</b>
       <p>하객이 QR 접수 화면에서 <b>'결혼식 사진 올리기'</b>를 누르면 여기에 모여요.<br>접수 후 완료 화면에도 사진 올리기 버튼이 있어요.</p></div>`;
}

function renderVideoBox(p, count) {
  const v = p.video || { state: 'IDLE', progress: 0, message: '' };
  const intro = `<div class="av-intro"><span class="av-badge">AI</span><div><b>AI 웨딩 영상</b>
    <p>AI가 모든 사진의 선명도·밝기·비슷한 정도를 살펴서 흐린 사진, 너무 어두운 사진, 연사로 찍힌 비슷한 사진은 빼고
    예식 흐름이 고르게 담기도록 골라요. 따뜻한 색감, 천천히 움직이는 화면, 부드러운 전환, 오프닝·엔딩 카드와 잔잔한 배경음을 넣어 영상으로 만들어요.</p></div></div>`;
  let body;
  if (v.state === 'RUNNING') {
    body = `<div class="av-run"><div class="av-bar"><i style="width:${v.progress}%"></i></div>
      <p><b>${v.progress}%</b> · ${esc(v.message)}</p><small class="muted">사진 수에 따라 몇 분 걸려요. 다른 화면을 봐도 계속 만들어져요.</small></div>`;
  } else if (v.state === 'DONE') {
    const s = v.summary || {};
    const chips = s.total ? [
      `전체 ${s.total}장 중 <b>${s.used}장 사용</b>`,
      s.excludedBlurry ? `흐린 사진 ${s.excludedBlurry}장 제외` : '',
      s.excludedSimilar ? `비슷한 사진 ${s.excludedSimilar}장 제외` : '',
      s.excludedDark ? `어둡거나 밝은 사진 ${s.excludedDark}장 제외` : '',
      s.excludedForLength ? `길이 조절로 ${s.excludedForLength}장 제외` : '',
      s.seconds ? `${s.seconds}초` : '', s.music || '',
    ].filter(Boolean).map(t => `<span>${t}</span>`).join('') : '';
    body = `<div class="av-done">
      <video controls preload="metadata" src="${PhotoApi.videoUrl(p.eventId, true)}&v=${p.videoVer}#t=1"></video>
      <div class="av-side"><p class="av-msg">${esc(v.message)}</p><div class="av-chips">${chips}</div>
        <div class="av-btns"><button class="btn btn-primary" data-act="video-download">영상 다운로드</button>
        <button class="btn btn-line" data-act="video-start">다시 만들기</button></div></div></div>`;
  } else {
    const fail = v.state === 'FAILED' ? `<p class="av-fail">${esc(v.message)}</p>` : '';
    const few = count < 3;
    body = `${fail}<div class="av-start"><button class="btn btn-primary" data-act="video-start" ${few ? 'disabled' : ''}>AI 영상 만들기</button>
      <small class="muted">${few ? `사진이 3장 이상 모이면 만들 수 있어요 (지금 ${count}장)` : `사진 ${count}장으로 만들어요 · 봉봇에게 "영상 만들어줘"라고 말해도 돼요`}</small></div>`;
  }
  // 재생 중인 영상이 다시 그려져서 멈추지 않게, 내용이 바뀔 때만 다시 그림
  const html = intro + body;
  if ($('#aiVideo').dataset.html !== html) { $('#aiVideo').innerHTML = html; $('#aiVideo').dataset.html = html; }
}

/* ===================== 3. 동작 ===================== */
const photoActions = {
  /** 사진 화면을 열거나 행사를 바꿨을 때 */
  async load(silent = true) {
    const id = S().eventId;
    if (!id) return;
    if (P().eventId !== id) photoStore.set({ eventId: id, list: null, stats: null, video: null });
    try {
      const [d, video] = await Promise.all([PhotoApi.list(id), PhotoApi.videoStatus(id)]);
      if (S().eventId !== id) return;
      photoStore.set({ list: d.photos, stats: d.stats, storage: d.storage, video });
      if (video.state === 'RUNNING') photoActions.pollVideo();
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

  async remove(photoId) {
    if (!confirm('이 사진을 지울까요?\n저장소(S3)에서도 지워져서 되돌릴 수 없어요.')) return;
    try {
      await PhotoApi.remove(S().eventId, photoId);
      closeModal();
      toast('사진을 지웠어요');
      await photoActions.load();
    } catch (e) { toast(e.message, true); }
  },

  open(photoId) {
    const p = P(), i = p.list.findIndex(x => x.photoId === photoId);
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

  async startVideo() {
    try {
      const video = await PhotoApi.videoStart(S().eventId);
      photoStore.set({ video });
      toast('AI 웨딩 영상을 만들기 시작했어요');
      photoActions.pollVideo();
      return true;
    } catch (e) { toast(e.message, true); return false; }
  },

  /** 3초마다 진행 상황 확인 → 끝나면 봉봇이 알려 줌 */
  pollVideo() {
    clearInterval(videoTimer);
    const id = S().eventId;
    videoTimer = setInterval(async () => {
      try {
        const video = await PhotoApi.videoStatus(id);
        if (S().eventId !== id) return clearInterval(videoTimer);
        photoStore.set({ video });
        if (video.state !== 'RUNNING') {
          clearInterval(videoTimer);
          if (video.state === 'DONE') {
            photoStore.set(s => ({ videoVer: s.videoVer + 1 }));
            botSay(`🎬 AI 웨딩 영상이 완성됐어요! ${video.message}`, [
              { type: 'download', label: '영상 다운로드', url: PhotoApi.videoUrl(id) },
              { type: 'play', label: '바로 보기', url: PhotoApi.videoUrl(id, true) },
            ]);
            toast('AI 웨딩 영상이 완성됐어요');
          } else {
            botSay(video.message);
          }
        }
      } catch (e) { clearInterval(videoTimer); }
    }, 3000);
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
      botSay(`${name}안녕하세요! 사진·영상 도우미 봉봇이에요 🤖\n하객이 올린 결혼식 사진을 ZIP으로 모아 드리거나, AI 웨딩 영상을 만들어 드려요. 아래 버튼을 누르거나 편하게 말해 주세요.`);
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
      'play': () => window.open(a.url, '_blank'),
      'video-status': () => { if (S().view !== 'photos') actions.setView('photos'); photoActions.load().then(() => photoActions.pollVideo()); },
      'video-start': () => photoActions.startVideo().then(ok => ok && botSay('AI 웨딩 영상을 다시 만들기 시작했어요. 다 되면 알려 드릴게요!')),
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
  renderChat(chatStore.get());
});
