# 봉투 · 현장 접수대 태블릿 웹 (`frontend/tablet/`)

## 파일 구조

```
frontend/
├─ common/assets/images/   ← 아이콘 (공통)
├─ common/js/vendor/qrcode.js ← 측 카드·승인 대기 화면의 QR (공통)
├─ admin/approve.html      ← 관리자 휴대폰 연결 승인 화면
└─ tablet/
   ├─ index.html           ← 태블릿 화면 (화면 1개 안에서 단계가 바뀜)
   ├─ css/style.css        ← 1024×768 가로 화면 기준 스타일
   └─ js/
      ├─ config.js         ← 서버 주소, 시간(60초·3초·5초), 금액 버튼 등 설정
      ├─ api.js            ← 서버 통신(fetch) + 데모 모드
      └─ app.js            ← 상태 → 화면 그리기 → 동작 → 타이머 → 이벤트
```


## 화면 흐름

```
승인 대기(연결 코드 4자리, 3분 타이머) ──[입장 PIN으로 대신 연결]──▶ PIN 입력
        │ 관리자 승인                                                  │ PIN 맞음
        └───────────────────────────┬────────────────────────────────┘
                                    ▼
   도우미 메뉴 ◀──▶ 측 선택 (신랑측 / 신부측)  ◀──────────────┐
                                    ▼                          │ 3초 뒤 자동 복귀
                    간편 로그인(준비 중) / 직접 입력             │ (터치하면 +5초)
                                    ▼                          │
     1/5 성함 → 2/5 관계 → 3/5 소속 → 4/5 금액·방식·식사 → 5/5 확인 → 접수 완료 #098
                    (60초 동안 터치가 없으면 측 선택 화면으로)
```

## 1. 서버 없이 화면만 보기 (데모 모드)

1. VS Code 에서 `frontend/tablet/index.html` 우클릭 → **Open with Live Server**
2. 주소 끝에 **`?mock=1`** 을 붙여요 → `http://localhost:5500/frontend/tablet/index.html?mock=1`
3. 6초 뒤 자동 승인되거나, **[입장 PIN으로 대신 연결] → `1234`**
   (도우미 메뉴 테스트 번호: `5001` 식권 미지급, `5002` 이미 지급)
4. 크롬 F12 → 기기 모양 아이콘 → **iPad (가로)** 로 보면 실제 태블릿처럼 보여요

## 2. Spring Boot 서버와 연결해서 테스트

**① 서버 파일 넣기** (`bongtoo/src/main/java/com/bongtoo/bongtoo/`)

| 파일 | 내용 |
|---|---|
| `tablet/TabletController.java` | 태블릿 API 5개 + 관리자 승인 API |
| `tablet/TabletService.java` | PIN 확인, 행사 정보, 하객 저장·번호 발급 |
| `tablet/TabletConnectStore.java` | 연결 코드(4자리) 임시 보관 |
| `config/GlobalExceptionHandler.java` | 401·409 같은 에러를 그 상태 그대로 화면에 전달 |
| `config/WebConfig.java` | 같은 와이파이의 실제 태블릿 주소(192.168.x.x) 허용 |

**② 테스트용 행사 준비 (MySQL Workbench)**

```sql
-- 행사 코드(checkin_code) 확인
SELECT event_id, title, status, checkin_code FROM event;

-- 접수 시작 상태로 + 입장 PIN 1234 로 설정 (event_id 는 위에서 본 번호로)
UPDATE event SET status = 'OPEN', access_pin_hash = SHA2('1234', 256) WHERE event_id = 1;
```

**③ 연결 방법 2가지**

- **입장 PIN**: `tablet/index.html?code=행사코드` 로 열고 → [입장 PIN으로 대신 연결] → `1234`
  (`?code=` 없이 열면 PIN 화면에서 행사 코드를 직접 입력)
- **관리자 승인**: 태블릿 승인 대기 화면의 QR 을 관리자 휴대폰으로 찍기 → `admin/approve.html?code=4자리` →
  (로그인 안 돼 있으면 로그인 후 자동으로 돌아옴) → 행사 고르고 **[승인하고 연결]**
  PC 에서 테스트할 땐 같은 브라우저 새 탭에서 `admin/approve.html?code=4자리` 를 열면 돼요

**④ 접수해 보고 DB 확인**

```sql
SELECT receipt_no, name, relation, affiliation, amount, pay_method, entry_channel, meal_count, ticket_issued_at, memo
  FROM guest WHERE event_id = 1 ORDER BY receipt_no DESC;
```
`entry_channel = 'KIOSK'`, 번호는 1번부터 이어져요. `기타` 관계의 직접 입력 내용은 `memo` 에 `관계: …` 로 저장돼요.

## 실제 태블릿(아이패드·갤럭시탭)으로 열기

1. 노트북과 태블릿을 같은 와이파이에 연결
2. 노트북 IP 확인: 명령 프롬프트 `ipconfig` → IPv4 주소 (예: 192.168.0.12)
3. 태블릿에서 `http://192.168.0.12:5500/frontend/tablet/index.html` 접속
   (서버 주소는 자동으로 `http://192.168.0.12:8080` 으로 맞춰져요)
4. 서버 허용 주소(`config/WebConfig.java`)에 `192.168.*.*` 를 이미 넣어 뒀어요 (같이 드린 파일)

## API 요약

| 메서드 | 주소 | 보내는 값 | 받는 값 (`data`) |
|---|---|---|---|
| POST | `/api/tablet/connect` | – | `{ code, expiresIn }` |
| GET | `/api/tablet/connect/status` | – | `{ approved, expired }` |
| POST | `/api/tablet/enter` | `{ checkinCode, pin }` | `{ ok }` |
| GET | `/api/tablet/event` | – | `{ event, sides, affiliations }` |
| POST | `/api/tablet/guests` | `{ sideId, name, relation, relationDetail, affiliation, amount, payMethod, mealCount }` | `{ receiptNo }` |
| GET | `/api/tablet/guests/receipt/{no}` | – | `{ receiptNo, name, side, entryChannel, mealCount, ticketIssuedAt }` |
| POST | `/api/tablet/guests/receipt/{no}/ticket` | – | 위와 같음 (이미 받았으면 409) |
| POST | `/api/admin/tablet/approve` | `{ code, eventId }` | `{ approved }` |

## 아직 남은 것 (TODO)

- 카카오·네이버·구글 간편 로그인: 버튼만 있고 지금은 직접 입력으로 넘어가요 (`app.js` 의 `actions.social`)
- 자주 쓰는 소속: 지금은 이 행사에서 많이 나온 소속 6개. 신랑·신부가 미리 등록하는 기능이 생기면 교체
- 행사 생성 시 입장 PIN 을 해시로 저장하기 (지금은 그대로 저장돼서 둘 다 허용 중)
