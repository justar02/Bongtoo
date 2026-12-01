package com.bongtoo.bongtoo.guest;

import java.util.List;
import java.util.Map;
import java.util.UUID;

import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;
import org.springframework.web.bind.annotation.GetMapping;

@RestController
public class CheckinController {

    private final JdbcTemplate jdbc;

    public CheckinController(JdbcTemplate jdbc) {
        this.jdbc = jdbc;
    }

    // 하객 휴대폰(QR 웹)에서 보내는 입력값
    public record QrGuestRequest(
            long sideId,
            String name,
            String relation,
            String affiliation,
            String phone,       // 선택 (없으면 null)
            int amount,
            String payMethod,   // CASH 또는 TRANSFER
            int mealCount
    ) {}

    // QR 웹 접수 → 5001번부터 번호 매기고 저장, 휴대폰에서 바로 완료
    @PostMapping("/api/checkin/events/{checkinCode}/guests")
    @Transactional
    public Map<String, Object> create(@PathVariable String checkinCode,
                                      @RequestBody QrGuestRequest req) {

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
        long eventId  = ((Number) event.get("event_id")).longValue();
        int receiptNo = ((Number) event.get("next_no")).intValue();
        boolean mealOn = ((Number) event.get("meal_on")).intValue() == 1;

        // 식권을 안 쓰는 행사(장례식 등)면 식사 인원은 0으로 저장
        int mealCount = mealOn ? req.mealCount() : 0;

        // ② 하객 휴대폰 완료 화면 주소용 난수 (32자)
        String viewToken = UUID.randomUUID().toString().replace("-", "");

        // ③ QR 번호 카운터 올리기
        jdbc.update("UPDATE event SET last_qr_no = ? WHERE event_id = ?", receiptNo, eventId);

        // ④ 하객 저장 (식권은 아직 안 줌 → ticket_issued_at 비워 둠)
        jdbc.update("""
                INSERT INTO guest (event_id, side_id, receipt_no, name, relation, affiliation, phone,
                                   amount, pay_method, entry_channel, meal_count, view_token)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'QR_WEB', ?, ?)
                """,
                eventId, req.sideId(), receiptNo, req.name(), req.relation(), req.affiliation(),
                req.phone(), req.amount(), req.payMethod(), mealCount, viewToken);

        return Map.of("data", Map.of(
                "receiptNo", receiptNo,
                "viewToken", viewToken,
                "mealCount", mealCount));
    }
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
                           WHEN g.meal_count = 0              THEN '접수 완료'
                           WHEN g.ticket_issued_at IS NULL    THEN '접수대에서 이 화면을 보여주세요'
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