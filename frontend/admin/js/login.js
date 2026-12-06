/* =========================================================
   관리자 로그인 · 회원가입 · 가입 완료 화면
   파일 구성: 1. 상태 → 2. 화면 그리기 → 3. 동작(서버 호출) → 4. 이벤트 연결
   ========================================================= */

/* ===================== 1. 상태 ===================== */
const store = createStore({
  view: 'v-login',                 // v-login | v-signup | v-done
  loginError: '',
  signup: { name: '', loginId: '', password: '', password2: '', agree1: false, agree2: false },
  idCheck: { checkedId: '', ok: null, message: '' },   // 중복 확인 결과
  done: null,                      // { name, loginId }
});
const S = () => store.get();
const setSignup = patch => store.set(s => ({ signup: { ...s.signup, ...patch } }));

const pwRules = pw => ({ len: pw.length >= 8, eng: /[A-Za-z]/.test(pw), num: /\d/.test(pw) });
function signupReady(s) {
  const f = s.signup;
  return f.name.trim() && s.idCheck.ok && s.idCheck.checkedId === f.loginId.trim()
    && Object.values(pwRules(f.password)).every(Boolean) && f.password === f.password2 && f.agree1 && f.agree2;
}

/* ===================== 2. 화면 그리기 ===================== */
function render(s) {
  ['v-login', 'v-signup', 'v-done'].forEach(v => $('#' + v).classList.toggle('hidden', v !== s.view));

  // 로그인 오류
  $('#lErr').classList.toggle('hidden', !s.loginError);
  $('#lErr span').textContent = s.loginError;
  $('#lPw').classList.toggle('err', !!s.loginError);

  // 회원가입: 아이디 확인 메시지
  const idMsg = $('#sIdMsg');
  idMsg.classList.toggle('hidden', !s.idCheck.message);
  idMsg.className = 'help ' + (s.idCheck.ok ? 'ok' : 'err') + (s.idCheck.message ? '' : ' hidden');
  idMsg.textContent = (s.idCheck.ok ? '✓ ' : '') + s.idCheck.message;

  // 비밀번호 규칙
  const r = pwRules(s.signup.password);
  $$('#pwRules .rule').forEach(el => {
    const ok = r[el.dataset.r];
    el.classList.toggle('ok', ok);
    el.textContent = (ok ? '✓ ' : '✕ ') + el.dataset.label;
  });
  const m = $('#sPw2Msg');
  if (s.signup.password2) {
    const same = s.signup.password === s.signup.password2;
    m.className = 'help ' + (same ? 'ok' : 'err');
    m.textContent = same ? '✓ 비밀번호가 일치해요.' : '비밀번호가 일치하지 않아요.';
  } else m.className = 'help hidden';

  $('#agAll').checked = s.signup.agree1 && s.signup.agree2;
  $$('.ag')[0].checked = s.signup.agree1;
  $$('.ag')[1].checked = s.signup.agree2;
  $('#signupBtn').disabled = !signupReady(s);

  // 가입 완료
  if (s.done) {
    $('#doneDesc').textContent = `${s.done.name} 님, 이제 첫 행사를 만들어 볼까요?`;
    $('#doneId').innerHTML = `아이디 <b class="blue">${esc(s.done.loginId)}</b> 로 로그인됐어요`;
  }
}

/* ===================== 3. 동작 ===================== */
/** 로그인 후 이동할 화면: ?next=approve.html?code=1234 처럼 같은 폴더 화면만 허용 */
const nextPage = () => {
  const n = param('next');
  return n && /^[\w-]+\.html(\?[\w=&%-]*)?$/.test(n) ? n : 'index.html';
};

const actions = {
  async checkLoggedIn() {
    try { await AuthService.me(); location.replace(nextPage()); } catch (e) { /* 로그인 안 됨 → 그대로 */ }
  },
  async login() {
    store.set({ loginError: '' });
    try {
      await AuthService.login($('#lId').value.trim(), $('#lPw').value);
      location.href = nextPage();
    } catch (e) {
      store.set({ loginError: e.status === 401 ? '아이디 또는 비밀번호가 맞지 않아요. 다시 확인해 주세요.' : e.message });
    }
  },
  async checkId() {
    const id = S().signup.loginId.trim();
    try {
      const available = await AuthService.checkId(id);
      store.set({ idCheck: { checkedId: id, ok: available, message: available ? '사용할 수 있는 아이디예요.' : '이미 사용 중인 아이디예요.' } });
    } catch (e) {
      store.set({ idCheck: { checkedId: '', ok: false, message: e.message } });
    }
  },
  async signup() {
    if (!signupReady(S())) return;
    const f = S().signup;
    try {
      const done = await AuthService.signup({ name: f.name.trim(), loginId: f.loginId.trim(), password: f.password });
      store.set({ view: 'v-done', done });
    } catch (e) { toast(e.message, true); }
  },
};

/* ===================== 4. 이벤트 연결 ===================== */
$('#loginForm').addEventListener('submit', e => { e.preventDefault(); actions.login(); });
$('#signupForm').addEventListener('submit', e => { e.preventDefault(); actions.signup(); });
$('#toSignup').onclick = () => store.set({ view: 'v-signup' });
$('#toLogin').onclick = () => store.set({ view: 'v-login' });
$('#checkIdBtn').onclick = () => actions.checkId();
$$('[data-eye]').forEach(b => b.onclick = () => { const i = $('#' + b.dataset.eye); i.type = i.type === 'password' ? 'text' : 'password'; });

$('#sName').addEventListener('input', e => setSignup({ name: e.target.value }));
$('#sId').addEventListener('input', e => { setSignup({ loginId: e.target.value }); store.set({ idCheck: { checkedId: '', ok: null, message: '' } }); });
$('#sPw').addEventListener('input', e => setSignup({ password: e.target.value }));
$('#sPw2').addEventListener('input', e => setSignup({ password2: e.target.value }));
$('#agAll').addEventListener('change', e => setSignup({ agree1: e.target.checked, agree2: e.target.checked }));
$$('.ag')[0].addEventListener('change', e => setSignup({ agree1: e.target.checked }));
$$('.ag')[1].addEventListener('change', e => setSignup({ agree2: e.target.checked }));
$$('#pwRules .rule').forEach(el => el.dataset.label = el.textContent);

/* ===================== 시작 ===================== */
store.subscribe(render);
render(S());
actions.checkLoggedIn();
