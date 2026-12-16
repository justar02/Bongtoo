/* =========================================================
   하객 감사 카드 (휴대폰 · 로그인 없음)
   주소: thanks/index.html?t=하객별코드   ← 감사 문자 맨 아래 링크
   화면: 감사 카드 → (신랑·신부가 사진 공개를 켰으면) 결혼식 사진 보기 · ZIP 받기
   ========================================================= */
const store = createStore({
  token: param('t'),
  card: null,        // { name, side, eventTitle, eventType, eventAt, venueName, message, photoPublic, photoCount }
  error: null,
  view: 'card',      // card | photos
  photos: null,
  selecting: false,  // 사진 고르기 모드
  picked: [],        // 고른 사진 번호
});
const S = () => store.get();
const LOGO = img('logo-envelope');
const CHECK = '<svg viewBox="0 0 24 24"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>';

/** "김신랑♥이신부 결혼식" → "김신랑 ♥ 이신부" */
const couple = title => String(title || '').replace(/\s*(결혼식|장례식)\s*$/, '').replace(/\s*[♥♡❤]\s*/g, ' ♥ ').trim();

function render(s) {
  const app = $('#app');
  if (s.error) {
    app.innerHTML = `<div class="t-msgbox"><img src="${LOGO}" alt=""><b>감사 카드를 열 수 없어요</b><span>${esc(s.error)}</span></div>`;
    return;
  }
  if (!s.card) return;
  const c = s.card, wedding = c.eventType !== 'FUNERAL';
  document.title = `${couple(c.eventTitle)} · 감사 카드`;
  if (s.view === 'photos') {
    const picked = new Set(s.picked), n = picked.size, list = s.photos || [];
    const tile = p => s.selecting
      ? `<button class="ph ${picked.has(p.photoId) ? 'on' : ''}" data-act="pick" data-value="${p.photoId}" aria-pressed="${picked.has(p.photoId)}" aria-label="사진 고르기">
           <img loading="lazy" src="${ThanksCardApi.imageUrl(s.token, p.photoId, true)}" alt=""><span class="p-check">${CHECK}</span></button>`
      : `<a href="${ThanksCardApi.imageUrl(s.token, p.photoId)}" target="_blank" rel="noopener" aria-label="사진 크게 보기${p.uploaderName ? ` · ${esc(p.uploaderName)} 님이 올림` : ''}">
           <img loading="lazy" src="${ThanksCardApi.imageUrl(s.token, p.photoId, true)}" alt=""></a>`;
    app.innerHTML = `<div class="p-head"><button data-act="back" aria-label="감사 카드로 돌아가기">‹</button><b>결혼식 사진</b>
        ${list.length ? `<button class="p-sel ${s.selecting ? 'on' : ''}" data-act="select">${s.selecting ? '취소' : '선택'}</button>` : `<small>${won(c.photoCount)}장</small>`}</div>
      ${s.selecting ? `<div class="p-tools"><span><b>${n}장</b> 골랐어요</span><span class="sp"></span>
          <button data-act="pick-all">${n === list.length ? '모두 해제' : '모두 선택'}</button></div>`
        : list.length ? `<div class="p-tools"><span>사진을 누르면 크게 볼 수 있어요 · 원하는 사진만 받으려면 <b>선택</b></span></div>` : ''}
      ${!s.photos ? '<p class="t-hint">사진을 불러오는 중이에요…</p>'
        : !list.length ? '<div class="t-msgbox"><b>아직 올라온 사진이 없어요</b></div>'
        : `<div class="p-grid">${list.map(tile).join('')}</div>`}
      ${!list.length ? '' : `<div class="p-bottom">${s.selecting
        ? `<a class="btn btn-primary ${n ? '' : 'dis'}" href="${n ? ThanksCardApi.zipUrl(s.token, [...picked]) : '#'}" data-act="dl-picked" aria-disabled="${!n}">${n ? `선택한 ${n}장 받기` : '받을 사진을 골라 주세요'}</a>`
        : `<a class="btn btn-primary" href="${ThanksCardApi.zipUrl(s.token)}">사진 전체 ZIP 받기 · ${won(list.length)}장</a>`}</div>`}`;
    return;
  }
  const photoBtns = c.photoPublic && wedding
    ? `<button class="btn btn-primary" data-act="photos">결혼식 사진 보기 · ${won(c.photoCount)}장</button>
       <a class="btn btn-gray" href="${ThanksCardApi.zipUrl(s.token)}">사진 전체 ZIP 받기</a>` : '';
  app.innerHTML = `<article class="t-card">
      <div class="t-who"><img src="${LOGO}" alt="">${esc(wedding ? couple(c.eventTitle) : c.eventTitle)}</div>
      <div class="t-when">${esc(fmtEventAt(c.eventAt))} · ${esc(c.venueName)}</div>
      <h1 class="t-title">${esc(c.name)} 님,<br>${wedding ? '와 주셔서 고맙습니다' : '함께해 주셔서 고맙습니다'}</h1>
      <p class="t-msg">${esc(c.message)}</p>
      ${photoBtns}
      <div class="t-foot"><img src="${LOGO}" alt="">bongtoo</div>
    </article>
    ${c.photoPublic && wedding && c.photoCount > 30 ? '<p class="t-hint">ZIP 파일은 용량이 커요. 와이파이에서 받는 걸 추천해요.</p>' : ''}`;
}

const actions = {
  async init() {
    if (!S().token) return store.set({ error: '받은 문자의 링크를 다시 눌러 주세요.' });
    try {
      store.set({ card: await ThanksCardApi.get(S().token) });
    } catch (e) {
      store.set({ error: e.message });
    }
  },
  async openPhotos() {
    store.set({ view: 'photos', selecting: false, picked: [] });
    scrollTo(0, 0);
    history.pushState({ v: 'photos' }, '');
    if (S().photos) return;
    try { store.set({ photos: await ThanksCardApi.photos(S().token) }); }
    catch (e) { toast(e.message, true); store.set({ view: 'card' }); }
  },
};

on(document.body, 'click', '[data-act]', (e, el) => {
  const v = el.dataset.value;
  ({
    photos: () => actions.openPhotos(),
    back: () => history.back(),
    select: () => store.set(s => ({ selecting: !s.selecting, picked: [] })),
    pick: () => store.set(s => {
      const id = Number(v), set = new Set(s.picked);
      set.has(id) ? set.delete(id) : set.add(id);
      return { picked: [...set] };
    }),
    'pick-all': () => store.set(s => ({ picked: s.picked.length === s.photos.length ? [] : s.photos.map(p => p.photoId) })),
    'dl-picked': () => { if (!S().picked.length) e.preventDefault(); else toast(`${S().picked.length}장을 ZIP 으로 받고 있어요`); },
  }[el.dataset.act] || (() => {}))();
});
addEventListener('popstate', () => { store.set({ view: 'card' }); scrollTo(0, 0); });   // 휴대폰 뒤로 가기 → 카드

store.subscribe(render);
actions.init();
