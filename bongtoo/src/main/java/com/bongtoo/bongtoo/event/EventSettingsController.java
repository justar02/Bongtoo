package com.bongtoo.bongtoo.event;

import java.util.Map;

import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;

import jakarta.servlet.http.HttpSession;

// 관리자 행사 설정 화면: 행사 정보 수정, 접수 상태 변경 (본인 행사만 · 행사 정보는 운영자만)
@RestController
public class EventSettingsController {

    private final JdbcTemplate jdbc;
    private final com.bongtoo.bongtoo.notice.NoticeService notice;

    public EventSettingsController(JdbcTemplate jdbc, com.bongtoo.bongtoo.notice.NoticeService notice) {
        this.jdbc = jdbc;
        this.notice = notice;
    }

    public record SettingsRequest(
            String title,
            String eventAt,          // "2026-12-12 12:00" 또는 "2026-12-12T12:00"
            String venueName,
            String venueAddress,
            Boolean qrCheckinEnabled,
            Boolean mealTicketEnabled
    ) {}

    public record StatusRequest(String status) {}  // READY / OPEN / CLOSED

    // 행사 정보 · QR 접수 허용 · 식권 사용 저장
    @PutMapping("/api/admin/events/{eventId}/settings")
    public Map<String, Object> save(@PathVariable long eventId,
                                    @RequestBody SettingsRequest req,
                                    HttpSession session) {
        checkOwner(eventId, session);

        if (isBlank(req.title()) || isBlank(req.eventAt()) || isBlank(req.venueName())) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "행사명·일시·장소를 입력해 주세요");
        }

        // 행사 정보(행사명·일시·장소·주소)는 운영자(ADMIN)만 바꿀 수 있어요.
        // 신랑·신부 계정은 지금 값 그대로 보낸 경우만 통과 (QR 접수 허용·식권 사용은 직접 바꿀 수 있음)
        String newAt = req.eventAt().trim().replace('T', ' ');
        newAt = newAt.length() >= 16 ? newAt.substring(0, 16) : newAt;
        String newTitle = req.title().trim();
        String newPlace = req.venueName().trim();
        String newAddr = isBlank(req.venueAddress()) ? null : req.venueAddress().trim();
        Map<String, Object> cur = jdbc.queryForMap("""
                SELECT title, DATE_FORMAT(event_at, '%Y-%m-%d %H:%i') AS eventAt, venue_name AS venueName, venue_address AS venueAddress,
                       qr_checkin_enabled AS qr, meal_ticket_enabled AS meal
                  FROM event WHERE event_id = ?
                """, eventId);
        if (!isAdmin(session)) {
            boolean changed = !java.util.Objects.equals(newTitle, blankToNull(cur.get("title")))
                    || !newAt.equals(cur.get("eventAt"))
                    || !java.util.Objects.equals(newPlace, blankToNull(cur.get("venueName")))
                    || !java.util.Objects.equals(newAddr, blankToNull(cur.get("venueAddress")));
            if (changed) {
                throw new ResponseStatusException(HttpStatus.FORBIDDEN, "행사 정보(행사명·일시·장소·주소)는 운영자(admin)만 바꿀 수 있어요");
            }
        }

        jdbc.update("""
                UPDATE event
                   SET title = ?, event_at = ?, venue_name = ?, venue_address = ?,
                       qr_checkin_enabled = ?, meal_ticket_enabled = ?
                 WHERE event_id = ?
                """,
                newTitle, newAt, newPlace, newAddr,
                Boolean.TRUE.equals(req.qrCheckinEnabled()) ? 1 : 0,
                Boolean.TRUE.equals(req.mealTicketEnabled()) ? 1 : 0,
                eventId);

        // 알림: 실제로 바뀐 항목만
        java.util.List<String> changes = new java.util.ArrayList<>();
        if (!java.util.Objects.equals(newTitle, blankToNull(cur.get("title")))) changes.add("행사명 → " + newTitle);
        if (!newAt.equals(cur.get("eventAt"))) changes.add("일시 " + cur.get("eventAt") + " → " + newAt);
        if (!java.util.Objects.equals(newPlace, blankToNull(cur.get("venueName")))) changes.add("장소 → " + newPlace);
        if (!java.util.Objects.equals(newAddr, blankToNull(cur.get("venueAddress")))) changes.add("주소 → " + (newAddr == null ? "(비움)" : newAddr));
        boolean qrNow = Boolean.TRUE.equals(req.qrCheckinEnabled());
        boolean mealNow = Boolean.TRUE.equals(req.mealTicketEnabled());
        if (qrNow != truthy(cur.get("qr"))) changes.add("QR 접수 " + (qrNow ? "켬" : "끔"));
        if (mealNow != truthy(cur.get("meal"))) changes.add("식권 사용 " + (mealNow ? "켬" : "끔"));
        if (!changes.isEmpty()) notice.add(eventId, "SETTINGS", "행사 설정 변경 · " + String.join(", ", changes));

        return Map.of("data", Map.of("eventId", eventId, "saved", true));
    }

    // 접수 시작(OPEN) · 접수 종료(CLOSED)
    @PatchMapping("/api/admin/events/{eventId}/status")
    public Map<String, Object> status(@PathVariable long eventId,
                                      @RequestBody StatusRequest req,
                                      HttpSession session) {
        checkOwner(eventId, session);

        String s = req.status() == null ? "" : req.status();
        if (!s.equals("READY") && !s.equals("OPEN") && !s.equals("CLOSED")) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "상태는 READY, OPEN, CLOSED 중 하나입니다");
        }
        String before = jdbc.queryForObject("SELECT status FROM event WHERE event_id = ?", String.class, eventId);
        jdbc.update("UPDATE event SET status = ? WHERE event_id = ?", s, eventId);
        if (!s.equals(before)) {
            notice.add(eventId, "STATUS", "접수 상태 변경 · " + statusName(before) + " → " + statusName(s));
        }
        return Map.of("data", Map.of("eventId", eventId, "status", s));
    }

    private static String statusName(String s) {
        return "OPEN".equals(s) ? "접수 중" : "CLOSED".equals(s) ? "접수 종료" : "준비";
    }

    private static boolean truthy(Object v) {
        if (v instanceof Boolean b) return b;
        if (v instanceof Number n) return n.intValue() != 0;
        return v != null && ("1".equals(v.toString()) || "true".equalsIgnoreCase(v.toString()));
    }

    // 로그인 확인 + 본인 행사인지 확인
    private void checkOwner(long eventId, HttpSession session) {
        Object loginId = session.getAttribute("LOGIN_USER_ID");
        if (loginId == null) {
            throw new ResponseStatusException(HttpStatus.UNAUTHORIZED, "로그인이 필요합니다");
        }
        // ADMIN 은 모든 행사, 신랑·신부는 본인 행사만
        Integer count = jdbc.queryForObject("""
                SELECT COUNT(*) FROM event e
                  JOIN users owner ON owner.user_id = e.owner_id
                  JOIN users me    ON me.login_id = ?
                 WHERE e.event_id = ? AND (me.role = 'ADMIN' OR owner.user_id = me.user_id)
                """, Integer.class, loginId.toString(), eventId);
        if (count == null || count == 0) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "본인 행사만 수정할 수 있습니다");
        }
    }

    // 로그인한 계정이 운영자(ADMIN)인지 DB에서 확인 (세션 값만 믿지 않기)
    private boolean isAdmin(HttpSession session) {
        Object loginId = session.getAttribute("LOGIN_USER_ID");
        if (loginId == null) return false;
        String role = jdbc.queryForList("SELECT role FROM users WHERE login_id = ?", String.class, loginId.toString())
                .stream().findFirst().orElse("");
        return "ADMIN".equalsIgnoreCase(role);
    }

    private static String blankToNull(Object v) {
        return v == null || v.toString().isBlank() ? null : v.toString().trim();
    }

    private boolean isBlank(String s) {
        return s == null || s.isBlank();
    }
}
