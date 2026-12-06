package com.bongtoo.bongtoo.tablet;

import java.time.Instant;
import java.util.Map;

import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;

import jakarta.servlet.http.HttpSession;
import jakarta.validation.Valid;
import jakarta.validation.constraints.*;

/**
 * 현장 접수대 태블릿 API
 *
 *  [태블릿]
 *  POST /api/tablet/connect          연결 코드(4자리) 발급
 *  GET  /api/tablet/connect/status   관리자가 승인했는지 확인 (승인되면 태블릿 세션에 행사 연결)
 *  POST /api/tablet/enter            입장 PIN 으로 연결 { checkinCode, pin }
 *  GET  /api/tablet/event            연결된 행사 정보 + 측 + 자주 쓰는 소속
 *  POST /api/tablet/guests           하객 접수 저장 → 접수 번호(1번~)
 *  GET  /api/tablet/guests/receipt/{no}          도우미: 번호로 하객 확인
 *  POST /api/tablet/guests/receipt/{no}/ticket   도우미: 식권 지급 (번호당 한 번)
 *
 *  [관리자]
 *  POST /api/admin/tablet/approve    연결 코드 승인 { code, eventId }  (관리자 로그인 필요)
 *
 *  태블릿이 어느 행사에 연결됐는지는 세션 "TABLET_EVENT_ID" 에 저장해요.
 */
@RestController
public class TabletController {

    static final String TABLET_EVENT_ID = "TABLET_EVENT_ID";
    static final String TABLET_CONNECT_CODE = "TABLET_CONNECT_CODE";
    static final String PIN_FAIL_COUNT = "TABLET_PIN_FAIL";
    static final String PIN_LOCK_UNTIL = "TABLET_PIN_LOCK_UNTIL";

    private final TabletService tabletService;
    private final TabletConnectStore connectStore;

    public TabletController(TabletService tabletService, TabletConnectStore connectStore) {
        this.tabletService = tabletService;
        this.connectStore = connectStore;
    }

    // ==================== 요청값 ====================

    public record PinRequest(
            @NotBlank(message = "행사 코드가 필요해요") String checkinCode,
            @NotBlank(message = "PIN 을 입력해 주세요")
            @Pattern(regexp = "\\d{4}", message = "PIN 은 숫자 4자리예요") String pin
    ) {}

    public record TabletGuestRequest(
            @Positive(message = "측을 선택해 주세요") long sideId,
            @NotBlank(message = "성함을 입력해 주세요")
            @Size(max = 50, message = "성함은 50자 이내로 입력해 주세요") String name,
            @NotBlank(message = "관계를 선택해 주세요")
            @Pattern(regexp = "친척|지인|직장|기타", message = "관계는 친척·지인·직장·기타 중 하나예요") String relation,
            @Size(max = 100, message = "관계 직접 입력은 100자 이내로 입력해 주세요") String relationDetail,
            @NotBlank(message = "소속을 입력해 주세요")
            @Size(max = 50, message = "소속은 50자 이내로 입력해 주세요") String affiliation,
            @Positive(message = "금액은 0원보다 커야 해요")
            @Max(value = 100_000_000, message = "금액이 너무 커요") int amount,
            @NotBlank(message = "전달 방식을 선택해 주세요")
            @Pattern(regexp = "CASH|TRANSFER", message = "전달 방식은 CASH 또는 TRANSFER 예요") String payMethod,
            @Min(value = 0, message = "식사 인원은 0명 이상이에요")
            @Max(value = 20, message = "식사 인원은 20명까지예요") int mealCount
    ) {}

    public record ApproveRequest(
            @NotBlank(message = "연결 코드를 입력해 주세요")
            @Pattern(regexp = "\\d{4}", message = "연결 코드는 숫자 4자리예요") String code,
            @Positive(message = "행사를 선택해 주세요") long eventId
    ) {}

    // ==================== 1. 연결 (관리자 승인 방식) ====================

    @PostMapping("/api/tablet/connect")
    public Map<String, Object> requestConnect(HttpSession session) {
        String code = connectStore.create();
        session.setAttribute(TABLET_CONNECT_CODE, code);
        return Map.of("data", Map.of("code", code, "expiresIn", TabletConnectStore.EXPIRES_SEC));
    }

    @GetMapping("/api/tablet/connect/status")
    public Map<String, Object> connectStatus(HttpSession session) {
        Object code = session.getAttribute(TABLET_CONNECT_CODE);
        if (code == null) {
            return Map.of("data", Map.of("approved", false, "expired", true));
        }
        Long eventId = connectStore.takeApproved(code.toString());
        if (eventId != null) {
            session.setAttribute(TABLET_EVENT_ID, eventId);
            session.removeAttribute(TABLET_CONNECT_CODE);
            return Map.of("data", Map.of("approved", true));
        }
        return Map.of("data", Map.of("approved", false, "expired", !connectStore.isAlive(code.toString())));
    }

    // ==================== 2. 연결 (입장 PIN 방식) ====================

    @PostMapping("/api/tablet/enter")
    public Map<String, Object> enterWithPin(@Valid @RequestBody PinRequest req, HttpSession session) {
        // 4자리 PIN 은 경우의 수가 적어서, 5번 틀리면 1분 동안 막아요
        Object lockUntil = session.getAttribute(PIN_LOCK_UNTIL);
        if (lockUntil instanceof Instant until && Instant.now().isBefore(until)) {
            throw new ResponseStatusException(HttpStatus.TOO_MANY_REQUESTS, "PIN 을 여러 번 틀렸어요. 1분 뒤에 다시 시도해 주세요.");
        }

        var eventId = tabletService.findEventByPin(req.checkinCode().trim(), req.pin());
        if (eventId.isEmpty()) {
            int fails = (session.getAttribute(PIN_FAIL_COUNT) instanceof Integer n ? n : 0) + 1;
            session.setAttribute(PIN_FAIL_COUNT, fails);
            if (fails >= 5) {
                session.setAttribute(PIN_LOCK_UNTIL, Instant.now().plusSeconds(60));
                session.setAttribute(PIN_FAIL_COUNT, 0);
            }
            throw new ResponseStatusException(HttpStatus.UNAUTHORIZED, "행사 코드 또는 입장 PIN 이 맞지 않아요.");
        }

        session.setAttribute(PIN_FAIL_COUNT, 0);
        session.setAttribute(TABLET_EVENT_ID, eventId.get());
        return Map.of("data", Map.of("ok", true));
    }

    // ==================== 3. 행사 정보 ====================

    @GetMapping("/api/tablet/event")
    public Map<String, Object> event(HttpSession session) {
        return Map.of("data", tabletService.loadEvent(requireEvent(session)));
    }

    // ==================== 4. 하객 접수 ====================

    @PostMapping("/api/tablet/guests")
    public Map<String, Object> createGuest(@Valid @RequestBody TabletGuestRequest req, HttpSession session) {
        if ("기타".equals(req.relation()) && (req.relationDetail() == null || req.relationDetail().isBlank())) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "관계를 직접 입력해 주세요");
        }
        int receiptNo = tabletService.createGuest(requireEvent(session), req);
        return Map.of("data", Map.of("receiptNo", receiptNo));
    }

    // ==================== 5. 도우미 메뉴 ====================
    // QR 로 접수한 하객(#5001~)이 접수대에서 번호를 보여 주면 확인하고 식권을 줘요.

    @GetMapping("/api/tablet/guests/receipt/{receiptNo}")
    public Map<String, Object> findByReceipt(@PathVariable("receiptNo") int receiptNo, HttpSession session) {
        return Map.of("data", tabletService.findByReceipt(requireEvent(session), receiptNo));
    }

    @PostMapping("/api/tablet/guests/receipt/{receiptNo}/ticket")
    public Map<String, Object> issueTicket(@PathVariable("receiptNo") int receiptNo, HttpSession session) {
        return Map.of("data", tabletService.issueTicket(requireEvent(session), receiptNo));
    }

    // ==================== 관리자: 연결 승인 ====================

    @PostMapping("/api/admin/tablet/approve")
    public Map<String, Object> approve(@Valid @RequestBody ApproveRequest req, HttpSession session) {
        Object loginId = session.getAttribute("LOGIN_USER_ID");
        if (loginId == null) {
            throw new ResponseStatusException(HttpStatus.UNAUTHORIZED, "로그인이 필요해요");
        }
        if (!tabletService.isOwner(req.eventId(), loginId.toString())) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "내 행사만 연결할 수 있어요");
        }
        if (!connectStore.approve(req.code(), req.eventId())) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "연결 코드가 없거나 시간이 지났어요. 태블릿의 새 코드를 확인해 주세요.");
        }
        return Map.of("data", Map.of("approved", true));
    }

    // ==================== 공통 ====================

    /** 태블릿이 행사에 연결돼 있는지 확인하고 eventId 꺼내기 */
    private long requireEvent(HttpSession session) {
        Object id = session.getAttribute(TABLET_EVENT_ID);
        if (id == null) {
            throw new ResponseStatusException(HttpStatus.UNAUTHORIZED, "태블릿이 행사에 연결되지 않았어요. 다시 연결해 주세요.");
        }
        return ((Number) id).longValue();
    }
}
