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
import org.springframework.web.server.ResponseStatusException;

/**
 * 봉봇 (신랑·신부 관리자 페이지 챗봇)
 *   POST /api/pic/events/{eventId}/chat   { "message": "결혼식에서 업로드된 사진 zip으로 줘" }
 *
 * 말 속의 핵심 단어로 하고 싶은 일을 알아듣고 바로 실행해요 (외부 AI API 비용 없음).
 *   사진 + (zip·압축·다운·받·저장·모아) → 전체 사진 ZIP 다운로드
 *   영상·동영상·비디오                   → AI 웨딩 영상 만들기 / 진행 상황 / 다운로드
 *   몇 장·개수·얼마나 + 사진             → 사진 수
 *   하객·몇 명·축의금·총액               → 접수 현황
 * 응답의 actions 를 화면이 버튼으로 보여 주고, auto=true 면 바로 실행해요.
 */
@RestController
public class ChatbotController {

    public record ChatRequest(String message) { }

    private final PhotoService photos;
    private final PhotoVideoService video;
    private final JdbcTemplate jdbc;

    public ChatbotController(PhotoService photos, PhotoVideoService video, JdbcTemplate jdbc) {
        this.photos = photos;
        this.video = video;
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

        boolean aboutVideo = has(m, "영상", "동영상", "비디오", "video", "무비", "하이라이트");
        boolean aboutZip = has(m, "zip", "집파일", "압축", "다운", "내려받", "받을", "받고", "줘", "주세요", "저장", "모아", "전부", "전체", "한번에");
        boolean aboutPhoto = has(m, "사진", "포토", "photo", "pic", "이미지");
        boolean aboutCount = has(m, "몇장", "몇개", "개수", "얼마나", "몇", "수는");
        boolean aboutGuests = has(m, "하객", "몇명", "축의금", "총액", "합계", "접수현황", "얼마");

        if (aboutVideo) {
            Map<String, Object> st = video.status(eventId);
            String state = st.get("state").toString();
            boolean wantNew = has(m, "만들", "생성", "다시", "새로", "제작");
            if ("RUNNING".equals(state)) {
                reply = "지금 AI 웨딩 영상을 만들고 있어요 (" + st.get("progress") + "%). " + st.get("message");
                actions.add(action("video-status", "진행 상황 보기", null, false));
            } else if ("DONE".equals(state) && !wantNew) {
                reply = "AI 웨딩 영상이 준비돼 있어요! 바로 받아 갈 수 있어요.";
                actions.add(action("download", "영상 다운로드", base + "/video/file", true));
                actions.add(action("play", "바로 보기", base + "/video/file?inline=1", false));
                actions.add(action("video-start", "새로 다시 만들기", null, false));
            } else {
                try {
                    video.start(eventId);
                    reply = "좋아요! 사진 " + count + "장을 AI가 살펴보고 흐린 사진·비슷한 사진은 빼고 골라서 "
                            + "결혼식 분위기의 영상으로 만들어 드릴게요. 몇 분 걸려요. 다 되면 여기서 알려 드릴게요.";
                    actions.add(action("video-status", "진행 상황 보기", null, true));
                } catch (ResponseStatusException e) {
                    reply = e.getReason();
                }
            }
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
                actions.add(action("say", "이 사진으로 영상 만들어줘", null, false));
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
            reply = "안녕하세요, 봉투의 도우미 봉봇이에요! 결혼식 사진을 모아 드리거나 AI 웨딩 영상을 만들어 드릴 수 있어요.";
        } else {
            reply = "아직 그 말은 잘 모르겠어요. 이렇게 말해 보세요: \"결혼식에서 업로드된 사진 zip으로 줘\", "
                    + "\"사진으로 영상 만들어줘\", \"사진 몇 장이야?\"";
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
