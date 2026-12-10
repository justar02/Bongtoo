package com.bongtoo.bongtoo.guest;

import java.util.List;
import java.util.Map;

import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;

import jakarta.servlet.http.HttpSession;

/**
 * 관리자 화면 [식권] 메뉴: 식권 지급 · 지급 취소
 *
 *  POST   /api/admin/events/{eventId}/guests/receipt/{receiptNo}/ticket   식권 지급 (번호당 한 번)
 *  DELETE /api/admin/events/{eventId}/guests/receipt/{receiptNo}/ticket   지급 취소 (잘못 줬을 때)
 *
 *  - 로그인한 관리자가 "자기 행사"일 때만 가능
 *  - 누가 언제 지급·취소했는지 admin_log 에 남겨요
 *  - 태블릿 [도우미 메뉴] 지급과 같은 칸(guest.ticket_issued_at)을 쓰므로 어디서 줘도 한 번만 지급돼요
 */
@RestController
public class AdminTicketController {

    private final JdbcTemplate jdbc;

    public AdminTicketController(JdbcTemplate jdbc) {
        this.jdbc = jdbc;
    }

    // ==================== 식권 지급 ====================

    @PostMapping("/api/admin/events/{eventId}/guests/receipt/{receiptNo}/ticket")
    @Transactional
    public Map<String, Object> issue(@PathVariable("eventId") long eventId,
                                     @PathVariable("receiptNo") int receiptNo,
                                     HttpSession session) {
        long userId = requireOwner(eventId, session);

        // 아직 안 받은 사람만 지급 시각 기록 → 바뀐 줄이 1이면 성공, 0이면 이유 확인
        int updated = jdbc.update("""
                UPDATE guest SET ticket_issued_at = NOW()
                 WHERE event_id = ? AND receipt_no = ? AND deleted_at IS NULL
                   AND ticket_issued_at IS NULL AND meal_count > 0
                """, eventId, receiptNo);

        Map<String, Object> g = findGuest(eventId, receiptNo);
        if (updated == 0) {
            if (((Number) g.get("mealCount")).intValue() == 0) {
                throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "식사 인원이 0명이라 지급할 식권이 없어요");
            }
            throw new ResponseStatusException(HttpStatus.CONFLICT, "이미 식권을 받았어요 (" + g.get("ticketIssuedAt") + ")");
        }

        log(userId, "TICKET", g, "식권 " + g.get("mealCount") + "장 지급 (관리자 화면)");
        return Map.of("data", g);
    }

    // ==================== 지급 취소 ====================

    @DeleteMapping("/api/admin/events/{eventId}/guests/receipt/{receiptNo}/ticket")
    @Transactional
    public Map<String, Object> cancel(@PathVariable("eventId") long eventId,
                                      @PathVariable("receiptNo") int receiptNo,
                                      HttpSession session) {
        long userId = requireOwner(eventId, session);

        int updated = jdbc.update("""
                UPDATE guest SET ticket_issued_at = NULL
                 WHERE event_id = ? AND receipt_no = ? AND deleted_at IS NULL
                   AND ticket_issued_at IS NOT NULL
                """, eventId, receiptNo);

        Map<String, Object> g = findGuest(eventId, receiptNo);
        if (updated == 0) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "아직 식권을 받지 않은 하객이에요");
        }

        log(userId, "TICKET_CANCEL", g, "식권 지급 취소 (관리자 화면)");
        return Map.of("data", g);
    }

    // ==================== 공통 ====================

    /** 로그인 + 이 행사의 주인인지 확인 → 관리자 user_id */
    private long requireOwner(long eventId, HttpSession session) {
        Object loginId = session.getAttribute("LOGIN_USER_ID");
        if (loginId == null) {
            throw new ResponseStatusException(HttpStatus.UNAUTHORIZED, "로그인이 필요해요");
        }
        // ADMIN 은 모든 행사, 신랑·신부는 본인 행사만 → 기록에는 실제로 누른 계정의 user_id
        List<Long> ids = jdbc.queryForList("""
                SELECT me.user_id FROM event e
                  JOIN users owner ON owner.user_id = e.owner_id
                  JOIN users me    ON me.login_id = ?
                 WHERE e.event_id = ? AND (me.role = 'ADMIN' OR owner.user_id = me.user_id)
                """, Long.class, loginId.toString(), eventId);
        if (ids.isEmpty()) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "내 행사만 관리할 수 있어요");
        }
        return ids.get(0);
    }

    private Map<String, Object> findGuest(long eventId, int receiptNo) {
        List<Map<String, Object>> rows = jdbc.queryForList("""
                SELECT g.guest_id   AS guestId,
                       g.receipt_no AS receiptNo,
                       g.name,
                       g.meal_count AS mealCount,
                       DATE_FORMAT(g.ticket_issued_at, '%Y-%m-%d %H:%i:%s') AS ticketIssuedAt
                  FROM guest g
                 WHERE g.event_id = ? AND g.receipt_no = ? AND g.deleted_at IS NULL
                """, eventId, receiptNo);
        if (rows.isEmpty()) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, receiptNo + "번 접수 기록이 없어요");
        }
        return rows.get(0);
    }

    /** 관리자 작업 기록 (admin_log: action 20자 이내) */
    private void log(long userId, String action, Map<String, Object> g, String detail) {
        jdbc.update("INSERT INTO admin_log (user_id, action, target_id, detail) VALUES (?, ?, ?, ?)",
                userId, action, g.get("guestId"), "#" + g.get("receiptNo") + " " + g.get("name") + " · " + detail);
    }
}
