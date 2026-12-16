/* =====================================================================
 * 행사 장소 · 주소 검색 창 (행사 설정 · 새 행사 만들기에서 사용)
 *  ① 식장 이름으로 찾기 : 서버 /api/admin/places → 카카오 로컬 키워드 검색
 *                         (예: "더채플앳청담" → 장소명 + 도로명 주소)
 *  ② 도로명 주소로 찾기 : 카카오(다음) 우편번호 서비스 — 키 없이 항상 사용 가능
 *  고르면 onPick({ name, address }) 로 돌려줘요 (name 은 없을 수도 있음)
 * ===================================================================== */

const PlaceApi = {
  search: q => http(`/api/admin/places?q=${encodeURIComponent(q)}`),   // { ready, data:[{name, roadAddress, address, phone, category}], message }
};

const POSTCODE_SRC = 'https://t1.daumcdn.net/mapjsapi/bundle/postcode/prod/postcode.v2.js';
let postcodeLoading = null;
function loadPostcode() {
  if (window.daum && window.daum.Postcode) return Promise.resolve();
  if (!postcodeLoading) {
    postcodeLoading = new Promise((ok, fail) => {
      const s = document.createElement('script');
      s.src = POSTCODE_SRC;
      s.onload = ok;
      s.onerror = () => { postcodeLoading = null; fail(new Error('주소 검색을 불러오지 못했어요. 인터넷 연결을 확인해 주세요.')); };
      document.head.appendChild(s);
    });
  }
  return postcodeLoading;
}

/**
 * @param {{ query?: string, onPick: (p: {name: string, address: string}) => void }} opt
 */
function openPlaceSearch(opt) {
  closePlaceSearch();
  const root = document.createElement('div');
  root.id = 'placeRoot';
  root.className = 'modal-back place-back';
  root.innerHTML = `
    <div class="modal place-modal" role="dialog" aria-modal="true" aria-labelledby="plTitle">
      <div class="modal-head">
        <div><h3 id="plTitle">장소 · 주소 검색</h3>
          <p class="muted" style="font-size:12px;margin-top:4px">식장 이름이나 도로명 주소로 찾아 고르면 장소와 주소가 자동으로 들어가요</p></div>
        <button type="button" class="x-btn" data-pl="close"><img class="ic ic-sm" src="${img('x-navy')}" alt="닫기"></button>
      </div>
      <div class="pl-tabs" role="tablist">
        <button type="button" role="tab" data-pl="tab" data-tab="name" class="on">식장 이름으로 찾기</button>
        <button type="button" role="tab" data-pl="tab" data-tab="road">도로명 주소로 찾기</button>
      </div>
      <div class="pl-pane" data-pane="name">
        <form class="pl-search" id="plForm">
          <input class="input" id="plQ" placeholder="예: 더채플앳청담, 가천대 웨딩홀, 서울대병원 장례식장" autocomplete="off">
          <button class="btn btn-primary" type="submit">검색</button>
        </form>
        <div class="pl-result" id="plResult"><p class="pl-hint">식장(예식장·장례식장) 이름을 입력하고 검색을 눌러 주세요</p></div>
      </div>
      <div class="pl-pane" data-pane="road" hidden>
        <div class="pl-post" id="plPost"><p class="pl-hint">주소 검색을 불러오는 중…</p></div>
      </div>
    </div>`;
  document.body.appendChild(root);

  const done = p => { closePlaceSearch(); opt.onPick(p); };

  const showTab = tab => {
    root.querySelectorAll('[data-pl="tab"]').forEach(b => b.classList.toggle('on', b.dataset.tab === tab));
    root.querySelectorAll('.pl-pane').forEach(p => { p.hidden = p.dataset.pane !== tab; });
    if (tab === 'road') mountPostcode();
    else root.querySelector('#plQ').focus();
  };

  let mounted = false;
  const mountPostcode = async () => {
    if (mounted) return;
    const box = root.querySelector('#plPost');
    try {
      await loadPostcode();
      mounted = true;
      box.innerHTML = '';
      new daum.Postcode({
        width: '100%', height: '100%',
        oncomplete: d => {
          // 도로명 주소 우선, 건물명(예식장 이름)이 있으면 장소로 같이 넘김
          const road = d.roadAddress || d.autoRoadAddress || d.jibunAddress || d.address;
          done({ name: d.buildingName || '', address: road });
        },
      }).embed(box, { autoClose: false, q: root.querySelector('#plQ').value.trim() });
    } catch (e) {
      box.innerHTML = `<p class="pl-hint err">${esc(e.message)}</p>`;
    }
  };

  const result = root.querySelector('#plResult');
  let found = [];
  const search = async () => {
    const q = root.querySelector('#plQ').value.trim();
    if (q.length < 2) { result.innerHTML = '<p class="pl-hint err">두 글자 이상 입력해 주세요</p>'; return; }
    result.innerHTML = '<p class="pl-hint">찾는 중…</p>';
    let r;
    try { r = await PlaceApi.search(q); } catch (e) { result.innerHTML = `<p class="pl-hint err">${esc(e.message)}</p>`; return; }
    if (r.ready === false) {
      result.innerHTML = `<p class="pl-hint err">${esc(r.message || '장소 이름 검색을 사용할 수 없어요')}</p>
        <p class="pl-hint"><button type="button" class="btn btn-line" data-pl="tab" data-tab="road">도로명 주소로 찾기</button></p>`;
      return;
    }
    found = r.data || [];
    if (!found.length) {
      result.innerHTML = `<p class="pl-hint">"${esc(q)}" 검색 결과가 없어요. 이름을 줄이거나 <button type="button" class="link-btn" data-pl="tab" data-tab="road">도로명 주소로 찾기</button>를 이용해 주세요</p>`;
      return;
    }
    result.innerHTML = `<ul class="pl-list">${found.map((p, i) => `
      <li><button type="button" class="pl-item" data-pl="pick" data-i="${i}">
        <span class="pl-name">${esc(p.name)}${p.category ? `<em>${esc(p.category)}</em>` : ''}</span>
        <span class="pl-addr"><b>도로명</b>${esc(p.roadAddress || '-')}</span>
        ${p.address ? `<span class="pl-addr sub"><b>지번</b>${esc(p.address)}</span>` : ''}
        ${p.phone ? `<span class="pl-addr sub"><b>전화</b>${esc(p.phone)}</span>` : ''}
      </button></li>`).join('')}</ul>
      <p class="pl-src">장소 정보: 카카오</p>`;
  };

  root.querySelector('#plForm').addEventListener('submit', e => { e.preventDefault(); search(); });
  root.addEventListener('click', e => {
    if (e.target === root) return closePlaceSearch();          // 바깥 누르면 닫기
    const b = e.target.closest('[data-pl]');
    if (!b) return;
    if (b.dataset.pl === 'close') closePlaceSearch();
    if (b.dataset.pl === 'tab') showTab(b.dataset.tab);
    if (b.dataset.pl === 'pick') {
      const p = found[Number(b.dataset.i)];
      if (p) done({ name: p.name, address: p.roadAddress || p.address });
    }
  });

  const q = root.querySelector('#plQ');
  q.value = (opt.query || '').trim();
  q.focus();
  if (q.value.length >= 2) search();
}

function closePlaceSearch() {
  const r = document.getElementById('placeRoot');
  if (r) r.remove();
}

document.addEventListener('keydown', e => {
  if (e.key === 'Escape' && document.getElementById('placeRoot')) { e.stopImmediatePropagation(); closePlaceSearch(); }
}, true);

/** 장소·주소 입력칸 옆 "검색" 버튼에서 부르기: 장소칸 글자로 바로 검색, 고르면 두 칸 채움 */
function pickPlaceInto(placeSel, addrSel) {
  const placeEl = $(placeSel), addrEl = $(addrSel);
  openPlaceSearch({
    query: placeEl.value,
    onPick: p => {
      if (p.name) placeEl.value = p.name;
      addrEl.value = p.address || '';
      toast(p.name ? `${p.name} · 주소를 넣었어요` : '주소를 넣었어요');
      (p.name ? addrEl : placeEl).focus();
    },
  });
}
