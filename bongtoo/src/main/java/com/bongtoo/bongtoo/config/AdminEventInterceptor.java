package com.bongtoo.bongtoo.config;

import java.util.Map;

import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import jakarta.servlet.http.HttpSession;

import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Component;
import org.springframework.web.server.ResponseStatusException;
import org.springframework.web.servlet.HandlerInterceptor;
import org.springframework.web.servlet.HandlerMapping;

import com.bongtoo.bongtoo.auth.EventAccess;

/**
 * /api/admin/events/{eventId}/** 로 들어오는 모든 요청을 먼저 검사
 *  - 로그인 안 함        → 401
 *  - 관리할 수 없는 행사 → 403 (신랑·신부 계정이 남의 행사에 접근)
 * 하객 목록·통계·CSV·식권·설정 API 가 모두 여기서 한 번에 보호돼요.
 */
@Component
public class AdminEventInterceptor implements HandlerInterceptor {

    private final EventAccess access;

    public AdminEventInterceptor(EventAccess access) {
        this.access = access;
    }

    @Override
    public boolean preHandle(HttpServletRequest req, HttpServletResponse res, Object handler) {
        if ("OPTIONS".equalsIgnoreCase(req.getMethod())) return true;   // CORS 사전 요청은 통과

        @SuppressWarnings("unchecked")
        Map<String, String> vars = (Map<String, String>) req.getAttribute(HandlerMapping.URI_TEMPLATE_VARIABLES_ATTRIBUTE);
        String eventIdText = vars == null ? null : vars.get("eventId");
        if (eventIdText == null) return true;                           // eventId 없는 주소는 컨트롤러가 처리

        HttpSession session = req.getSession(false);
        Object loginId = session == null ? null : session.getAttribute("LOGIN_USER_ID");
        if (loginId == null) {
            throw new ResponseStatusException(HttpStatus.UNAUTHORIZED, "로그인이 필요해요");
        }
        long eventId;
        try {
            eventId = Long.parseLong(eventIdText);
        } catch (NumberFormatException e) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "행사 번호가 올바르지 않아요");
        }
        if (!access.canManage(eventId, loginId.toString())) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "내 행사만 관리할 수 있어요");
        }
        return true;
    }
}
