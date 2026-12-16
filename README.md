# 봉투(BONGTOO)

**고유 접수 번호 기반 결혼식·장례식 방명록 및 축의금·부의금 통합 관리 웹 서비스**

종이 방명록에 이름·금액을 적고 봉투를 따로 받는 방식은 혼잡하고, 행사가 끝난 뒤 봉투와 장부를 맞춰 보는 데 몇 시간씩 걸립니다.
봉투는 하객이 **태블릿 접수대** 또는 **휴대폰 QR**로 이름·관계·금액을 입력하면 **고유 접수 번호(#1~, #5001~)** 를 발급하고, 하객은 그 번호를 봉투에 적어 제출합니다.
혼주는 **관리자 웹**에서 접수 현황·식권·봉투 대조·정산을 실시간으로 관리합니다.

> 가천대학교 컴퓨터공학과 P-실무 프로젝트 · 팀 **딸기 두엘기** (2026.9 ~ 2026.12)

- 서비스 주소(시연 서버): http://54.180.121.102:8080/
- 저장소: https://github.com/justar02/Bongtoo

---

## 목차

1. [주요 기능](#1-주요-기능)
2. [화면 구성과 주소](#2-화면-구성과-주소)
3. [기술 스택과 구조](#3-기술-스택과-구조)
4. [폴더 구조](#4-폴더-구조)
5. [실행 방법 (로컬)](#5-실행-방법-로컬)
6. [설정 (application-local.properties)](#6-설정-application-localproperties)
7. [데이터베이스 스크립트](#7-데이터베이스-스크립트)
8. [API 요약](#8-api-요약)
9. [권한과 보안](#9-권한과-보안)
10. [배포 (AWS EC2)](#10-배포-aws-ec2)
11. [알려진 제한과 향후 계획](#11-알려진-제한과-향후-계획)
12. [팀](#12-팀)

---

## 1. 주요 기능

### 하객 접수
| 기능 | 설명 |
|---|---|
| 태블릿 접수대 | 측 선택 → 이름 → 관계 → 금액(현금/계좌이체, 직접 입력) → 식권 수 → 확인의 5단계. 완료 시 접수 번호 **#1~** 발급 |
| 하객 QR 접수 | 휴대폰으로 행사 QR을 찍어 같은 내용을 미리 입력. 접수 번호 **#5001~** 발급, 식권 수령 상태 자동 갱신 |
| 간편 로그인 | 카카오 · 네이버 OAuth 2.0으로 이름 자동 채움. 구글은 로컬(localhost)에서만 사용 (아래 11장) |
| 이름 검사 | 장난·비속어 이름(`ㅋㅋㅋ` 등) 차단. 규칙 기반 + 선택적으로 AI(Gemini/OpenAI) 검사 |
| 도우미 메뉴 | 태블릿에서 QR 접수 번호를 입력해 식권 지급. 이미 받은 경우 "이미 받았어요"로 중복 지급 차단 |
| 사진 공유 | 하객이 행사 사진 업로드, 혼주가 모아 보기 |

### 관리자 웹 (혼주 · 운영자)
| 기능 | 설명 |
|---|---|
| 대시보드 | 측별 접수 인원 · 금액 · 식권 현황 실시간 집계 |
| 하객 목록 | 검색, 상세 보기, 금액·관계 정정, 삭제, 비상 수동 추가 |
| 봉투 대조 | 접수 번호와 실제 봉투를 1:1로 확인 처리, 미대조 목록 |
| 식권 | 미수령/수령 완료 관리, **식권 수량 변경**(사유 · 변경 기록 저장) |
| 정산 | 측별 CSV/엑셀 내려받기 |
| 사진 | 하객 사진 모아 보기, 전체/선택 ZIP 다운로드 |
| 봉봇 | 사진·통계 관련 질문에 답하는 키워드 기반 도우미 (AI 아님) |
| 감사 문자 | 동의한 하객에게 문자 + **하객별 감사 카드 링크** 발송(예약 가능). 카드에서 사진 보기·선택 다운로드 (사진 공개는 기본 OFF) |
| 행사 설정 | 식권 사용 여부, 입장 PIN 등. **행사명·일시·장소·주소는 운영자(ADMIN)만 수정** |
| 장소 · 주소 검색 | 식장 이름(카카오 장소 검색) 또는 도로명 주소(우편번호 서비스)로 찾아 장소·주소 자동 입력 |
| 태블릿 연결 | 태블릿 화면의 QR을 관리자 휴대폰으로 찍어 승인하거나, 입장 PIN으로 연결 |
| 알림 (상단 종) | 운영자·신랑·신부가 금액 정정 · 삭제 · 수동 추가 · 식권 수량 · 행사 설정 · 접수 상태를 바꾸면 같은 행사의 다른 계정에 알림 (안 읽은 수 표시, 누르면 해당 하객·설정으로 이동) |
| 프로필 메뉴 | 오른쪽 위 이름 → 행사 설정 · 로그아웃 |
| 회원가입 · 새 행사 | 가입한 계정은 혼주(OWNER) 권한, 본인 행사만 관리 |

---

## 2. 화면 구성과 주소

서버를 켜면 화면 파일이 같은 서버에서 함께 열립니다. (예: `http://localhost:8080/admin/login.html`)

| 화면 | 주소 | 기기 |
|---|---|---|
| 화면 바로가기 | `/index.html` | PC |
| 관리자 로그인 · 회원가입 | `/admin/login.html` | PC |
| 관리자 웹 | `/admin/index.html` | PC (1920×1080 기준) |
| 태블릿 연결 승인 | `/admin/approve.html?code=연결코드` | 관리자 휴대폰 |
| 접수대 태블릿 | `/tablet/index.html` (`?mock=1` → 서버 없이 데모) | 태블릿 (1024×768 기준, 화면 크기에 맞춰 자동 확대·축소) |
| 하객 QR 접수 | `/qr/index.html?code=행사코드&s=1` (s: 1 신랑측, 2 신부측) | 휴대폰 |
| 감사 카드 | `/thanks/index.html?t=카드토큰` | 휴대폰 |

> 아이패드 팁: Safari 공유 → **홈 화면에 추가**로 열면 주소창 없이 전체 화면으로 쓸 수 있고, **설정 → 손쉬운 사용 → 사용법 유도**를 켜면 접수 화면에 고정됩니다.

---

## 3. 기술 스택과 구조

| 구분 | 사용 기술 |
|---|---|
| Frontend | HTML · CSS · Vanilla JavaScript (빌드 도구 없음) |
| Backend | Java 21, Spring Boot, Gradle, JdbcTemplate |
| Database | MySQL 8 |
| 인증 | 세션 로그인(관리자), 카카오 · 네이버 · 구글 OAuth 2.0(하객) |
| 저장소 | 사진: 로컬 폴더 또는 AWS S3 |
| 문자 | SOLAPI (기본은 테스트 모드) |
| 배포 | AWS EC2 (Ubuntu) |

```
[태블릿]  [하객 휴대폰 QR]  [관리자 PC/휴대폰]
     \            |              /
      \           |             /
     Spring Boot 서버 (화면 파일 + REST API)
               |            |
            MySQL 8     사진 저장소(로컬/S3)
```

- 빌드할 때 `frontend/` 폴더가 서버 안(`static/`)으로 함께 들어가서, 서버 하나로 화면과 API를 모두 제공합니다.
- 동시 접수에서 번호가 겹치지 않도록 `SELECT … FOR UPDATE`로 번호를 잡고, `UNIQUE(event_id, receipt_no)`로 한 번 더 막습니다.
- 식권은 `WHERE ticket_issued_at IS NULL` 조건의 UPDATE로 1회만 지급되며, 중복 요청은 `409 ALREADY_ISSUED`로 거절합니다.

---

## 4. 폴더 구조

```
Bongtoo/
├─ README.md                 ← 이 문서
├─ DB/                       MySQL 스크립트 (01~11 순서대로 실행)
├─ bongtoo/                  Spring Boot 서버
│  ├─ build.gradle           빌드 시 ../frontend 를 static 으로 복사
│  └─ src/main/java/com/bongtoo/bongtoo/
│     ├─ auth/               로그인 · 회원가입 · 권한, kakao/ naver/ google/ 간편 로그인
│     ├─ config/             AdminEventInterceptor(행사 소유권 검사) · WebConfig · 예외 처리
│     ├─ event/              행사 생성 · 조회 · 설정 · 공개 행사 정보
│     ├─ guest/              QR 접수 · 키오스크 · 하객 관리 · 식권 · CSV
│     ├─ tablet/             태블릿 연결(승인 코드 · 입장 PIN) · 태블릿 접수
│     ├─ namecheck/          이름 검사 (규칙 + 선택적 AI)
│     ├─ notice/             관리자 알림 (수정 내용 기록 · 상단 종)
│     ├─ photo/              사진 업로드 · ZIP · 봉봇 · 로컬/S3 저장소
│     └─ thanks/             감사 문자 · 감사 카드 · 예약 발송 스케줄러
└─ frontend/
   ├─ index.html             화면 바로가기
   ├─ common/                공통 CSS · config.js · core.js · services.js(API 모음) · 아이콘
   ├─ admin/                 관리자 웹 (login · index · approve, js/notice.js = 알림·프로필 메뉴)
   ├─ tablet/                접수대 태블릿 (자체 config · api · app)
   ├─ qr/                    하객 QR 접수
   └─ thanks/                감사 카드
```

화면별 자세한 설명은 [`frontend/README.md`](frontend/README.md), 태블릿은 [`frontend/tablet/README.md`](frontend/tablet/README.md)를 참고하세요.

---

## 5. 실행 방법 (로컬)

**준비물**: JDK 21, MySQL 8, Git

1. 저장소 받기
   ```bash
   git clone https://github.com/justar02/Bongtoo.git
   cd Bongtoo
   ```
2. DB 만들기 — MySQL에서 `DB/01`부터 `DB/11`까지 순서대로 실행 (7장 참고)
3. 설정 파일 만들기 — `bongtoo/src/main/resources/application-local.properties` (6장 참고, **GitHub에 올리지 않음**)
4. 서버 실행
   ```bash
   cd bongtoo
   ./gradlew bootRun          # Windows: .\gradlew bootRun
   ```
5. 브라우저에서 `http://localhost:8080/index.html` 열기
   - `127.0.0.1` 대신 **`localhost`** 로 여세요. (로그인 쿠키·간편 로그인 주소가 localhost 기준)
   - 테스트 행사 코드: `Wd7kQ2pX9a` → `http://localhost:8080/qr/index.html?code=Wd7kQ2pX9a&s=1`
   - 테스트 계정: `owner01`(혼주), `admin`(운영자) — 비밀번호는 `DB/03_insert_test_data.sql` 참고, **실서버에서는 반드시 변경**

> Windows에서 `processResources … AccessDeniedException`이 나면 실행 중인 서버를 끄고(`taskkill /F /IM java.exe`) `.\gradlew clean bootRun` 하세요.

---

## 6. 설정 (application-local.properties)

공통 설정은 `application.properties`에, **비밀 값은 모두 `application-local.properties`에만** 넣습니다. 이 파일은 `.gitignore`에 등록되어 있습니다.

```properties
# DB
spring.datasource.username=bongtoo_app
spring.datasource.password=********

# 카카오 · 네이버 간편 로그인 (카카오 client-id = REST API 키, 장소 검색에도 같이 사용)
kakao.auth.client-id=...
kakao.auth.client-secret=...
kakao.auth.redirect-uri=http://localhost:8080/api/auth/kakao/callback
naver.auth.client-id=...
naver.auth.client-secret=...
naver.auth.redirect-uri=http://localhost:8080/api/auth/naver/callback

# (선택) 장소 검색에 다른 카카오 REST API 키를 쓸 때만. 카카오 개발자 콘솔에서 카카오맵 사용 설정 ON 필요
# kakao.local.rest-key=...

# 구글 간편 로그인 (내 PC에서만 켬, EC2에는 넣지 않음)
google.auth.enabled=true
google.auth.client-id=...
google.auth.client-secret=...
google.auth.redirect-uri=http://localhost:8080/api/auth/google/callback

# 이름 검사 AI (선택) : gemini | openai | none
namecheck.llm.provider=none
namecheck.llm.api-key=...

# 사진 저장소 : local | s3
photo.storage=local
photo.s3.bucket=...
photo.s3.region=ap-northeast-2

# 감사 문자 : none(테스트 모드, 실제 발송 안 함) | solapi(실제 발송, 건당 요금)
thanks.sms.provider=none
thanks.sms.api-key=...
thanks.sms.api-secret=...
thanks.sms.from=010XXXXXXXX
thanks.card.base-url=            # 비우면 관리자가 접속한 서버 주소로 카드 링크 생성
```

| 설정 | 기본값 | 설명 |
|---|---|---|
| `spring.profiles.active` | `local` | `application-local.properties`를 함께 읽음 |
| `spring.datasource.hikari.connection-init-sql` | `SET time_zone = '+09:00'` | DB 시각(`NOW()`)을 서버 시간대와 상관없이 한국 시간으로 |
| `photo.storage` | `local` | `local`이면 `./uploads`에 저장 |
| `thanks.sms.provider` | `none` | 테스트 모드: 발송 기록만 남고 문자는 안 나감 |
| `google.auth.enabled` | `false` | 꺼져 있으면 QR 화면에서 "준비 중" 안내 |
| `namecheck.llm.provider` | `none` | 규칙 기반 검사만 사용 |

---

## 7. 데이터베이스 스크립트

| 파일 | 내용 |
|---|---|
| `01_create_db.sql` | `bongtoo` DB 생성 (utf8mb4) |
| `02_create_tables.sql` | users · event · event_side · guest · guest_member · admin_log 등 테이블 |
| `03_insert_test_data.sql` | 테스트 계정 · 결혼식 행사(`Wd7kQ2pX9a`) |
| `04_checkin_queries.sql` · `06_select_queries.sql` | 접수 · 조회 쿼리 예시 |
| `05_create_app_user.sql` | 서버 전용 DB 계정 `bongtoo_app` (**비밀번호 바꿔서 실행**) |
| `07_delete_funeral_data.sql` | 장례식 테스트 데이터 정리 |
| `08_add_user_role.sql` | `users.role` (ADMIN / OWNER) 추가, 운영자 계정 |
| `09_create_event_photo.sql` | 행사 사진 테이블 |
| `10_add_thanks_message.sql` | 감사 문자: `guest.login_provider · thanks_agree · thanks_sent_at`, `event.thanks_photo_public`, `thanks_message` 테이블 |
| `11_add_event_notice.sql` | 관리자 알림 테이블 `event_notice` (상단 종) |
| `50_update_owner01_password.sql` | 로컬 테스트용 비밀번호 변경 (**로컬 전용**) |
| `99_reset(초기화).sql` | 데이터 초기화 (**주의: 전부 삭제**) |

이미 운영 중인 DB에는 새로 추가된 번호의 스크립트만 실행하면 됩니다. (예: 기존 DB → `11_add_event_notice.sql`)

---

## 8. API 요약

응답은 `{ "data": ... }` 형태이며, 오류는 `{ "message": "..." }`와 HTTP 상태 코드로 반환합니다.

| 구분 | 주요 경로 | 비고 |
|---|---|---|
| 인증 | `POST /api/auth/login · logout`, `GET /api/auth/me`, `POST /api/auth/signup`, `GET /api/auth/check-id` | 세션 로그인 |
| 간편 로그인 | `/api/auth/kakao/**`, `/api/auth/naver/**`, `/api/auth/google/**` (`GET /api/auth/google/status`) | OAuth 2.0 |
| 공개 | `GET /api/public/events/{checkinCode}`, `POST /api/public/name-check` | 로그인 불필요 |
| QR 접수 | `POST /api/checkin/events/{checkinCode}/guests`, `GET /api/checkin/receipts/{viewToken}` | #5001~ |
| 태블릿 | `POST /api/tablet/connect · enter · guests`, `GET /api/tablet/connect/status · event`, `POST /api/tablet/guests/receipt/{no}/ticket` | 승인 코드 · 입장 PIN |
| 관리자 행사 | `GET/POST /api/admin/events`, `PUT /api/admin/events/{id}/settings`, `PATCH /api/admin/events/{id}/status` | |
| 관리자 하객 | `/api/admin/events/{id}/guests/**` (목록 · 상세 · 정정 · 삭제 · 대조 · 식권 · **수량 변경 `PATCH …/meal`**) | |
| 알림 | `GET /api/admin/events/{id}/notices` | 최근 30건, `mine`=내가 한 수정 |
| 통계 · 정산 | `GET /api/admin/events/{id}/stats`, `/stats/channel`, `/export` | CSV |
| 태블릿 승인 | `POST /api/admin/tablet/approve` | 관리자 휴대폰 |
| 감사 문자 | `/api/admin/events/{id}/thanks/**` (`send · cancel · history · polish · photo-public`) | |
| 장소 검색 | `GET /api/admin/places?q=식장이름` | 로그인 필요, 카카오 로컬 API |
| 감사 카드 | `GET /api/public/thanks/{token}`, `/photos`, `/zip?ids=` | 토큰으로만 접근 |
| 사진 · 봉봇 | `/api/pic/events/{id}/photos · zip?ids= · chat`, `POST /api/pic/upload/{checkinCode}` | |

요청 예시는 `bongtoo/api-test.http`에 있습니다.

---

## 9. 권한과 보안

| 계정 | 할 수 있는 일 |
|---|---|
| **ADMIN (운영자)** | 모든 행사 조회 · 관리, 행사명 · 일시 · 장소 · 주소 수정 |
| **OWNER (혼주)** | 본인 행사만 관리. 행사 정보 4개 항목은 화면에서 잠기고 서버도 거절(403) |
| 하객 | 로그인 없이 접수. 본인 접수 결과 · 감사 카드는 추측 불가능한 토큰 주소로만 조회 |

- `AdminEventInterceptor`가 `/api/admin/events/{id}/**`, `/api/pic/events/{id}/**` 요청마다 **로그인 + 행사 소유권**을 검사합니다. (다른 사람 행사 번호로 접근하는 IDOR 차단)
- 계정 권한은 세션이 아니라 **DB의 `users.role`** 기준으로 판단하며, 회원가입 계정은 항상 OWNER입니다.
- 비밀번호는 원문이 아닌 SHA-256 해시로 저장합니다. (BCrypt 전환 예정)
- 키 · 비밀번호는 `application-local.properties`에만 두고 커밋하지 않습니다. 커밋 전 `git status`로 확인하세요.

---

## 10. 배포 (AWS EC2)

시연 서버는 EC2(Ubuntu)에서 MySQL과 Spring Boot를 함께 실행합니다.

```bash
# 서버 접속 후
cd ~/Bongtoo && git pull
cd bongtoo && ./gradlew clean build -x test
# 기존 서버 종료 후 jar 실행 (로그는 app.log)
nohup java -jar build/libs/bongtoo-0.0.1-SNAPSHOT.jar > app.log 2>&1 &
```

- DB 구조가 바뀐 경우 새 `DB/` 스크립트를 먼저 실행합니다.
- 화면 파일도 빌드에 포함되므로 **화면만 고쳐도 다시 빌드 · 재시작**해야 반영됩니다.
- 시각은 코드에서 한국 시간(KST)으로 고정합니다. (Java 기본 시간대 + DB 연결마다 `time_zone=+09:00`)
- 보안 그룹: 8080(서비스) 공개, SSH(22)는 내 IP만, MySQL(3306)은 외부에 열지 않습니다.

---

## 11. 알려진 제한과 향후 계획

| 항목 | 현재 | 계획 |
|---|---|---|
| HTTPS · 도메인 | IP · HTTP로 시연 | 도메인 구매 + SSL 적용 |
| 구글 로그인 | 구글이 IP · HTTP 주소를 허용하지 않아 **로컬에서만 동작** | HTTPS 적용 후 서버에서도 사용 |
| 감사 문자 | 카카오 알림톡은 비즈니스 채널 · 템플릿 심사 필요, 네이버는 메시지 API 없음 → **문자 + 감사 카드 링크** 방식 | 알림톡 연동 검토 |
| 대규모 행사 | 동시 접수 테스트 완료, 실제 수백 명 피크는 미실측 | 실측 · 성능 튜닝 |
| 행사 정보 수정 | 혼주는 생성 후 수정 불가(운영자에게 요청) | 행사 시작 전(READY)에는 혼주 수정 허용 검토 |

---

## 12. 팀

**딸기 두엘기** — 가천대학교 컴퓨터공학과 P-실무 프로젝트

| 이름 | 역할 |
|---|---|
| 황현주 (팀장) | 백엔드 · DB · 배포 |
| 김은실 | 백엔드 · 인증 · 카카오 로그인 |
| 박진욱 | 프론트엔드 · 태블릿 접수대 |
| 신서연 | 프론트엔드 · UI 디자인 |
