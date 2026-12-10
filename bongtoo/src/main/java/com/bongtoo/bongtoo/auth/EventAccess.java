package com.bongtoo.bongtoo.auth;

import java.util.List;

import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;

/**
 * 계정 권한 확인 한 곳에 모으기
 *  - ADMIN  : 등록된 모든 행사를 관리
 *  - OWNER  : 신랑·신부 계정. 자기 행사(event.owner_id)만 관리
 */
@Component
public class EventAccess {

    private final JdbcTemplate jdbc;

    public EventAccess(JdbcTemplate jdbc) {
        this.jdbc = jdbc;
    }

    /** users.role 이 ADMIN 인지 (role 이 없거나 다르면 false) */
    public boolean isAdmin(String loginId) {
        if (loginId == null) return false;
        List<String> roles = jdbc.queryForList(
                "SELECT role FROM users WHERE login_id = ?", String.class, loginId);
        return !roles.isEmpty() && "ADMIN".equalsIgnoreCase(roles.get(0));
    }

    /** 이 계정이 이 행사를 관리할 수 있는지: ADMIN 이면 모든 행사, 아니면 본인 행사만 */
    public boolean canManage(long eventId, String loginId) {
        if (loginId == null) return false;
        Integer n = jdbc.queryForObject("""
                SELECT COUNT(*)
                  FROM event e
                  JOIN users owner ON owner.user_id = e.owner_id
                  JOIN users me    ON me.login_id = ?
                 WHERE e.event_id = ?
                   AND (me.role = 'ADMIN' OR owner.user_id = me.user_id)
                """, Integer.class, loginId, eventId);
        return n != null && n > 0;
    }

    /** 로그인한 계정의 user_id (admin_log 기록용) */
    public Long userId(String loginId) {
        List<Long> ids = jdbc.queryForList(
                "SELECT user_id FROM users WHERE login_id = ?", Long.class, loginId);
        return ids.isEmpty() ? null : ids.get(0);
    }
}
