package com.bongtoo.bongtoo.guest;

import java.util.List;
import java.util.Map;

import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import org.springframework.http.HttpStatus;
import org.springframework.web.server.ResponseStatusException;

import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.RequestBody;

@RestController
public class GuestController {

    private final JdbcTemplate jdbc;

    public GuestController(JdbcTemplate jdbc) {
        this.jdbc = jdbc;
    }

    // 하객 목록 조회 + 검색
    // 예) /api/admin/events/1/guests
    //     /api/admin/events/1/guests?q=김민수        ← 이름·소속 검색
    //     /api/admin/events/1/guests?channel=QR_WEB  ← 접수 경로별 (QR_WEB / KIOSK / ADMIN)
    @GetMapping("/api/admin/events/{eventId}/guests")
    public Map<String, Object> list(@PathVariable long eventId,
                                    @RequestParam(required = false) String q,
                                    @RequestParam(required = false) String channel) {

        // 검색어가 없으면 null, 있으면 앞뒤에 %를 붙여서 "포함" 검색
        String like = (q == null || q.isBlank()) ? null : "%" + q.trim() + "%";

        String sql = """
                SELECT g.receipt_no    AS receiptNo,
                       s.label         AS side,
                       g.name,
                       g.relation,
                       g.affiliation,
                       g.amount,
                       g.pay_method    AS payMethod,
                       g.entry_channel AS entryChannel,
                       g.meal_count    AS mealCount,
                       g.is_verified   AS verified
                  FROM guest g
                  JOIN event_side s ON s.side_id = g.side_id
                 WHERE g.event_id = ?
                   AND g.deleted_at IS NULL
                   AND (? IS NULL OR g.name LIKE ? OR g.affiliation LIKE ?)
                   AND (? IS NULL OR g.entry_channel = ?)
                 ORDER BY g.receipt_no
                """;

        List<Map<String, Object>> guests =
                jdbc.queryForList(sql, eventId, like, like, like, channel, channel);
        return Map.of("data", guests);
    }
        // 봉투 번호(접수 번호)로 1명 조회 — 행사 후 봉투 대조용
    // 예) /api/admin/events/1/guests/receipt/3
    //     /api/admin/events/1/guests/receipt/5001
    @GetMapping("/api/admin/events/{eventId}/guests/receipt/{receiptNo}")
    public Map<String, Object> findByReceipt(@PathVariable long eventId,
                                             @PathVariable int receiptNo) {
        String sql = """
                SELECT g.receipt_no    AS receiptNo,
                       s.label         AS side,
                       g.name,
                       g.affiliation,
                       g.amount,
                       g.pay_method    AS payMethod,
                       g.entry_channel AS entryChannel,
                       g.is_verified   AS verified
                  FROM guest g
                  JOIN event_side s ON s.side_id = g.side_id
                 WHERE g.event_id = ?
                   AND g.receipt_no = ?
                   AND g.deleted_at IS NULL
                """;

        List<Map<String, Object>> rows = jdbc.queryForList(sql, eventId, receiptNo);

        // 없는 번호면 404
        if (rows.isEmpty()) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "접수 기록이 없습니다");
        }
        return Map.of("data", rows.get(0));
    }
        // 접수 경로별 통계 (POS식: QR / 태블릿 / 관리자)
    // 예) /api/admin/events/1/stats/channel
    @GetMapping("/api/admin/events/{eventId}/stats/channel")
    public Map<String, Object> statsByChannel(@PathVariable long eventId) {
        String sql = """
                SELECT entry_channel                     AS entryChannel,
                       COUNT(*)                          AS guestCount,
                       SUM(amount)                       AS totalAmount,
                       SUM(meal_count)                   AS mealCount,
                       SUM(ticket_issued_at IS NOT NULL) AS ticketIssued
                  FROM guest
                 WHERE event_id = ?
                   AND deleted_at IS NULL
                 GROUP BY entry_channel
                """;

        List<Map<String, Object>> stats = jdbc.queryForList(sql, eventId);
        return Map.of("data", stats);
    }
        // 대조 체크·해제 요청값: {"verified": true} 또는 {"verified": false}
    public record VerifyRequest(boolean verified) {}

    // 봉투 대조 체크 (금액이 맞으면 true, 잘못 눌렀으면 false로 해제)
    @PatchMapping("/api/admin/events/{eventId}/guests/receipt/{receiptNo}/verify")
    public Map<String, Object> verify(@PathVariable long eventId,
                                      @PathVariable int receiptNo,
                                      @RequestBody VerifyRequest req) {
        int updated = jdbc.update("""
                UPDATE guest SET is_verified = ?
                 WHERE event_id = ? AND receipt_no = ? AND deleted_at IS NULL
                """, req.verified(), eventId, receiptNo);

        if (updated == 0) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "접수 기록이 없습니다");
        }
        return Map.of("data", Map.of("receiptNo", receiptNo, "verified", req.verified()));
    }

    // 미대조 목록 (0건이 되면 정산 완료)
    @GetMapping("/api/admin/events/{eventId}/guests/unverified")
    public Map<String, Object> unverified(@PathVariable long eventId) {
        List<Map<String, Object>> rows = jdbc.queryForList("""
                SELECT receipt_no    AS receiptNo,
                       name,
                       amount,
                       pay_method    AS payMethod,
                       entry_channel AS entryChannel
                  FROM guest
                 WHERE event_id = ? AND is_verified = 0 AND deleted_at IS NULL
                 ORDER BY receipt_no
                """, eventId);
        return Map.of("data", rows, "count", rows.size());
    }
}