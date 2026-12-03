package com.bongtoo.bongtoo.event;

import java.util.Map;

import jakarta.servlet.http.HttpSession;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RestController;

@RestController
public class EventController {

    private final JdbcTemplate jdbc;

    public EventController(JdbcTemplate jdbc) {
        this.jdbc = jdbc;
    }

    // 내 행사 목록 조회
    @GetMapping("/api/admin/events")
    public ResponseEntity<?> list(HttpSession session) {
        Object loginUserId = session.getAttribute("LOGIN_USER_ID");
        if (loginUserId == null) {
            return ResponseEntity.status(HttpStatus.UNAUTHORIZED).body(Map.of(
                    "message", "로그인이 필요합니다."
            ));
        }

        String sql = """
                SELECT e.event_id            AS eventId,
                       e.event_type          AS eventType,
                       e.title,
                       e.event_at            AS eventAt,
                       e.venue_name          AS venueName,
                       e.venue_address       AS venueAddress,
                       e.status,
                       e.checkin_code        AS checkinCode,
                       e.qr_checkin_enabled  AS qrCheckinEnabled,
                       e.meal_ticket_enabled AS mealTicketEnabled,
                       e.last_kiosk_no       AS lastKioskNo,
                       e.last_qr_no          AS lastQrNo
                  FROM event e
                  JOIN users u ON e.owner_id = u.user_id
                 WHERE u.login_id = ?
                 ORDER BY e.event_at
                """;
        var events = jdbc.queryForList(sql, loginUserId.toString());
        return ResponseEntity.ok(Map.of("data", events));
    }

    // 내 행사 상세 및 측(event_side) 조회
    @GetMapping("/api/admin/events/{eventId}")
    public ResponseEntity<?> detail(@PathVariable Long eventId, HttpSession session) {
        Object loginUserId = session.getAttribute("LOGIN_USER_ID");
        if (loginUserId == null) {
            return ResponseEntity.status(HttpStatus.UNAUTHORIZED).body(Map.of(
                    "message", "로그인이 필요합니다."
            ));
        }

        String eventSql = """
                SELECT e.event_id            AS eventId,
                       e.event_type          AS eventType,
                       e.title,
                       e.event_at            AS eventAt,
                       e.venue_name          AS venueName,
                       e.venue_address       AS venueAddress,
                       e.status,
                       e.checkin_code        AS checkinCode,
                       e.qr_checkin_enabled  AS qrCheckinEnabled,
                       e.meal_ticket_enabled AS mealTicketEnabled,
                       e.last_kiosk_no       AS lastKioskNo,
                       e.last_qr_no          AS lastQrNo
                  FROM event e
                  JOIN users u ON e.owner_id = u.user_id
                 WHERE e.event_id = ?
                   AND u.login_id = ?
                """;
        var events = jdbc.queryForList(eventSql, eventId, loginUserId.toString());
        if (events.isEmpty()) {
            return ResponseEntity.status(HttpStatus.NOT_FOUND).body(Map.of(
                    "message", "행사를 찾을 수 없거나 접근 권한이 없습니다."
            ));
        }

        String sidesSql = """
                SELECT side_id    AS sideId,
                       label,
                       sort_order AS sortOrder
                  FROM event_side
                 WHERE event_id = ?
                 ORDER BY sort_order, side_id
                """;
        var sides = jdbc.queryForList(sidesSql, eventId);

        return ResponseEntity.ok(Map.of(
                "event", events.get(0),
                "sides", sides
        ));
    }
}