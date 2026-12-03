[README.md](https://github.com/user-attachments/files/35825774/README.md)
# 봉투(BONGTOO) 프론트엔드

디자인 시안(고객 화면 · QR 입장 및 로그인 · 관리자 로그인 · 관리자 화면)을 HTML · CSS · JavaScript로 구현한 화면이에요. 빌드 도구 없이 바로 열 수 있어요.

## 화면 목록

| 파일 | 화면 | 기기 |
|---|---|---|
| `index.html` | 화면 바로가기 (개발·시연용) | PC |
| `login.html` | 관리자 로그인 · 회원가입 · 가입 완료 | PC |
| `admin.html` | 대시보드 · 하객 목록 · 상세/금액 정정 · 봉투 대조 · 수동 추가 · 행사 설정 · 새 행사 | PC (1920×1080 기준) |
| `kiosk.html?code=행사코드` | QR 입장 선택 · 태블릿 연결 · 카카오 · 측 선택 · 5단계 입력 · 완료 · 도우미 식권 지급 | 태블릿 (1024×768 기준, 자동 확대·축소) |
| `checkin.html?code=행사코드&s=1` | 하객 QR 접수 · 완료(#5001~) · 식권 상태 자동 갱신 | 휴대폰 |
| `approve.html` | 관리자 휴대폰 · 태블릿 연결 승인 | 휴대폰 |

## 폴더 구조

```
frontend/
├─ *.html                 화면 (구조만, 동작 코드는 js/pages)
├─ css/
│  ├─ bongtoo.css         공통 색상·버튼·입력칸 (디자인 토큰)
│  ├─ kiosk.css           태블릿 전용
│  └─ admin.css           관리자 전용
├─ js/
│  ├─ config.js           ★ 서버 주소(API_BASE) · 시간 설정 — 여기만 바꾸면 돼요
│  ├─ core.js             fetch 래퍼(http) · 상태 저장소(createStore) · 공통 도구
│  ├─ services.js         ★ 서버 API 함수 모음 (URL은 여기에만 있음)
│  ├─ pages/              화면별 코드: 1.상태 → 2.화면 그리기 → 3.동작 → 4.이벤트 연결
│  └─ vendor/qrcode.js    QR 생성 라이브러리 (MIT)
└─ assets/images/         디자인 시안에서 꺼낸 아이콘 (이름표 아래 참고)
```

## 실행 방법

1. Spring Boot 서버를 켜요 (`cd bongtoo` → `.\gradlew.bat bootRun`).
2. VS Code에서 `frontend/index.html`을 우클릭 → **Open with Live Server**.
3. 주소창이 `127.0.0.1:5500`이면 **`localhost:5500`으로 바꿔서** 여세요. (127.0.0.1로 열면 로그인 쿠키가 안 붙어요)
4. 테스트 데이터 결혼식 행사 코드: `Wd7kQ2pX9a`

## 백엔드 연동 상태

| 기능 | 상태 |
|---|---|
| 로그인 · 회원가입 · 내 행사 · 행사 생성/설정/상태 | 연동 완료 (회원가입·설정·공개 행사 정보 API는 이번에 추가) |
| 하객 목록 · 조회 · 통계 · 대조 · 정정 · 삭제 · 수동 추가 · CSV | 연동 완료 |
| 태블릿 접수 · 도우미 식권 지급 | 연동 완료 |
| QR 접수 · 완료 화면 상태 | 연동 완료 |
| 태블릿 연결 승인(연결 코드) · 입장 PIN 확인 | **준비 중** — `services.js`의 `KioskService.requestConnect / connectStatus / enterWithPin`, `ConnectService` |
| 카카오 간편로그인 | **준비 중** — `services.js`의 `KakaoService` (지금은 예시 정보로 채워 줌) |

"준비 중" 함수는 `TODO(백엔드)` 주석에 필요한 API 주소와 응답 모양을 적어 두었어요. 백엔드가 생기면 그 함수 안만 `http(...)` 호출로 바꾸면 화면 코드는 고칠 필요가 없어요.

## 이미지 이름표 (assets/images)

로고 `logo-mail` · 봉투 `mail-blue / mail-navy / mail-gold / mail-gray` · 사람 `users-blue / users-gray` · 지갑 `wallet-blue / wallet-gray / wallet-navy / wallet-teal` · 식권 `ticket-navy / ticket-green` · 체크 `check-blue / check-white / check-green` · 연필 `pencil-navy / pencil-gray / pencil-blue / pencil-white` · 안내 `info-gray / info-red / info-gold` · 화살표 `chevron-left / chevron-right-white / chevron-right-blue / chevron-right-gold` · 관리자 메뉴 `nav-dashboard(-on) / nav-guests(-on) / nav-verify(-on) / nav-settings(-on) / nav-download / logout` · 기타 `calendar / pin / search / bell / refresh / plus / qr-teal / tablet-blue / lock-blue / lock-gray / kakao / backspace / trash-red / printer-white …`

파일을 바꿀 때는 같은 이름으로 덮어쓰면 화면 전체에 반영돼요.
