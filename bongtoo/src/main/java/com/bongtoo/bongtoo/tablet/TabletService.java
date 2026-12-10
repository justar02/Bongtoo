package com.bongtoo.bongtoo.tablet;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.List;
import java.util.Map;
import java.util.Optional;

import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

/**
 * 태블릿 접수 관련 DB 작업 모음
 *  - 입장 PIN 확인
 *  - 행사 정보 + 측(event_side) + 자주 쓰는 소속 조회
 *  - 하객 저장 + 태블릿 번호(1번~) 발급
 */
@Service
public class TabletService {

    private final JdbcTemplate jdbc;

    public TabletService(JdbcTemplate jdbc) {
        this.jdbc = jdbc;
    }

    // ==================== 입장 PIN ====================

    /** checkinCode + PIN 이 맞으면 eventId, 틀리면 빈 값 */
    public Optional<Long> findEventByPin(String checkinCode, String pin) {
        List<Map<String, Object>> rows = jdbc.queryForList(
                "SELECT event_id, access_pin_hash FROM event WHERE checkin_code = ?", checkinCode);
        if (rows.isEmpty()) return Optional.empty();

        String saved = String.valueOf(rows.get(0).get("access_pin_hash"));
        // 지금은 행사 생성 시 PIN 이 그대로 저장되고 있어서 둘 다 허용 (나중에 해시만 쓰도록 정리)
        boolean ok = saved.equals(pin) || saved.equalsIgnoreCase(sha256(pin));
        return ok ? Optional.of(((Number) rows.get(0).get("event_id")).longValue()) : Optional.empty();
    }

    // ==================== 행사 정보 ====================

    /** 태블릿 화면 상단·측 선택·소속 버튼에 쓸 정보 */
    public Map<String, Object> loadEvent(long eventId) {
        List<Map<String, Object>> events = jdbc.queryForList("""
                SELECT event_id     AS eventId,
                       event_type   AS eventType,
                       title,
                       DATE_FORMAT(event_at, '%Y-%m-%d %H:%i') AS eventAt,
                       venue_name   AS venueName,
                       status,
                       checkin_code AS checkinCode,
                       meal_ticket_enabled AS mealTicketEnabled
                  FROM event
                 WHERE event_id = ?
                """, eventId);
        if (events.isEmpty()) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "행사를 찾을 수 없어요");
        }

        List<Map<String, Object>> sides = jdbc.queryForList("""
                SELECT side_id AS sideId, label, sort_order AS sortOrder
                  FROM event_side WHERE event_id = ? ORDER BY sort_order, side_id
                """, eventId);

        // "자주 쓰는 소속": 이 행사에서 많이 나온 소속 6개
        // TODO: 신랑·신부가 미리 등록하는 소속 목록 테이블이 생기면 그걸 먼저 보여 주기
        List<String> affiliations = jdbc.queryForList("""
                SELECT affiliation FROM guest
                 WHERE event_id = ? AND deleted_at IS NULL
                 GROUP BY affiliation
                 ORDER BY COUNT(*) DESC, MAX(created_at) DESC
                 LIMIT 6
                """, String.class, eventId);

        return Map.of("event", events.get(0), "sides", sides, "affiliations", affiliations);
    }

    // ==================== 하객 저장 ====================

    /**
     * 태블릿 접수 저장 → 접수 번호(1번부터) 돌려줌
     * @Transactional: 번호 올리기와 저장이 한 묶음. 저장이 실패하면 번호도 되돌아가서 번호가 건너뛰지 않아요.
     */
    @Transactional
    public int createGuest(long eventId, TabletController.TabletGuestRequest req) {

        // ① 이 측(sideId)이 정말 이 행사의 측인지 확인
        Integer sideOk = jdbc.queryForObject(
                "SELECT COUNT(*) FROM event_side WHERE event_id = ? AND side_id = ?",
                Integer.class, eventId, req.sideId());
        if (sideOk == null || sideOk == 0) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "측 정보가 올바르지 않아요");
        }

        // ② 행사 줄을 잠그고 다음 번호 가져오기 (태블릿 여러 대가 동시에 눌러도 번호가 안 겹침)
        List<Map<String, Object>> rows = jdbc.queryForList(
                "SELECT status, last_kiosk_no + 1 AS nextNo FROM event WHERE event_id = ? FOR UPDATE", eventId);
        if (rows.isEmpty()) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "행사를 찾을 수 없어요");
        }
        if (!"OPEN".equals(rows.get(0).get("status"))) {
            throw new ResponseStatusException(HttpStatus.CONFLICT,
                    "아직 접수 중인 행사가 아니에요. 관리자 화면에서 [접수 시작]을 눌러 주세요.");
        }
        int receiptNo = ((Number) rows.get(0).get("nextNo")).intValue();
        if (receiptNo >= 5001) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "태블릿 번호(1~5000)를 모두 사용했어요");
        }

        // ③ 번호 카운터 올리기
        jdbc.update("UPDATE event SET last_kiosk_no = ? WHERE event_id = ?", receiptNo, eventId);

        // ④ 하객 저장
        //    - relation 칸(20자)에는 친척/지인/직장/기타 만 저장, 기타 상세는 memo 에 남김
        //    - 태블릿 하객은 접수대에서 식권을 바로 받으니까 식사 인원이 있으면 지급 시각도 기록
        String memo = "기타".equals(req.relation()) && req.relationDetail() != null && !req.relationDetail().isBlank()
                ? "관계: " + req.relationDetail().trim()
                : null;

        jdbc.update("""
                INSERT INTO guest (event_id, side_id, receipt_no, name, relation, affiliation,
                                   amount, pay_method, entry_channel, meal_count, ticket_issued_at, memo)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'KIOSK', ?, IF(? > 0, NOW(), NULL), ?)
                """,
                eventId, req.sideId(), receiptNo, req.name().trim(), req.relation(), req.affiliation().trim(),
                req.amount(), req.payMethod(), req.mealCount(), req.mealCount(), memo);

        return receiptNo;
    }

    // ==================== 도우미 메뉴: 번호로 확인 · 식권 지급 ====================

    /** 접수 번호로 하객 확인 (금액은 안 보여 줌) */
    public Map<String, Object> findByReceipt(long eventId, int receiptNo) {
        List<Map<String, Object>> rows = jdbc.queryForList("""
                SELECT g.receipt_no    AS receiptNo,
                       g.name,
                       s.label         AS side,
                       g.entry_channel AS entryChannel,
                       g.pay_method    AS payMethod,
                       g.meal_count    AS mealCount,
                       DATE_FORMAT(g.ticket_issued_at, '%H:%i') AS ticketIssuedAt
                  FROM guest g
                  JOIN event_side s ON s.side_id = g.side_id
                 WHERE g.event_id = ? AND g.receipt_no = ? AND g.deleted_at IS NULL
                """, eventId, receiptNo);
        if (rows.isEmpty()) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, receiptNo + "번 접수 기록이 없어요");
        }
        return rows.get(0);
    }

    /** 식권 지급: 아직 안 받은 사람만 지급 시각을 기록 (번호당 한 번만) */
    public Map<String, Object> issueTicket(long eventId, int receiptNo) {
        int updated = jdbc.update("""
                UPDATE guest SET ticket_issued_at = NOW()
                 WHERE event_id = ? AND receipt_no = ? AND deleted_at IS NULL
                   AND ticket_issued_at IS NULL AND meal_count > 0
                """, eventId, receiptNo);

        Map<String, Object> g = findByReceipt(eventId, receiptNo);    // 없으면 여기서 404
        if (updated == 0) {
            if (((Number) g.get("mealCount")).intValue() == 0) {
                throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "식사 인원이 0명이라 지급할 식권이 없어요");
            }
            throw new ResponseStatusException(HttpStatus.CONFLICT, "이미 식권을 받았어요 (" + g.get("ticketIssuedAt") + ")");
        }
        return g;
    }

    // ==================== 관리자 승인용 ====================

    /** 이 관리자(login_id)가 이 행사의 주인인지 */
    public boolean isOwner(long eventId, String loginId) {
        // ADMIN 은 모든 행사, 신랑·신부는 본인 행사만
        Integer n = jdbc.queryForObject("""
                SELECT COUNT(*) FROM event e
                  JOIN users owner ON owner.user_id = e.owner_id
                  JOIN users me    ON me.login_id = ?
                 WHERE e.event_id = ? AND (me.role = 'ADMIN' OR owner.user_id = me.user_id)
                """, Integer.class, loginId, eventId);
        return n != null && n > 0;
    }

    static String sha256(String input) {
        try {
            byte[] hash = MessageDigest.getInstance("SHA-256").digest(input.getBytes(StandardCharsets.UTF_8));
            StringBuilder sb = new StringBuilder();
            for (byte b : hash) sb.append(String.format("%02x", b));
            return sb.toString();
        } catch (Exception e) {
            throw new IllegalStateException(e);
        }
    }
}
