package com.bongtoo.bongtoo.guest;

import java.util.List;
import java.util.Map;

import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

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
}