package com.bongtoo.bongtoo.event;

import java.util.Map;

import jakarta.servlet.http.HttpSession;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RestController;

@RestController
public class EventController {

    private final EventService eventService;

    public EventController(EventService eventService) {
        this.eventService = eventService;
    }

    // 관리자 행사 목록 조회
    @GetMapping("/api/admin/events")
    public ResponseEntity<?> list(HttpSession session) {
        Object loginUserId = session.getAttribute("LOGIN_USER_ID");
        if (loginUserId == null) {
            return unauthorized("로그인이 필요합니다.");
        }
        return ResponseEntity.ok(Map.of("data", eventService.findEventsByLoginId(loginUserId.toString())));
    }

    // 관리자 행사 상세 및 측 조회
    @GetMapping("/api/admin/events/{eventId}")
    public ResponseEntity<?> detail(@PathVariable Long eventId, HttpSession session) {
        Object loginUserId = session.getAttribute("LOGIN_USER_ID");
        if (loginUserId == null) {
            return unauthorized("로그인이 필요합니다.");
        }
        return eventService.findEventDetail(eventId, loginUserId.toString())
                .<ResponseEntity<?>>map(ResponseEntity::ok)
                .orElseGet(() -> ResponseEntity.status(HttpStatus.NOT_FOUND).body(Map.of(
                        "message", "행사를 찾을 수 없거나 접근 권한이 없습니다."
                )));
    }

    // 새 행사 생성 및 기본 event_side 생성
    @PostMapping("/api/admin/events")
    public ResponseEntity<?> create(@RequestBody Map<String, Object> body, HttpSession session) {
        Object loginUserId = session.getAttribute("LOGIN_USER_ID");
        if (loginUserId == null) {
            return unauthorized("로그인이 필요합니다.");
        }

        var ownerId = eventService.findOwnerIdByLoginId(loginUserId.toString());
        if (ownerId.isEmpty()) {
            return unauthorized("유효하지 않은 사용자 세션입니다.");
        }

        try {
            Map<String, Object> created = eventService.createEvent(ownerId.get(), body);
            return ResponseEntity.status(HttpStatus.CREATED).body(created);
        } catch (IllegalArgumentException e) {
            return ResponseEntity.badRequest().body(Map.of("message", e.getMessage()));
        }
    }
    // 로그인 미인증(401) 응답 생성
    private ResponseEntity<?> unauthorized(String message) {
        return ResponseEntity.status(HttpStatus.UNAUTHORIZED).body(Map.of("message", message));
    }
}