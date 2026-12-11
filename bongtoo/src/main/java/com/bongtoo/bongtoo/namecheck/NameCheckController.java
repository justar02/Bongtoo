package com.bongtoo.bongtoo.namecheck;

import java.util.Map;

import jakarta.servlet.http.HttpSession;

import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RestController;

/**
 * 하객 이름 검사 (로그인 없음)
 *   POST /api/public/name-check   { "name": "망고엄마" }
 *   → { "data": { "verdict": "BLOCK", "stage": "AI", "message": "...", "suggestion": null } }
 *
 * 한 사람(세션)이 10분에 AI 판별을 20번까지만 쓸 수 있어요. 넘으면 규칙 결과만 줘요.
 */
@RestController
public class NameCheckController {

    public record NameCheckRequest(String name) { }

    private static final int PER_SESSION = 20;
    private static final long WINDOW_MS = 10 * 60 * 1000L;

    private final NameCheckService service;

    public NameCheckController(NameCheckService service) {
        this.service = service;
    }

    @PostMapping("/api/public/name-check")
    public Map<String, Object> check(@RequestBody NameCheckRequest req, HttpSession session) {
        String name = req == null || req.name() == null ? "" : req.name();
        if (name.length() > 50) name = name.substring(0, 50);
        return Map.of("data", service.check(name, takeSessionSlot(session)).toMap());
    }

    private static boolean takeSessionSlot(HttpSession session) {
        long now = System.currentTimeMillis();
        Object start = session.getAttribute("NAME_CHECK_START");
        Object count = session.getAttribute("NAME_CHECK_COUNT");
        if (!(start instanceof Long s) || now - s > WINDOW_MS) {
            session.setAttribute("NAME_CHECK_START", now);
            session.setAttribute("NAME_CHECK_COUNT", 1);
            return true;
        }
        int n = count instanceof Integer c ? c : 0;
        if (n >= PER_SESSION) return false;
        session.setAttribute("NAME_CHECK_COUNT", n + 1);
        return true;
    }
}
