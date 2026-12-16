# 봉투(BONGTOO) 프론트엔드

순수 HTML · CSS · JavaScript (빌드 도구 없음). 화면 3분야(관리자 · 태블릿 · QR)를 폴더로 나누고,
공통 파일은 `common/` 에 모았어요. 모두 하나의 Spring Boot 서버(`bongtoo/`)에 연결돼요.

## 폴더 구조

```
frontend/
├─ index.html                 화면 바로가기 (개발·시연용)
│
├─ common/                    ── 공통 (관리자·QR 화면이 함께 씀) ──
│  ├─ css/bongtoo.css         색상·버튼·입력칸 (디자인 토큰)
│  ├─ js/config.js            ★ 서버 주소(API_BASE) · 시간 설정
│  ├─ js/core.js              fetch 래퍼(http) · 상태 저장소(createStore) · 공통 도구
│  ├─ js/services.js          ★ 관리자·QR 서버 API 함수 모음 (URL 은 여기에만)
│  ├─ js/vendor/qrcode.js     QR 생성 라이브러리 (MIT)
│  └─ assets/images/          아이콘 (아래 이름표 참고)
│
├─ admin/                     ── [관리자 웹] PC · 관리자 휴대폰 ──
│  ├─ login.html              로그인 · 회원가입 · 가입 완료
│  ├─ index.html              대시보드 · 하객 목록 · 봉투 대조 · 식권(미수령/수령 완료) · 정산 CSV · 행사 설정 · 새 행사
│  ├─ approve.html            태블릿 연결 승인 (태블릿 QR 을 휴대폰으로 찍으면 열림)
│  ├─ css/admin.css
│  └─ js/login.js · admin.js · approve.js
│
├─ tablet/                    ── [접수대 태블릿 웹] 1024×768 가로, 자동 확대·축소 ──
│  ├─ index.html              승인 대기/입장 PIN → 측 선택 → 5단계 입력 → 완료(#1~) · 도우미 식권 지급
│  ├─ css/style.css
│  └─ js/config.js · api.js · app.js     (태블릿 전용 설정·API — 데모 모드 포함)
│
├─ qr/                        ── [하객 QR 웹] 휴대폰 ──
│  ├─ index.html              QR 접수 → 완료(#5001~) · 식권 상태 자동 갱신
│  └─ js/checkin.js
│
└─ thanks/                    ── [감사 카드] 휴대폰 ──
   ├─ index.html              하객별 감사 카드 · 사진 보기 · 선택/전체 ZIP
   └─ js/thanks-card.js
```

화면별 JS 는 모두 같은 순서예요: **1. 상태 → 2. 화면 그리기 → 3. 동작(서버 호출) → 4. 이벤트 연결**

## 주소 정리

| 화면 | 주소 | 기기 |
|---|---|---|
| 바로가기 | `frontend/index.html` | PC |
| 관리자 로그인 | `frontend/admin/login.html` | PC |
| 관리자 웹 | `frontend/admin/index.html` (`?new=1` → 새 행사 창) | PC |
| 태블릿 연결 승인 | `frontend/admin/approve.html?code=4821` | 관리자 휴대폰 |
| 접수대 태블릿 | `frontend/tablet/index.html?code=행사코드` (`?mock=1` → 데모) | 태블릿 |
| 하객 QR 접수 | `frontend/qr/index.html?code=행사코드&s=1` (s: 1 신랑측, 2 신부측) | 휴대폰 |
| 감사 카드 | `frontend/thanks/index.html?t=카드토큰` | 휴대폰 |

## 실행 방법

1. Spring Boot 서버 켜기: `cd bongtoo` → `.\gradlew bootRun`
2. VS Code 에서 `frontend/index.html` 우클릭 → **Open with Live Server**
3. 주소는 `localhost:5500` 으로 열기 (127.0.0.1 대신)
4. 테스트 데이터 결혼식 행사 코드: `Wd7kQ2pX9a`
5. 서버 없이 태블릿만 보려면 `tablet/index.html?mock=1` (입장 PIN `1234`, 도우미 번호 `5001`)

## 백엔드 연동 상태

| 기능 | 상태 |
|---|---|
| 로그인 · 회원가입 · 내 행사 · 행사 생성/설정/상태 | 연동 완료 |
| 하객 목록 · 조회 · 통계 · 대조 · 정정 · 삭제 · 수동 추가 · CSV | 연동 완료 |
| 태블릿 연결(승인 코드 · 입장 PIN) · 접수 · 도우미 식권 지급 | 연동 완료 (`/api/tablet/**`, `/api/admin/tablet/approve`) |
| QR 접수 · 완료 화면 상태 | 연동 완료 |
| 카카오·네이버 간편 로그인 | 연동 완료 (`/api/auth/kakao/**`, `/api/auth/naver/**`) |
| 구글 간편 로그인 | 로컬(localhost)에서만 동작 — `google.auth.enabled=true` 일 때. 꺼져 있으면 "준비 중" 안내 |
| 감사 문자 · 감사 카드 · 식권 수량 변경 · 사진 ZIP | 연동 완료 |

## 이미지 이름표 (common/assets/images)

로고 `logo-envelope` (탭 아이콘 `favicon`) · 봉투 `mail-blue / mail-navy / mail-gold / mail-gray` · 사람 `users-blue / users-gray` · 지갑 `wallet-blue / wallet-gray / wallet-navy / wallet-teal` · 식권 `ticket-navy / ticket-green` · 체크 `check-blue / check-white / check-green` · 연필 `pencil-navy / pencil-gray / pencil-blue / pencil-white` · 안내 `info-gray / info-red / info-gold / info-blue` · 화살표 `chevron-left / chevron-right-white / chevron-right-blue / chevron-right-gold` · 관리자 메뉴 `nav-dashboard(-on) / nav-guests(-on) / nav-verify(-on) / nav-settings(-on) / nav-download / logout` · 기타 `calendar / pin / search / bell / refresh / plus / qr-teal / tablet-blue / lock-blue / lock-gray / kakao / backspace / trash-red / printer-white …`

같은 이름으로 덮어쓰면 화면 전체에 반영돼요.
