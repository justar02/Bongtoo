# 봉투(BONGTOO) × Supabase 따라 하기

백엔드 서버 없이 **Supabase(로그인 + PostgreSQL DB)** 만으로 회원가입 → 로그인 → 대시보드까지 동작시키는 방법이에요.
순서대로 한 단계씩만 하면 돼요.

```
Bongtoo/
├─ supabase/
│  ├─ 01_schema.sql          ← STEP 2 에서 실행 (테이블 + 자동 생성 트리거 + RLS)
│  ├─ 02_sample_data.sql     ← STEP 6 에서 실행 (테스트 하객 데이터, 선택)
│  └─ README.md              ← 지금 이 파일
└─ frontend/
   ├─ supabase-login.html        ← 로그인 · 회원가입 화면
   ├─ supabase-dashboard.html    ← 대시보드 화면
   └─ js/
      ├─ supabase-client.js      ← ★ STEP 3 에서 URL·키 2줄만 수정
      └─ pages/
         ├─ supabase-login.js
         └─ supabase-dashboard.js
```

---

## STEP 1. Supabase 프로젝트 만들기

1. https://supabase.com 접속 → **Start your project** → GitHub 계정으로 로그인
2. **New project** 클릭
   - Name: `bongtoo`
   - Database Password: 아무거나 강하게 (따로 메모해 두기, 코드에는 안 써요)
   - Region: **Northeast Asia (Seoul)**
3. 1~2분 기다리면 프로젝트가 만들어져요.

## STEP 2. 테이블 만들기 (SQL 실행)

1. 왼쪽 메뉴 **SQL Editor** → **New query**
2. `supabase/01_schema.sql` 파일 내용을 **전부 복사 → 붙여넣기 → Run**
3. 아래에 `Success. No rows returned` 가 나오면 성공!
4. 왼쪽 **Table Editor** 에 `profiles`, `events`, `guest_records` 3개가 보이는지 확인

> 여러 번 실행해도 괜찮게 만들어 뒀어요. 에러가 나면 메시지를 그대로 복사해서 물어보세요.

**이 SQL이 해 주는 일**

| 이름 | 하는 일 |
|---|---|
| `profiles` | 회원 이름·연락처 (Supabase 로그인 계정 `auth.users` 와 1:1) |
| `events` | 결혼식 행사 (신랑·신부 이름, 예식 일시, 식권 준비 수량) |
| `guest_records` | 하객 접수 (이름, 소속, 신랑측/신부측, 금액, 봉투/이체, 접수 경로, 식권, 봉투 대조) |
| `handle_new_user` 트리거 | **회원가입하는 순간** profiles 1줄 + 기본 행사 1개 자동 생성 |
| `assign_receipt_no` 트리거 | 접수 번호 자동 부여: 태블릿·관리자 `#001~`, QR 웹 `#5001~` |
| RLS 정책 | 로그인한 사람은 **자기 행사 데이터만** 보고 고칠 수 있음 |

## STEP 3. 프론트에 URL·키 넣기

1. Supabase 왼쪽 아래 **Project Settings → API** (화면에 따라 **Data API** / **API Keys**)
2. 두 값을 복사
   - **Project URL** → `https://abcdxyz.supabase.co` 같은 주소
   - **Publishable key** (예전 이름: **anon public** key)
3. `frontend/js/supabase-client.js` 맨 위 2줄을 바꾸기

```js
const SUPABASE_URL = 'https://abcdxyz.supabase.co';
const SUPABASE_KEY = '복사한 publishable(anon) 키';
```

> ⚠️ **service_role / secret 키는 절대 넣지 마세요.** 브라우저에 그대로 보이고, RLS를 무시하는 관리자 키예요.
> publishable(anon) 키는 공개돼도 괜찮아요 — 데이터는 RLS가 지켜 줘요.

## STEP 4. 개발 중에는 "이메일 인증" 끄기 (추천)

Supabase는 기본으로 가입 후 **인증 메일의 링크를 눌러야** 로그인돼요. 테스트할 때 번거로우니까:

- **Authentication → Sign In / Providers → Email** → **Confirm email** 끄기 → Save

끄면 가입하자마자 바로 대시보드로 가요.
켜 둔 상태라면 가입 후 "인증 메일을 보냈어요" 화면이 나오고, 메일 링크를 누르면 대시보드로 이동해요.
(이 경우 **Authentication → URL Configuration → Redirect URLs** 에 `http://localhost:5500/**` 를 추가해 두세요.)

## STEP 5. 화면 열어서 테스트

1. VS Code 에서 `frontend` 폴더를 열고 `supabase-login.html` 우클릭 → **Open with Live Server**
2. **회원가입** → 이름 `김신랑`, 이메일, 비밀번호(영문+숫자 8자 이상) 입력 → 가입하기
3. 대시보드로 이동하고 오른쪽 위에 **"김신랑 님"** 이 보이면 성공 🎉
4. Supabase **Table Editor** 에서 확인
   - `profiles` 에 김신랑 1줄
   - `events` 에 groom_name = 김신랑 인 행사 1줄 (트리거가 만든 것)
5. 대시보드의 **행사 정보** 칸에 신부 이름·날짜·식권 수량을 넣고 **저장** → `events` 테이블 값이 바뀌는지 확인

## STEP 6. 테스트 하객 넣어 보기 (선택)

1. `supabase/02_sample_data.sql` 을 열고 `me@example.com` 3군데를 **내가 가입한 이메일**로 바꾸기
2. SQL Editor 에서 Run → 아래에 하객 8명이 번호(#1~#5, #5001~#5003)와 함께 나오면 성공
3. 대시보드에서 **새로고침** → 요약 숫자, 신랑측/신부측, 하객 목록이 채워져요
4. 하객 목록의 체크박스를 누르면 **봉투 대조**가 DB에 바로 저장돼요

## STEP 7. RLS(본인 데이터만) 확인해 보기

1. 로그아웃 → 다른 이메일로 하나 더 가입
2. 대시보드에 **아까 하객들이 안 보이면** 정상이에요 (새 회원은 자기 행사만 보여요)

---

## 코드는 어떻게 연결돼 있나요?

```
supabase-login.html
  └ supabase-js(CDN) → config.js → core.js → supabase-client.js → pages/supabase-login.js

supabase-client.js   = Supabase 연결 + 데이터 함수 모음 (여기만 Supabase 를 직접 불러요)
  AuthApi.signUp / signIn / signOut / session
  ProfileApi.me                 → profiles 에서 내 이름
  EventApi.mine / update        → events
  GuestApi.list / setVerified   → guest_records

pages/*.js  = 1.상태 → 2.화면 그리기 → 3.동작(위 함수 호출) → 4.이벤트 연결
```

- **회원가입 시 행사 자동 생성**: 프론트는 `signUp` 에 `options.data.name` 만 보내고,
  실제 생성은 DB 트리거(`handle_new_user`)가 해요. 이메일 인증을 켜 둬도 가입 순간 만들어져서 안전해요.
  혹시 트리거가 없을 때를 대비해 대시보드가 `EventApi.ensureDefault()` 로 한 번 더 확인해요.
- **로그인 유지**: supabase-js 가 브라우저에 토큰을 저장해서 새로고침해도 로그인이 유지돼요.
  대시보드는 로그인이 안 돼 있으면 자동으로 로그인 화면으로 보내요.

## 자주 나는 문제

| 증상 | 해결 |
|---|---|
| `Supabase에 연결할 수 없어요` | `supabase-client.js` 의 URL·키 확인, 인터넷 연결 확인 |
| `window.supabase is undefined` | HTML 에서 supabase-js CDN `<script>` 가 맨 먼저 있는지 확인 |
| `이메일 인증이 아직 안 됐어요` | STEP 4 처럼 Confirm email 끄기, 또는 메일 링크 누르기 |
| 가입은 됐는데 대시보드가 빈 화면/에러 | STEP 2 SQL 을 실행했는지 확인 (트리거·테이블이 없으면 profiles 조회 실패) |
| `permission denied` / `row-level security` | 다른 사람 행사에 접근하려는 경우예요 (정상 차단) |
| 비밀번호 규칙 | Supabase 기본 최소 6자, 화면에서는 영문+숫자 8자 이상으로 검사 |

## 다음에 할 일 (팀 논의 필요)

- 기존 계획은 **Spring Boot + MySQL(AWS)** 이었어요. Supabase 로 갈지, 둘을 같이 쓸지 팀에서 정해야 해요.
  (기존 `login.html` / `admin.html` 은 Spring Boot 용으로 그대로 남아 있어요.)
- **QR 웹·태블릿 접수**: 하객은 로그인하지 않기 때문에 지금 RLS 로는 insert 가 막혀요.
  → `security definer` 함수(RPC)를 만들어 "체크인 코드가 맞으면 접수만 허용" 하는 통로를 추가할 예정이에요.
