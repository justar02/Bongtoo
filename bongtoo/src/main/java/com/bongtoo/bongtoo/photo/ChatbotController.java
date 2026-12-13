package com.bongtoo.bongtoo.photo;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RestController;

/**
 * 봉봇 (신랑·신부 관리자 페이지 챗봇)
 *   POST /api/pic/events/{eventId}/chat   { "message": "결혼식에서 업로드된 사진 zip으로 줘" }
 *
 * 말 속의 핵심 단어로 하고 싶은 일을 알아듣고 바로 실행해요 (외부 AI API 비용 없음).
 *   사진 + (zip·압축·다운·받·저장·모아) → 전체 사진 ZIP 다운로드
 *   몇 장·개수·얼마나 + 사진             → 사진 수
 *   하객·몇 명·축의금·총액               → 접수 현황
 * 응답의 actions 를 화면이 버튼으로 보여 주고, auto=true 면 바로 실행해요.
 */
@RestController
public class ChatbotController {

    public record ChatRequest(String message) { }

    private final PhotoService photos;
    private final JdbcTemplate jdbc;

    public ChatbotController(PhotoService photos, JdbcTemplate jdbc) {
        this.photos = photos;
        this.jdbc = jdbc;
    }

    @PostMapping("/api/pic/events/{eventId}/chat")
    public Map<String, Object> chat(@PathVariable long eventId, @RequestBody ChatRequest req) {
        String raw = req == null || req.message() == null ? "" : req.message().trim();
        String m = raw.toLowerCase().replaceAll("\\s+", "");
        String base = "/api/pic/events/" + eventId;
        long count = ((Number) photos.stats(eventId).get("count")).longValue();

        List<Map<String, Object>> actions = new ArrayList<>();
        String reply;

        boolean aboutZip = has(m, "zip", "집파일", "압축", "다운", "내려받", "받을", "받고", "줘", "주세요", "저장", "모아", "전부", "전체", "한번에");
        boolean aboutPhoto = has(m, "사진", "포토", "photo", "pic", "이미지");
        boolean aboutCount = has(m, "몇장", "몇개", "개수", "얼마나", "몇", "수는");
        boolean aboutGuests = has(m, "하객", "몇명", "축의금", "총액", "합계", "접수현황", "얼마");

        if (has(m, "영상", "동영상", "비디오", "video")) {
            reply = "영상 만들기 기능은 없어요. 하객이 올린 사진 " + count + "장은 ZIP으로 한 번에 받을 수 있어요.";
            if (count > 0) actions.add(action("download", "전체 사진 ZIP 받기", base + "/zip", false));
        } else if (aboutPhoto && aboutCount && !aboutZip) {
            reply = count == 0 ? "아직 올라온 사진이 없어요. 하객 QR 화면에서 '결혼식 사진 올리기'로 받을 수 있어요."
                    : "지금까지 하객분들이 올린 사진은 " + count + "장이에요.";
            if (count > 0) actions.add(action("download", "전체 사진 ZIP 받기", base + "/zip", false));
        } else if (aboutPhoto && (aboutZip || m.contains("사진"))) {
            if (count == 0) {
                reply = "아직 올라온 사진이 없어요. 하객 QR 화면에서 '결혼식 사진 올리기'로 사진을 받을 수 있어요.";
            } else {
                reply = "결혼식에서 업로드된 사진 " + count + "장을 ZIP 파일로 묶었어요. 다운로드를 시작할게요!";
                actions.add(action("download", "ZIP 다시 받기", base + "/zip", true));
            }
        } else if (aboutGuests) {
            Map<String, Object> g = jdbc.queryForMap("""
                    SELECT COUNT(*) AS guests, COALESCE(SUM(amount), 0) AS total
                      FROM guest WHERE event_id = ? AND deleted_at IS NULL
                    """, eventId);
            reply = String.format("지금까지 하객 %,d명이 접수했고, 금액 합계는 %,d원이에요.",
                    ((Number) g.get("guests")).longValue(), ((Number) g.get("total")).longValue());
            actions.add(action("view", "하객 목록 보기", "guests", false));
        } else if (has(m, "안녕", "hi", "hello", "봉봇", "누구")) {
            reply = "안녕하세요, 봉투의 도우미 봉봇이에요! 하객이 올린 결혼식 사진을 ZIP으로 모아 드리고, 사진 수·접수 현황을 알려 드려요.";
        } else {
            reply = "아직 그 말은 잘 모르겠어요. 이렇게 말해 보세요: \"결혼식에서 업로드된 사진 zip으로 줘\", "
                    + "\"사진 몇 장이야?\", \"하객 몇 명 왔어?\"";
        }

        Map<String, Object> data = new LinkedHashMap<>();
        data.put("reply", reply);
        data.put("actions", actions);
        data.put("photoCount", count);
        return Map.of("data", data);
    }

    private static boolean has(String m, String... words) {
        for (String w : words) if (m.contains(w)) return true;
        return false;
    }

    private static Map<String, Object> action(String type, String label, String url, boolean auto) {
        Map<String, Object> a = new LinkedHashMap<>();
        a.put("type", type);
        a.put("label", label);
        a.put("url", url);
        a.put("auto", auto);
        return a;
    }
}
