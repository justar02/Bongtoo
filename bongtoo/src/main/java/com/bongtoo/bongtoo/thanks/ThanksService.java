package com.bongtoo.bongtoo.thanks;

import java.sql.PreparedStatement;
import java.sql.Statement;
import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.support.GeneratedKeyHolder;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import org.springframework.web.server.ResponseStatusException;

/**
 * 감사 문자: 받을 수 있는 하객 목록 · 즉시 발송 · 예약 발송 · 발송 기록
 *
 * 보낼 수 있는 하객 = 카카오·네이버로 로그인해서 QR 접수 (login_provider)
 *                   + 접수할 때 "감사 문자 받기"에 동의 (thanks_agree = 1)
 *                   + 연락처 있음
 * 이미 보냈거나 예약된 하객에게는 다시 보내지 않아요. (두 번 가는 것 방지)
 */
@Service
public class ThanksService {

    private static final Logger log = LoggerFactory.getLogger(ThanksService.class);
    public static final int MAX_TEXT = 1000;
    public static final int MAX_GUESTS = 500;
    /** 문자 끝에 붙는 감사 카드 링크 줄 (카드 화면에서는 이 줄부터 잘라서 보여 줘요) */
    public static final String LINK_HEAD = "\n\n▶ 감사 카드 · 결혼식 사진 보기\n";

    private final JdbcTemplate jdbc;
    private final SmsSender sms;

    public ThanksService(JdbcTemplate jdbc, SmsSender sms) {
        this.jdbc = jdbc;
        this.sms = sms;
    }

    // 앞뒤에 공백을 꼭 둬요 ("WHERE" + ELIGIBLE 로 이어 붙이기 때문)
    private static final String ELIGIBLE = " " + """
            g.event_id = ? AND g.deleted_at IS NULL
              AND g.login_provider IS NOT NULL AND g.thanks_agree = 1
              AND g.phone IS NOT NULL AND g.phone <> ''
              AND g.view_token IS NOT NULL
            """;

    /** 감사 문자 화면에 필요한 것 전부 */
    public Map<String, Object> overview(long eventId) {
        List<Map<String, Object>> guests = jdbc.queryForList("""
                SELECT g.guest_id       AS guestId,
                       g.receipt_no     AS receiptNo,
                       g.name,
                       s.label          AS side,
                       g.relation,
                       g.login_provider AS provider,
                       g.phone,
                       DATE_FORMAT(g.thanks_sent_at, '%Y-%m-%d %H:%i') AS sentAt,
                       (SELECT DATE_FORMAT(MIN(m.scheduled_at), '%Y-%m-%d %H:%i') FROM thanks_message m
                         WHERE m.guest_id = g.guest_id AND m.status = 'RESERVED') AS scheduledAt
                  FROM guest g
                  JOIN event_side s ON s.side_id = g.side_id
                 WHERE """ + ELIGIBLE + """
                 ORDER BY g.receipt_no
                """, eventId);
        for (Map<String, Object> g : guests) {
            g.put("phone", mask((String) g.get("phone")));
            g.put("status", g.get("sentAt") != null ? "SENT" : g.get("scheduledAt") != null ? "RESERVED" : "READY");
        }
        Integer all = jdbc.queryForObject("SELECT COUNT(*) FROM guest WHERE event_id = ? AND deleted_at IS NULL", Integer.class, eventId);
        Integer social = jdbc.queryForObject("SELECT COUNT(*) FROM guest WHERE event_id = ? AND deleted_at IS NULL AND login_provider IS NOT NULL", Integer.class, eventId);
        Map<String, Object> event = jdbc.queryForMap("SELECT title FROM event WHERE event_id = ?", eventId);

        Map<String, Object> out = new LinkedHashMap<>();
        out.put("mode", sms.real() ? "SMS" : "TEST");
        out.put("modeLabel", sms.modeLabel());
        out.put("eventTitle", event.get("title"));
        out.put("guests", guests);
        out.put("notEligible", (all == null ? 0 : all) - guests.size());
        out.put("socialNoAgree", (social == null ? 0 : social) - guests.size());   // 간편 로그인은 했지만 동의·연락처 없음
        Integer pub = jdbc.queryForObject("SELECT thanks_photo_public FROM event WHERE event_id = ?", Integer.class, eventId);
        out.put("photoPublic", pub != null && pub == 1);
        Integer photoCount;
        try {
            photoCount = jdbc.queryForObject("SELECT COUNT(*) FROM event_photo WHERE event_id = ?", Integer.class, eventId);
        } catch (Exception e) {
            photoCount = 0;    // 09번 SQL(사진 테이블)을 안 만든 DB
        }
        out.put("photoCount", photoCount == null ? 0 : photoCount);
        return out;
    }

    /** 보내기 (scheduledAt 이 있으면 예약) */
    public Map<String, Object> send(long eventId, List<Long> guestIds, String text, LocalDateTime scheduledAt,
                                    String adminId, String cardBaseUrl) {
        if (text == null || text.isBlank()) throw bad("보낼 문구를 입력해 주세요");
        if (text.length() > MAX_TEXT) throw bad("문구는 " + MAX_TEXT + "자 이내로 써 주세요");
        if (guestIds == null || guestIds.isEmpty()) throw bad("받는 사람을 골라 주세요");
        if (guestIds.size() > MAX_GUESTS) throw bad("한 번에 " + MAX_GUESTS + "명까지 보낼 수 있어요");
        if (scheduledAt != null) {
            LocalDateTime now = LocalDateTime.now();
            if (scheduledAt.isBefore(now.plusMinutes(5))) throw bad("예약 시각은 지금부터 5분 뒤 이후로 골라 주세요");
            if (scheduledAt.isAfter(now.plusDays(30))) throw bad("예약은 30일 안쪽으로만 할 수 있어요");
        }

        // 이 행사 + 받을 수 있는 하객 + 아직 안 보냄 + 예약 없음 인 사람만 골라요 (다른 행사 하객 번호가 섞여도 무시)
        String marks = String.join(",", Collections.nCopies(guestIds.size(), "?"));
        List<Object> args = new ArrayList<>();
        args.add(eventId);
        args.addAll(guestIds);
        List<Map<String, Object>> targets = jdbc.queryForList("""
                SELECT g.guest_id AS guestId, g.name, g.phone, g.view_token AS token, s.label AS side
                  FROM guest g
                  JOIN event_side s ON s.side_id = g.side_id
                 WHERE """ + ELIGIBLE + """
                   AND g.thanks_sent_at IS NULL
                   AND NOT EXISTS (SELECT 1 FROM thanks_message m WHERE m.guest_id = g.guest_id AND m.status = 'RESERVED')
                   AND g.guest_id IN (""" + marks + ")", args.toArray());
        if (targets.isEmpty()) throw bad("보낼 수 있는 하객이 없어요 (이미 보냈거나 예약된 하객이에요)");

        String title = jdbc.queryForObject("SELECT title FROM event WHERE event_id = ?", String.class, eventId);
        int ok = 0, fail = 0, reserved = 0;
        for (Map<String, Object> t : targets) {
            long guestId = ((Number) t.get("guestId")).longValue();
            String body = "[" + title + "] 감사 인사\n" + fill(text, (String) t.get("name"), (String) t.get("side"))
                    + LINK_HEAD + cardBaseUrl + "/thanks/index.html?t=" + t.get("token");
            String phone = (String) t.get("phone");
            if (scheduledAt != null) {
                jdbc.update("""
                        INSERT INTO thanks_message (event_id, guest_id, phone, text, status, scheduled_at, created_by)
                        VALUES (?, ?, ?, ?, 'RESERVED', ?, ?)
                        """, eventId, guestId, phone, body, scheduledAt, adminId);
                reserved++;
            } else {
                // 먼저 "보내는 중"으로 기록해 두고 보내요 (서버가 중간에 꺼져도 기록이 남게)
                GeneratedKeyHolder key = new GeneratedKeyHolder();
                jdbc.update(con -> {
                    PreparedStatement ps = con.prepareStatement("""
                            INSERT INTO thanks_message (event_id, guest_id, phone, text, status, created_by)
                            VALUES (?, ?, ?, ?, 'RESERVED', ?)
                            """, Statement.RETURN_GENERATED_KEYS);
                    ps.setLong(1, eventId);
                    ps.setLong(2, guestId);
                    ps.setString(3, phone);
                    ps.setString(4, body);
                    ps.setString(5, adminId);
                    return ps;
                }, key);
                if (deliver(key.getKey().longValue(), guestId, phone, body)) ok++; else fail++;
            }
        }
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("sent", ok);
        out.put("failed", fail);
        out.put("reserved", reserved);
        out.put("skipped", guestIds.size() - targets.size());
        out.put("test", !sms.real());
        return out;
    }

    /** 한 통 보내고 기록 (성공하면 하객에 보낸 시각 남기기) */
    private boolean deliver(long msgId, long guestId, String phone, String body) {
        SmsSender.Result r = sms.send(phone, "감사 인사", body);
        if (r.ok()) {
            jdbc.update("UPDATE thanks_message SET status = ?, sent_at = NOW(), error = NULL WHERE msg_id = ?", r.test() ? "TEST" : "SENT", msgId);
            jdbc.update("UPDATE guest SET thanks_sent_at = NOW() WHERE guest_id = ?", guestId);
            return true;
        }
        jdbc.update("UPDATE thanks_message SET status = 'FAILED', sent_at = NOW(), error = ? WHERE msg_id = ?", r.error(), msgId);
        return false;
    }

    /** 예약 발송: 1분마다 시간이 된 예약을 보내요 */
    @Scheduled(fixedDelay = 60_000, initialDelay = 30_000)
    public synchronized void sendDueReservations() {
        List<Map<String, Object>> due;
        try {
            due = jdbc.queryForList("""
                    SELECT msg_id AS msgId, guest_id AS guestId, phone, text
                      FROM thanks_message
                     WHERE status = 'RESERVED' AND scheduled_at IS NOT NULL AND scheduled_at <= NOW()
                     ORDER BY scheduled_at LIMIT 200
                    """);
        } catch (Exception e) {
            return;    // 10번 SQL 을 아직 실행하지 않은 DB 등: 조용히 넘어감
        }
        for (Map<String, Object> m : due) {
            long msgId = ((Number) m.get("msgId")).longValue();
            // 그 사이 취소됐으면 건너뛰기 (상태를 먼저 바꿔서 두 번 보내지 않게)
            if (jdbc.update("UPDATE thanks_message SET scheduled_at = NULL WHERE msg_id = ? AND status = 'RESERVED'", msgId) == 0) continue;
            deliver(msgId, ((Number) m.get("guestId")).longValue(), (String) m.get("phone"), (String) m.get("text"));
        }
        if (!due.isEmpty()) log.info("감사 문자 예약 {}건 처리", due.size());
    }

    /** 발송 기록 (최근 300건) */
    public List<Map<String, Object>> history(long eventId) {
        List<Map<String, Object>> rows = jdbc.queryForList("""
                SELECT m.msg_id AS msgId, g.name, g.receipt_no AS receiptNo, m.phone, m.status, m.error, m.text,
                       DATE_FORMAT(m.scheduled_at, '%Y-%m-%d %H:%i') AS scheduledAt,
                       DATE_FORMAT(m.sent_at, '%Y-%m-%d %H:%i')      AS sentAt,
                       DATE_FORMAT(m.created_at, '%Y-%m-%d %H:%i')   AS createdAt
                  FROM thanks_message m
                  JOIN guest g ON g.guest_id = m.guest_id
                 WHERE m.event_id = ?
                 ORDER BY m.msg_id DESC LIMIT 300
                """, eventId);
        rows.forEach(r -> r.put("phone", mask((String) r.get("phone"))));
        return rows;
    }

    /** 예약 취소 (아직 안 보낸 것만) */
    public int cancel(long eventId, List<Long> msgIds) {
        if (msgIds == null || msgIds.isEmpty()) throw bad("취소할 예약을 골라 주세요");
        String marks = String.join(",", Collections.nCopies(msgIds.size(), "?"));
        List<Object> args = new ArrayList<>();
        args.add(eventId);
        args.addAll(msgIds);
        return jdbc.update("UPDATE thanks_message SET status = 'CANCELED' WHERE event_id = ? AND status = 'RESERVED' AND msg_id IN (" + marks + ")", args.toArray());
    }

    /** 감사 카드에서 사진 공개 켜기/끄기 */
    public void setPhotoPublic(long eventId, boolean on) {
        jdbc.update("UPDATE event SET thanks_photo_public = ? WHERE event_id = ?", on ? 1 : 0, eventId);
    }

    /** 문자 본문 → 감사 카드에 보여 줄 글 (맨 위 "[행사] 감사 인사" 줄과 맨 아래 링크 줄을 뗌) */
    public static String stripLink(String body) {
        int i = body.indexOf(LINK_HEAD);
        String t = i < 0 ? body : body.substring(0, i);
        if (t.startsWith("[")) {
            int nl = t.indexOf('\n');
            if (nl > 0 && t.substring(0, nl).endsWith("] 감사 인사")) t = t.substring(nl + 1);
        }
        return t.strip();
    }

    static String fill(String text, String name, String side) {
        return text.replace("{이름}", name == null ? "" : name).replace("{측}", side == null ? "" : side).strip();
    }

    /** 01012345678 → 010-****-5678 */
    static String mask(String phone) {
        if (phone == null || phone.length() < 8) return phone;
        String d = phone.replaceAll("[^0-9]", "");
        return d.substring(0, 3) + "-****-" + d.substring(d.length() - 4);
    }

    private static ResponseStatusException bad(String msg) {
        return new ResponseStatusException(HttpStatus.BAD_REQUEST, msg);
    }
}
