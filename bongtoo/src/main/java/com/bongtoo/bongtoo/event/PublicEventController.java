package com.bongtoo.bongtoo.event;

import java.util.List;
import java.util.Map;

import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;

// 로그인 없이 보는 행사 정보 (태블릿 키오스크 · 하객 QR 화면 상단에 표시)
// 공개용이라 행사명·일시·장소·측 목록만 보내고, 입장 PIN·관리자 정보는 보내지 않음
@RestController
public class PublicEventController {

    private final JdbcTemplate jdbc;

    public PublicEventController(JdbcTemplate jdbc) {
        this.jdbc = jdbc;
    }

    // 예) /api/public/events/Wd7kQ2pX9a
    @GetMapping("/api/public/events/{checkinCode}")
    public Map<String, Object> byCode(@PathVariable String checkinCode) {
        List<Map<String, Object>> rows = jdbc.queryForList("""
                SELECT event_id            AS eventId,
                       event_type          AS eventType,
                       title,
                       DATE_FORMAT(event_at, '%Y-%m-%d %H:%i') AS eventAt,
                       venue_name          AS venueName,
                       status,
                       qr_checkin_enabled  AS qrCheckinEnabled,
                       meal_ticket_enabled AS mealTicketEnabled
                  FROM event
                 WHERE checkin_code = ?
                """, checkinCode);

        if (rows.isEmpty()) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "행사를 찾을 수 없습니다");
        }
        Map<String, Object> event = rows.get(0);

        List<Map<String, Object>> sides = jdbc.queryForList("""
                SELECT side_id AS sideId, label, sort_order AS sortOrder
                  FROM event_side
                 WHERE event_id = ?
                 ORDER BY sort_order
                """, event.get("eventId"));

        // 자주 쓰는 소속 버튼용: 이 행사에서 2명 이상이 쓴 소속만 (QR 화면은 누구나 열 수 있어서
        // 한 사람만 쓴 소속은 보여 주지 않아요)
        List<String> affiliations = jdbc.queryForList("""
                SELECT affiliation FROM guest
                 WHERE event_id = ? AND deleted_at IS NULL
                 GROUP BY affiliation
                HAVING COUNT(*) >= 2
                 ORDER BY COUNT(*) DESC, MAX(created_at) DESC
                 LIMIT 6
                """, String.class, event.get("eventId"));

        return Map.of("data", Map.of("event", event, "sides", sides, "affiliations", affiliations));
    }
}
