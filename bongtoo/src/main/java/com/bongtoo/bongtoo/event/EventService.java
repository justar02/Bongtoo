package com.bongtoo.bongtoo.event;

import java.security.SecureRandom;
import java.util.List;
import java.util.Map;
import java.util.Optional;

import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class EventService {

    private static final String CHECKIN_CHARS = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789";
    private static final String EVENT_COLUMNS = """
            e.event_id            AS eventId,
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
            """;

    private final JdbcTemplate jdbc;
    private final SecureRandom random = new SecureRandom();

    public EventService(JdbcTemplate jdbc) {
        this.jdbc = jdbc;
    }
    // 로그인 ID로 관리자 user_id 조회
    public Optional<Object> findOwnerIdByLoginId(String loginId) {
        var users = jdbc.queryForList(
                "SELECT user_id FROM users WHERE login_id = ?",
                loginId
        );
        if (users.isEmpty()) {
            return Optional.empty();
        }
        return Optional.ofNullable(users.get(0).get("user_id"));
    }
    // 로그인한 관리자의 행사 목록 조회
    // ADMIN 계정이면 전체 행사, 신랑·신부 계정이면 본인 행사만
    public List<?> findEventsByLoginId(String loginId) {
        String sql = "SELECT " + EVENT_COLUMNS + ", u.name AS ownerName, u.login_id AS ownerLoginId" + """
                  FROM event e
                  JOIN users u  ON e.owner_id = u.user_id
                  JOIN users me ON me.login_id = ?
                 WHERE me.role = 'ADMIN' OR u.user_id = me.user_id
                 ORDER BY e.event_at
                """;
        return jdbc.queryForList(sql, loginId);
    }
    // 본인 행사 상세 및 event_side 목록 조회
    public Optional<?> findEventDetail(Long eventId, String loginId) {
        String eventSql = "SELECT " + EVENT_COLUMNS + """
                  FROM event e
                  JOIN users u  ON e.owner_id = u.user_id
                  JOIN users me ON me.login_id = ?
                 WHERE e.event_id = ?
                   AND (me.role = 'ADMIN' OR u.user_id = me.user_id)
                """;
        var events = jdbc.queryForList(eventSql, loginId, eventId);
        if (events.isEmpty()) {
            return Optional.empty();
        }

        var sides = jdbc.queryForList(
                "SELECT side_id AS sideId, label, sort_order AS sortOrder FROM event_side WHERE event_id = ? ORDER BY sort_order, side_id",
                eventId
        );
        return Optional.of(Map.of(
                "event", events.get(0),
                "sides", sides
        ));
    }
    // 행사 등록 및 기본 event_side 생성
    // @Transactional: INSERT 와 LAST_INSERT_ID() 를 같은 DB 연결에서 실행 + 중간에 실패하면 전부 되돌림
    @Transactional
    public Map<String, Object> createEvent(Object ownerId, Map<String, Object> body) {
        String eventType = textOrEmpty(body.get("eventType"));
        String title = textOrEmpty(body.get("title"));
        String eventAt = textOrEmpty(body.get("eventAt"));
        String venueName = textOrEmpty(body.get("venueName"));
        String venueAddress = body.get("venueAddress") == null ? null : body.get("venueAddress").toString().trim();
        String accessPinHash = textOrEmpty(body.get("accessPinHash"));

        if (!"WEDDING".equals(eventType) && !"FUNERAL".equals(eventType)) {
            throw new IllegalArgumentException("eventType은 WEDDING 또는 FUNERAL이어야 합니다.");
        }
        if (title.isEmpty() || eventAt.isEmpty() || venueName.isEmpty() || accessPinHash.isEmpty()) {
            throw new IllegalArgumentException("title, eventAt, venueName, accessPinHash는 필수입니다.");
        }

        int qrCheckinEnabled = toIntFlag(body.get("qrCheckinEnabled"), 1);
        int mealTicketEnabled = toIntFlag(body.get("mealTicketEnabled"), "FUNERAL".equals(eventType) ? 0 : 1);
        String checkinCode = generateCheckinCode();

        String insertSql = """
                INSERT INTO event (
                    owner_id, event_type, title, event_at,
                    venue_name, venue_address, access_pin_hash,
                    status, checkin_code, qr_checkin_enabled, meal_ticket_enabled,
                    last_kiosk_no, last_qr_no
                ) VALUES (?, ?, ?, ?, ?, ?, ?, 'READY', ?, ?, ?, 0, 5000)
                """;
        jdbc.update(
                insertSql,
                ownerId, eventType, title, eventAt,
                venueName, venueAddress, accessPinHash,
                checkinCode, qrCheckinEnabled, mealTicketEnabled
        );

        Long eventId = jdbc.queryForObject("SELECT LAST_INSERT_ID()", Long.class);
        insertDefaultSides(eventId, eventType);

        var sides = jdbc.queryForList(
                "SELECT side_id AS sideId, label, sort_order AS sortOrder FROM event_side WHERE event_id = ? ORDER BY sort_order, side_id",
                eventId
        );
        return Map.of(
                "eventId", eventId,
                "checkinCode", checkinCode,
                "sides", sides
        );
    }
    // 행사 유형별 기본 event_side 추가
    private void insertDefaultSides(Long eventId, String eventType) {
        String sql = "INSERT INTO event_side (event_id, label, sort_order) VALUES (?, ?, ?)";
        if ("FUNERAL".equals(eventType)) {
            jdbc.update(sql, eventId, "상주", 1);
            return;
        }
        jdbc.update(sql, eventId, "신랑측", 1);
        jdbc.update(sql, eventId, "신부측", 2);
    }
    // 문자열 입력값 공백 제거 및 기본값 처리
    private String textOrEmpty(Object raw) {
        return raw == null ? "" : raw.toString().trim();
    }
    // 0/1 또는 boolean 입력값을 정수 플래그로 변환
    private int toIntFlag(Object raw, int defaultValue) {
        if (raw == null) {
            return defaultValue;
        }
        if (raw instanceof Boolean b) {
            return b ? 1 : 0;
        }
        String s = raw.toString().trim();
        if ("1".equals(s) || "true".equalsIgnoreCase(s)) {
            return 1;
        }
        if ("0".equals(s) || "false".equalsIgnoreCase(s)) {
            return 0;
        }
        return defaultValue;
    }
    // 10자리 체크인 코드 생성
    private String generateCheckinCode() {
        StringBuilder sb = new StringBuilder(10);
        for (int i = 0; i < 10; i++) {
            sb.append(CHECKIN_CHARS.charAt(random.nextInt(CHECKIN_CHARS.length())));
        }
        return sb.toString();
    }
}