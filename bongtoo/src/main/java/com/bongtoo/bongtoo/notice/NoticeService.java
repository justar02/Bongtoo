package com.bongtoo.bongtoo.notice;

import java.util.List;
import java.util.Map;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.web.context.request.RequestContextHolder;
import org.springframework.web.context.request.ServletRequestAttributes;

import jakarta.servlet.http.HttpSession;

/**
 * 관리자 알림 (상단 종 아이콘)
 *  - 관리자 화면에서 무언가 "수정"하면 행사별로 한 줄 남겨요 → 같은 행사를 보는 다른 계정(운영자·신랑·신부)에게 알림
 *  - 지금 로그인한 계정을 세션에서 알아서 찾으니, 컨트롤러에서는 add(행사, 종류, 문장) 만 부르면 돼요
 *  - 알림 저장이 실패해도(예: 11번 SQL 미실행) 원래 작업은 그대로 성공하게 예외를 삼켜요
 */
@Service
public class NoticeService {

    private static final Logger log = LoggerFactory.getLogger(NoticeService.class);

    private final JdbcTemplate jdbc;

    public NoticeService(JdbcTemplate jdbc) {
        this.jdbc = jdbc;
    }

    public void add(long eventId, String kind, String message) {
        try {
            String loginId = currentLoginId();
            Long userId = null;
            String name = "관리자";
            String role = null;
            if (loginId != null) {
                List<Map<String, Object>> rows = jdbc.queryForList(
                        "SELECT user_id, name, role FROM users WHERE login_id = ?", loginId);
                if (!rows.isEmpty()) {
                    Map<String, Object> u = rows.get(0);
                    userId = ((Number) u.get("user_id")).longValue();
                    Object n = u.get("name");
                    name = n == null || n.toString().isBlank() ? loginId : n.toString();
                    role = u.get("role") == null ? null : u.get("role").toString();
                }
            }
            String msg = message.length() > 300 ? message.substring(0, 299) + "…" : message;
            jdbc.update("""
                    INSERT INTO event_notice (event_id, user_id, actor_name, actor_role, kind, message)
                    VALUES (?, ?, ?, ?, ?, ?)
                    """, eventId, userId, name.length() > 50 ? name.substring(0, 50) : name, role, kind, msg);
        } catch (Exception e) {
            log.warn("알림 저장 실패 (DB/11_add_event_notice.sql 실행 여부 확인): {}", e.getMessage());
        }
    }

    /** 접수 번호 표시: #0012, #5001 */
    public static String no(Object receiptNo) {
        return "#" + String.format("%04d", ((Number) receiptNo).intValue());
    }

    /** 금액 표시: 50,000원 */
    public static String won(Object amount) {
        return String.format("%,d원", ((Number) amount).longValue());
    }

    public static String pay(Object payMethod) {
        return "TRANSFER".equals(String.valueOf(payMethod)) ? "계좌이체" : "현장 봉투";
    }

    private String currentLoginId() {
        if (!(RequestContextHolder.getRequestAttributes() instanceof ServletRequestAttributes attrs)) return null;
        HttpSession session = attrs.getRequest().getSession(false);
        Object id = session == null ? null : session.getAttribute("LOGIN_USER_ID");
        return id == null ? null : id.toString();
    }
}
