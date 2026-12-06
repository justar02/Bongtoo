package com.bongtoo.bongtoo.guest;

import java.util.List;
import java.util.Map;

import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;

import jakarta.validation.Valid;
import jakarta.validation.constraints.*;

@RestController
public class KioskController {

    private final JdbcTemplate jdbc;

    public KioskController(JdbcTemplate jdbc) {
        this.jdbc = jdbc;
    }

    // ==================== 요청값 (입력 검사 규칙 포함) ====================

    // 태블릿에서 보내는 입력값 (JSON 이름과 똑같아야 함)
    // TODO: 태블릿 입장(세션)을 만들면 eventId, sideId는 세션에서 꺼내기
    public record KioskGuestRequest(
            @Positive(message = "행사 번호가 필요합니다") long eventId,
            @Positive(message = "측을 선택해 주세요") long sideId,
            @NotBlank(message = "이름을 입력해 주세요")
            @Size(max = 50, message = "이름은 50자 이내로 입력해 주세요") String name,
            @NotBlank(message = "관계를 선택해 주세요")
            @Pattern(regexp = "친척|지인|직장|기타", message = "관계는 친척·지인·직장·기타 중 하나입니다") String relation,
            @NotBlank(message = "소속을 입력해 주세요")
            @Size(max = 50, message = "소속은 50자 이내로 입력해 주세요") String affiliation,
            @Positive(message = "금액은 0원보다 커야 합니다") int amount,
            @NotBlank(message = "전달 방식을 선택해 주세요")
            @Pattern(regexp = "CASH|TRANSFER", message = "전달 방식은 CASH 또는 TRANSFER입니다") String payMethod,
            @Min(value = 0, message = "식사 인원은 0명 이상입니다")
            @Max(value = 20, message = "식사 인원은 20명까지입니다") int mealCount
    ) {}

    // ==================== 9단계: 태블릿 접수 ====================

    // 태블릿 직접 입력 접수 → 1번부터 번호 매기고 저장
    @PostMapping("/api/kiosk/guests")
    @Transactional
    public Map<String, Object> create(@Valid @RequestBody KioskGuestRequest req) {

        // ① 행사 줄을 잠그고 다음 번호 가져오기 (태블릿 2대가 동시에 눌러도 번호가 안 겹침)
        List<Integer> next = jdbc.queryForList(
                "SELECT last_kiosk_no + 1 FROM event WHERE event_id = ? AND status = 'OPEN' FOR UPDATE",
                Integer.class, req.eventId());

        if (next.isEmpty()) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "접수 중인 행사가 아닙니다");
        }
        int receiptNo = next.get(0);

        // ② 번호 카운터 올리기
        jdbc.update("UPDATE event SET last_kiosk_no = ? WHERE event_id = ?",
                receiptNo, req.eventId());

        // ③ 하객 저장 (태블릿 하객은 식권을 바로 받으니까 식사 인원이 있으면 지급 시각도 기록)
        jdbc.update("""
                INSERT INTO guest (event_id, side_id, receipt_no, name, relation, affiliation,
                                   amount, pay_method, entry_channel, meal_count, ticket_issued_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'KIOSK', ?, IF(? > 0, NOW(), NULL))
                """,
                req.eventId(), req.sideId(), receiptNo, req.name(), req.relation(), req.affiliation(),
                req.amount(), req.payMethod(), req.mealCount(), req.mealCount());

        return Map.of("data", Map.of("receiptNo", receiptNo));
    }

    // ==================== 11단계: 도우미 메뉴 ====================

    // 도우미: 번호로 하객 확인 (금액·연락처는 안 보여줌)
    // TODO: 태블릿 세션을 만들면 eventId는 세션에서 꺼내기
    @GetMapping("/api/kiosk/events/{eventId}/guests/receipt/{receiptNo}")
    public Map<String, Object> findForHelper(@PathVariable long eventId,
                                             @PathVariable int receiptNo) {
        List<Map<String, Object>> rows = jdbc.queryForList("""
                SELECT g.receipt_no    AS receiptNo,
                       g.name,
                       s.label         AS side,
                       g.entry_channel AS entryChannel,
                       g.pay_method    AS payMethod,
                       g.meal_count    AS mealCount,
                       DATE_FORMAT(g.ticket_issued_at, '%H:%i') AS ticketIssuedAt
                  FROM guest g
                  JOIN event_side s ON s.side_id = g.side_id
                 WHERE g.event_id = ? AND g.receipt_no = ? AND g.deleted_at IS NULL
                """, eventId, receiptNo);

        if (rows.isEmpty()) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "접수 기록이 없습니다");
        }
        return Map.of("data", rows.get(0));
    }

    // 도우미: 식권 지급 (번호당 한 번만)
    @PostMapping("/api/kiosk/events/{eventId}/guests/receipt/{receiptNo}/ticket")
    public Map<String, Object> issueTicket(@PathVariable long eventId,
                                           @PathVariable int receiptNo) {

        // 아직 안 받은 사람만 지급 시각을 기록 → 바뀐 줄 수가 1이면 지급 성공, 0이면 실패
        int updated = jdbc.update("""
                UPDATE guest SET ticket_issued_at = NOW()
                 WHERE event_id = ? AND receipt_no = ? AND deleted_at IS NULL
                   AND ticket_issued_at IS NULL AND meal_count > 0
                """, eventId, receiptNo);

        // 결과 확인 (실패했으면 왜 실패했는지)
        List<Map<String, Object>> rows = jdbc.queryForList("""
                SELECT meal_count AS mealCount,
                       DATE_FORMAT(ticket_issued_at, '%H:%i') AS issuedAt
                  FROM guest
                 WHERE event_id = ? AND receipt_no = ? AND deleted_at IS NULL
                """, eventId, receiptNo);

        if (rows.isEmpty()) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "접수 기록이 없습니다");
        }
        Map<String, Object> guest = rows.get(0);

        if (updated == 0) {
            if (((Number) guest.get("mealCount")).intValue() == 0) {
                throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "식사 인원이 없습니다");
            }
            throw new ResponseStatusException(HttpStatus.CONFLICT,
                    "이미 지급됨 (" + guest.get("issuedAt") + ")");
        }

        return Map.of("data", Map.of(
                "receiptNo", receiptNo,
                "mealCount", guest.get("mealCount"),
                "issuedAt", guest.get("issuedAt")));
    }
}