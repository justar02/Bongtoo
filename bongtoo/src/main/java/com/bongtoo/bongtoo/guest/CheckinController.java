package com.bongtoo.bongtoo.guest;

import java.util.List;
import java.util.Map;
import java.util.UUID;

import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;

import jakarta.servlet.http.HttpSession;
import jakarta.validation.Valid;
import jakarta.validation.constraints.*;

@RestController
public class CheckinController {

    private final JdbcTemplate jdbc;

    public CheckinController(JdbcTemplate jdbc) {
        this.jdbc = jdbc;
    }

    // ==================== 요청값 (입력 검사 규칙 포함) ====================

    // 하객 휴대폰(QR 웹)에서 보내는 입력값
    public record QrGuestRequest(
            @Positive(message = "측을 선택해 주세요") long sideId,
            @NotBlank(message = "이름을 입력해 주세요")
            @Size(max = 50, message = "이름은 50자 이내로 입력해 주세요") String name,
            @NotBlank(message = "관계를 선택해 주세요")
            @Pattern(regexp = "친척|지인|직장|기타", message = "관계는 친척·지인·직장·기타 중 하나입니다") String relation,
            // 관계가 '기타'일 때 직접 입력한 내용 (예: 신랑 어머니 지인) → memo 에 저장
            @Size(max = 100, message = "관계 직접 입력은 100자 이내로 입력해 주세요") String relationDetail,
            @NotBlank(message = "소속을 입력해 주세요")
            @Size(max = 50, message = "소속은 50자 이내로 입력해 주세요") String affiliation,
            // 연락처는 선택: 비우거나 안 보내면 통과, 적었으면 숫자 10~11자리만
            @Pattern(regexp = "^$|^\\d{10,11}$", message = "연락처는 숫자 10~11자리로 입력해 주세요") String phone,
            @Positive(message = "금액은 0원보다 커야 합니다") int amount,
            @NotBlank(message = "전달 방식을 선택해 주세요")
            @Pattern(regexp = "CASH|TRANSFER", message = "전달 방식은 CASH 또는 TRANSFER입니다") String payMethod,
            @Min(value = 0, message = "식사 인원은 0명 이상입니다")
            @Max(value = 20, message = "식사 인원은 20명까지입니다") int mealCount,
            // 감사 문자 받기 동의 (카카오·네이버 간편 로그인으로 접수한 하객만 선택할 수 있어요)
            Boolean thanksAgree
    ) {}

    // ==================== 10단계: QR 웹 접수 ====================

    // QR 웹 접수 → 5001번부터 번호 매기고 저장, 휴대폰에서 바로 완료
    @PostMapping("/api/checkin/events/{checkinCode}/guests")
    @Transactional
    public Map<String, Object> create(@PathVariable String checkinCode,
                                      @Valid @RequestBody QrGuestRequest req,
                                      HttpSession session) {

        if ("기타".equals(req.relation()) && (req.relationDetail() == null || req.relationDetail().isBlank())) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "관계를 직접 입력해 주세요");
        }
        // 이름 1단계 규칙 검사 (ㅋㅋㅋ, 🐶, 1234 같은 값은 서버에서도 막기 · AI 판별은 화면에서)
        com.bongtoo.bongtoo.namecheck.NameRules.Result nameRule = com.bongtoo.bongtoo.namecheck.NameRules.check(req.name());
        if (nameRule.verdict() == com.bongtoo.bongtoo.namecheck.NameRules.Verdict.BLOCK) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, nameRule.reason());
        }

        // 간편 로그인 여부는 화면 값이 아니라 서버 세션으로 판단 (카카오·네이버 로그인 성공 시 저장됨)
        String provider = session.getAttribute("KAKAO_USER_ID") != null ? "KAKAO"
                        : session.getAttribute("NAVER_USER_ID") != null ? "NAVER" : null;
        boolean thanksAgree = Boolean.TRUE.equals(req.thanksAgree());
        if (thanksAgree && provider == null) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "감사 문자는 카카오·네이버로 로그인한 하객만 받을 수 있어요");
        }
        if (thanksAgree && (req.phone() == null || req.phone().isBlank())) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "감사 문자를 받으려면 연락처를 입력해 주세요");
        }

        // ① QR 코드로 행사 찾고 잠그기 (접수 중 + QR 접수 허용인 행사만)
        List<Map<String, Object>> rows = jdbc.queryForList("""
                SELECT event_id,
                       last_qr_no + 1           AS next_no,
                       meal_ticket_enabled = 1  AS meal_on
                  FROM event
                 WHERE checkin_code = ?
                   AND status = 'OPEN'
                   AND qr_checkin_enabled = 1
                 FOR UPDATE
                """, checkinCode);

        if (rows.isEmpty()) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "지금은 접수 기간이 아닙니다");
        }
        Map<String, Object> event = rows.get(0);
        long eventId   = ((Number) event.get("event_id")).longValue();
        int receiptNo  = ((Number) event.get("next_no")).intValue();
        boolean mealOn = ((Number) event.get("meal_on")).intValue() == 1;

        // 식권을 안 쓰는 행사(장례식 등)면 식사 인원은 0으로 저장
        int mealCount = mealOn ? req.mealCount() : 0;

        // ② 하객 휴대폰 완료 화면 주소용 난수 (32자)
        String viewToken = UUID.randomUUID().toString().replace("-", "");

        // ③ QR 번호 카운터 올리기
        jdbc.update("UPDATE event SET last_qr_no = ? WHERE event_id = ?", receiptNo, eventId);

        // ④ 하객 저장 (식권은 아직 안 줌 → ticket_issued_at 비워 둠)
        //    기타 관계의 직접 입력 내용은 태블릿과 똑같이 memo 에 "관계: …" 로 남겨요
        String memo = "기타".equals(req.relation()) ? "관계: " + req.relationDetail().trim() : null;
        String phone = req.phone() == null || req.phone().isBlank() ? null : req.phone();
        jdbc.update("""
                INSERT INTO guest (event_id, side_id, receipt_no, name, relation, affiliation, phone,
                                   amount, pay_method, entry_channel, meal_count, view_token, memo,
                                   login_provider, thanks_agree)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'QR_WEB', ?, ?, ?, ?, ?)
                """,
                eventId, req.sideId(), receiptNo, req.name().trim(), req.relation(), req.affiliation().trim(),
                phone, req.amount(), req.payMethod(), mealCount, viewToken, memo,
                provider, thanksAgree ? 1 : 0);

        return Map.of("data", Map.of(
                "receiptNo", receiptNo,
                "viewToken", viewToken,
                "mealCount", mealCount));
    }

    // ==================== 14단계: QR 완료 화면 상태 ====================

    // 하객 휴대폰 완료 화면: 내 접수 상태 보기 (viewToken으로만 조회)
    // 예) /api/checkin/receipts/vt000000000000000000000000005001
    @GetMapping("/api/checkin/receipts/{viewToken}")
    public Map<String, Object> status(@PathVariable String viewToken) {
        List<Map<String, Object>> rows = jdbc.queryForList("""
                SELECT g.receipt_no AS receiptNo,
                       g.name,
                       s.label      AS side,
                       g.amount,
                       g.pay_method AS payMethod,
                       g.meal_count AS mealCount,
                       DATE_FORMAT(g.ticket_issued_at, '%H:%i') AS ticketIssuedAt,
                       CASE
                           WHEN g.meal_count = 0           THEN '접수 완료'
                           WHEN g.ticket_issued_at IS NULL THEN '접수대에서 이 화면을 보여주세요'
                           ELSE '식권 수령 완료'
                       END AS message
                  FROM guest g
                  JOIN event_side s ON s.side_id = g.side_id
                 WHERE g.view_token = ? AND g.deleted_at IS NULL
                """, viewToken);

        if (rows.isEmpty()) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "접수 기록이 없습니다");
        }
        return Map.of("data", rows.get(0));
    }
}