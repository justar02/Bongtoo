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
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.DeleteMapping;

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
        // 관리자 수동 추가 요청값
    public record AdminGuestRequest(
            long sideId,
            String name,
            String relation,
            String affiliation,
            int amount,
            String payMethod,       // CASH 또는 TRANSFER
            int mealCount,
            boolean ticketIssued,   // 현장에서 식권을 이미 줬으면 true
            String memo             // 예: "종이 방명록 P-01", "행사 후 계좌이체 확인"
    ) {}

    // 관리자 수동 추가 → 태블릿과 같은 1번대 번호 이어서 사용
    @PostMapping("/api/admin/events/{eventId}/guests")
    @Transactional
    public Map<String, Object> addByAdmin(@PathVariable long eventId,
                                          @RequestBody AdminGuestRequest req) {

        // ① 행사 줄 잠그고 다음 번호 (행사가 끝난 뒤에도 추가할 수 있게 status는 안 따짐)
        List<Integer> next = jdbc.queryForList(
                "SELECT last_kiosk_no + 1 FROM event WHERE event_id = ? FOR UPDATE",
                Integer.class, eventId);
        if (next.isEmpty()) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "행사가 없습니다");
        }
        int receiptNo = next.get(0);

        // ② 번호 카운터 올리기
        jdbc.update("UPDATE event SET last_kiosk_no = ? WHERE event_id = ?", receiptNo, eventId);

        // ③ 저장 (접수 경로 = ADMIN)
        jdbc.update("""
                INSERT INTO guest (event_id, side_id, receipt_no, name, relation, affiliation,
                                   amount, pay_method, entry_channel, meal_count, ticket_issued_at, memo)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'ADMIN', ?, IF(?, NOW(), NULL), ?)
                """,
                eventId, req.sideId(), receiptNo, req.name(), req.relation(), req.affiliation(),
                req.amount(), req.payMethod(), req.mealCount(), req.ticketIssued(), req.memo());

        return Map.of("data", Map.of("receiptNo", receiptNo));
    }
        // 금액 정정 요청값
    public record CorrectRequest(int amount, String payMethod, String memo) {}

    // 금액·전달 방식 정정 (메모 필수, 기존 메모 뒤에 이어 붙여서 기록 남김)
    // TODO: 관리자 로그인을 붙이면 admin_log에 누가 고쳤는지도 저장
    @PutMapping("/api/admin/events/{eventId}/guests/receipt/{receiptNo}")
    public Map<String, Object> correct(@PathVariable long eventId,
                                       @PathVariable int receiptNo,
                                       @RequestBody CorrectRequest req) {
        if (req.memo() == null || req.memo().isBlank()) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "정정 사유(메모)를 입력해 주세요");
        }
        if (req.amount() <= 0) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "금액은 0원보다 커야 합니다");
        }

        int updated = jdbc.update("""
                UPDATE guest
                   SET amount = ?,
                       pay_method = ?,
                       memo = CONCAT_WS(' / ', memo, CONCAT('[정정] ', ?))
                 WHERE event_id = ? AND receipt_no = ? AND deleted_at IS NULL
                """, req.amount(), req.payMethod(), req.memo(), eventId, receiptNo);

        if (updated == 0) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "접수 기록이 없습니다");
        }
        return Map.of("data", Map.of("receiptNo", receiptNo, "amount", req.amount()));
    }

    // 삭제 요청값
    public record DeleteRequest(String memo) {}

    // 소프트 삭제 (진짜로 지우지 않고 deleted_at에 시각만 기록 → 목록에서 숨겨짐)
    @DeleteMapping("/api/admin/events/{eventId}/guests/receipt/{receiptNo}")
    public Map<String, Object> delete(@PathVariable long eventId,
                                      @PathVariable int receiptNo,
                                      @RequestBody DeleteRequest req) {
        if (req.memo() == null || req.memo().isBlank()) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "삭제 사유(메모)를 입력해 주세요");
        }

        int updated = jdbc.update("""
                UPDATE guest
                   SET deleted_at = NOW(),
                       memo = CONCAT_WS(' / ', memo, CONCAT('[삭제] ', ?))
                 WHERE event_id = ? AND receipt_no = ? AND deleted_at IS NULL
                """, req.memo(), eventId, receiptNo);

        if (updated == 0) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "접수 기록이 없거나 이미 삭제되었습니다");
        }
        return Map.of("data", Map.of("receiptNo", receiptNo, "deleted", true));
    }
        // 대시보드 통계: 전체 요약 + 측별 + 경로별 + 식권을 한 번에
    // 예) /api/admin/events/1/stats
    @GetMapping("/api/admin/events/{eventId}/stats")
    public Map<String, Object> dashboard(@PathVariable long eventId) {

        // ① 전체 요약
        Map<String, Object> total = jdbc.queryForMap("""
                SELECT COUNT(*)                                  AS guestCount,
                       COALESCE(SUM(amount), 0)                  AS totalAmount,
                       COALESCE(SUM(pay_method = 'CASH'), 0)     AS cashCount,
                       COALESCE(SUM(pay_method = 'TRANSFER'), 0) AS transferCount,
                       COALESCE(SUM(is_verified = 0), 0)         AS unverifiedCount
                  FROM guest
                 WHERE event_id = ? AND deleted_at IS NULL
                """, eventId);

        // ② 측별 (하객이 0명인 측도 0으로 나오게 LEFT JOIN)
        List<Map<String, Object>> bySide = jdbc.queryForList("""
                SELECT s.label                                     AS side,
                       COUNT(g.guest_id)                           AS guestCount,
                       COALESCE(SUM(g.amount), 0)                  AS totalAmount,
                       COALESCE(SUM(g.pay_method = 'TRANSFER'), 0) AS transferCount
                  FROM event_side s
                  LEFT JOIN guest g ON g.side_id = s.side_id AND g.deleted_at IS NULL
                 WHERE s.event_id = ?
                 GROUP BY s.side_id, s.label, s.sort_order
                 ORDER BY s.sort_order
                """, eventId);

        // ③ 경로별 (QR / 태블릿 / 관리자)
        List<Map<String, Object>> byChannel = jdbc.queryForList("""
                SELECT entry_channel AS entryChannel,
                       COUNT(*)      AS guestCount,
                       SUM(amount)   AS totalAmount
                  FROM guest
                 WHERE event_id = ? AND deleted_at IS NULL
                 GROUP BY entry_channel
                """, eventId);

        // ④ 식권 (식사 인원 기준)
        Map<String, Object> ticket = jdbc.queryForMap("""
                SELECT COALESCE(SUM(meal_count), 0) AS totalMeals,
                       COALESCE(SUM(CASE WHEN ticket_issued_at IS NOT NULL THEN meal_count ELSE 0 END), 0) AS issued,
                       COALESCE(SUM(CASE WHEN ticket_issued_at IS NULL     THEN meal_count ELSE 0 END), 0) AS notIssued
                  FROM guest
                 WHERE event_id = ? AND deleted_at IS NULL
                """, eventId);

        return Map.of("data", Map.of(
                "total", total,
                "bySide", bySide,
                "byChannel", byChannel,
                "ticket", ticket));
    }
}