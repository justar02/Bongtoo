package com.bongtoo.bongtoo.thanks;

import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.TimeUnit;

import org.springframework.core.io.InputStreamResource;
import org.springframework.http.CacheControl;
import org.springframework.http.ContentDisposition;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;
import org.springframework.web.servlet.mvc.method.annotation.StreamingResponseBody;

import com.bongtoo.bongtoo.photo.PhotoService;

/**
 * 하객이 받는 감사 카드 (로그인 없음 · 하객마다 다른 링크)
 *   문자 속 링크: /thanks/index.html?t={view_token}
 *   GET /api/public/thanks/{token}                  카드 내용 (행사 · 이름 · 감사 문구 · 사진 공개 여부)
 *   GET /api/public/thanks/{token}/photos           사진 목록        ┐ 신랑·신부가
 *   GET /api/public/thanks/{token}/photos/{id}      사진 (?thumb=1)  │ "사진 공개"를
 *   GET /api/public/thanks/{token}/zip              사진 전체 ZIP    ┘ 켰을 때만 (?ids=1,2 → 고른 사진만)
 * 감사 문자를 받은 하객의 링크만 열려요. (아무 접수 번호나 넣어서 보는 것 방지)
 */
@RestController
public class ThanksCardController {

    private final JdbcTemplate jdbc;
    private final PhotoService photos;

    public ThanksCardController(JdbcTemplate jdbc, PhotoService photos) {
        this.jdbc = jdbc;
        this.photos = photos;
    }

    /** 토큰 → 카드 정보 (감사 문자를 받은 하객만) */
    private Map<String, Object> card(String token) {
        if (token == null || !token.matches("[A-Za-z0-9]{16,40}")) throw notFound();
        List<Map<String, Object>> rows = jdbc.queryForList("""
                SELECT g.event_id AS eventId, g.name, s.label AS side,
                       e.title AS eventTitle, e.event_type AS eventType,
                       DATE_FORMAT(e.event_at, '%Y-%m-%d %H:%i') AS eventAt, e.venue_name AS venueName,
                       e.thanks_photo_public = 1 AS photoPublic,
                       (SELECT m.text FROM thanks_message m
                         WHERE m.guest_id = g.guest_id AND m.status IN ('SENT','TEST')
                         ORDER BY m.msg_id DESC LIMIT 1) AS message
                  FROM guest g
                  JOIN event e      ON e.event_id = g.event_id
                  JOIN event_side s ON s.side_id = g.side_id
                 WHERE g.view_token = ? AND g.deleted_at IS NULL
                """, token);
        if (rows.isEmpty() || rows.get(0).get("message") == null) throw notFound();
        Map<String, Object> c = new LinkedHashMap<>(rows.get(0));
        Object pub = c.get("photoPublic");
        c.put("photoPublic", pub instanceof Number n ? n.intValue() == 1 : Boolean.TRUE.equals(pub));
        // 문자에 붙은 링크 줄은 카드에서는 빼고 보여 줘요
        c.put("message", ThanksService.stripLink(c.get("message").toString()));
        return c;
    }

    private long photoEvent(String token) {
        Map<String, Object> c = card(token);
        if (!Boolean.TRUE.equals(c.get("photoPublic"))) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "신랑·신부가 아직 사진을 공개하지 않았어요");
        }
        return ((Number) c.get("eventId")).longValue();
    }

    @GetMapping("/api/public/thanks/{token}")
    public Map<String, Object> view(@PathVariable String token) {
        Map<String, Object> c = card(token);
        long eventId = ((Number) c.remove("eventId")).longValue();
        c.put("photoCount", Boolean.TRUE.equals(c.get("photoPublic")) ? photos.stats(eventId).get("count") : 0);
        return Map.of("data", c);
    }

    @GetMapping("/api/public/thanks/{token}/photos")
    public Map<String, Object> list(@PathVariable String token) {
        long eventId = photoEvent(token);
        // 하객 화면에는 사진 번호·올린 사람·시각만 (저장소 위치는 안 보냄)
        List<Map<String, Object>> out = photos.list(eventId).stream().map(p -> {
            Map<String, Object> m = new LinkedHashMap<>();
            m.put("photoId", p.get("photoId"));
            m.put("uploaderName", p.get("uploaderName"));
            m.put("createdAt", p.get("createdAt"));
            return m;
        }).toList();
        return Map.of("data", out);
    }

    @GetMapping("/api/public/thanks/{token}/photos/{photoId}")
    public ResponseEntity<InputStreamResource> image(@PathVariable String token, @PathVariable long photoId,
                                                     @RequestParam(value = "thumb", required = false) String thumb) throws IOException {
        long eventId = photoEvent(token);
        InputStream in = photos.storage().get(photos.keyOf(eventId, photoId, thumb != null));
        return ResponseEntity.ok()
                .contentType(MediaType.IMAGE_JPEG)
                .cacheControl(CacheControl.maxAge(1, TimeUnit.HOURS).cachePrivate())
                .body(new InputStreamResource(in));
    }

    /** 전체 ZIP, 또는 ?ids=3,5,8 로 고른 사진만 ZIP */
    @GetMapping("/api/public/thanks/{token}/zip")
    public ResponseEntity<StreamingResponseBody> zip(@PathVariable String token,
                                                     @RequestParam(value = "ids", required = false) String ids) {
        long eventId = photoEvent(token);
        Set<Long> chosen = PhotoService.parseIds(ids);
        String name = "결혼식사진_" + photos.eventTitle(eventId).replaceAll("[\\\\/:*?\"<>|\\s]+", "_")
                + (chosen == null ? "" : "_" + chosen.size() + "장") + ".zip";
        StreamingResponseBody body = out -> photos.writeZip(eventId, chosen, out);
        return ResponseEntity.ok()
                .header(HttpHeaders.CONTENT_DISPOSITION, ContentDisposition.attachment().filename(name, StandardCharsets.UTF_8).build().toString())
                .contentType(MediaType.parseMediaType("application/zip"))
                .body(body);
    }

    private static ResponseStatusException notFound() {
        return new ResponseStatusException(HttpStatus.NOT_FOUND, "감사 카드를 찾을 수 없어요. 받은 문자의 링크를 다시 눌러 주세요");
    }
}
