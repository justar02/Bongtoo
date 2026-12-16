package com.bongtoo.bongtoo.notice;

import java.util.List;
import java.util.Map;

import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RestController;

import jakarta.servlet.http.HttpSession;

/**
 * 관리자 알림 목록 (최근 30건)
 *  - /api/admin/events/{id}/** 라서 AdminEventInterceptor 가 로그인·행사 소유권을 먼저 확인해요
 *  - mine = 내가 한 수정 (화면에서 알림 개수에는 안 셈)
 */
@RestController
public class NoticeController {

    private final JdbcTemplate jdbc;

    public NoticeController(JdbcTemplate jdbc) {
        this.jdbc = jdbc;
    }

    @GetMapping("/api/admin/events/{eventId}/notices")
    public Map<String, Object> list(@PathVariable long eventId, HttpSession session) {
        Object loginId = session.getAttribute("LOGIN_USER_ID");
        try {
            List<Map<String, Object>> rows = jdbc.queryForList("""
                    SELECT n.notice_id  AS id,
                           n.kind,
                           n.message,
                           n.actor_name AS actorName,
                           n.actor_role AS actorRole,
                           (u.login_id <=> ?) AS mine,
                           DATE_FORMAT(n.created_at, '%Y-%m-%d %H:%i:%s') AS createdAt
                      FROM event_notice n
                      LEFT JOIN users u ON u.user_id = n.user_id
                     WHERE n.event_id = ?
                     ORDER BY n.notice_id DESC
                     LIMIT 30
                    """, loginId == null ? null : loginId.toString(), eventId);
            rows.forEach(r -> r.put("mine", r.get("mine") != null && ((Number) r.get("mine")).intValue() == 1));
            return Map.of("data", rows, "ready", true);
        } catch (Exception e) {
            // 11번 SQL 을 아직 안 돌린 서버: 화면은 "알림 없음"으로 보여요
            return Map.of("data", List.of(), "ready", false);
        }
    }
}
