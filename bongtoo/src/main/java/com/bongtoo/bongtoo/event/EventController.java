package com.bongtoo.bongtoo.event;

import java.util.List;
import java.util.Map;

import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
public class EventController {

    private final JdbcTemplate jdbc;

    public EventController(JdbcTemplate jdbc) {
        this.jdbc = jdbc;
    }

    // 행사 목록 조회
    // TODO: 관리자 로그인을 붙이면 "내 행사만" 보이게 바꾸기
    @GetMapping("/api/admin/events")
    public Map<String, Object> list() {
        String sql = """
                SELECT event_id   AS eventId,
                       event_type AS eventType,
                       title,
                       event_at   AS eventAt,
                       venue_name AS venueName,
                       status
                  FROM event
                 ORDER BY event_at
                """;
        List<Map<String, Object>> events = jdbc.queryForList(sql);
        return Map.of("data", events);
    }
}