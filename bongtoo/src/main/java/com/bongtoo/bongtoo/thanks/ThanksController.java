package com.bongtoo.bongtoo.thanks;

import java.time.LocalDateTime;
import java.time.format.DateTimeParseException;
import java.util.List;
import java.util.Map;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;
import org.springframework.web.servlet.support.ServletUriComponentsBuilder;

import com.bongtoo.bongtoo.namecheck.NameAiClient;

import jakarta.servlet.http.HttpSession;

/**
 * 관리자 웹 · 감사 문자
 *   GET  /api/admin/events/{eventId}/thanks          받을 수 있는 하객 + 발송 모드
 *   POST /api/admin/events/{eventId}/thanks/send     { guestIds, text, scheduledAt("2026-12-13T10:00" 또는 null) }
 *   GET  /api/admin/events/{eventId}/thanks/history  발송 기록
 *   POST /api/admin/events/{eventId}/thanks/cancel   { msgIds } 예약 취소
 *   POST /api/admin/events/{eventId}/thanks/polish   { text, tone } 봉봇(AI)이 문구 다듬기
 *   POST /api/admin/events/{eventId}/thanks/photo-public { enabled } 감사 카드에서 사진 공개
 * 문자 끝에는 하객마다 다른 감사 카드 링크가 자동으로 붙어요. (/thanks/index.html?t=...)
 * 로그인·내 행사 검사는 AdminEventInterceptor 가 먼저 해요. (/api/admin/events/*\/**)
 */
@RestController
@RequestMapping("/api/admin/events/{eventId}/thanks")
public class ThanksController {

    public record SendRequest(List<Long> guestIds, String text, String scheduledAt) { }
    public record CancelRequest(List<Long> msgIds) { }
    public record PolishRequest(String text, String tone) { }
    public record PhotoPublicRequest(boolean enabled) { }

    private final ThanksService service;
    private final NameAiClient ai;
    private final String cardBaseUrl;

    /** thanks.card.base-url 을 비워 두면, 관리자가 쓰는 서버 주소(예: http://54.180.121.102:8080)로 링크를 만들어요 */
    public ThanksController(ThanksService service, NameAiClient ai,
                            @Value("${thanks.card.base-url:}") String cardBaseUrl) {
        this.service = service;
        this.ai = ai;
        this.cardBaseUrl = cardBaseUrl.trim().replaceAll("/+$", "");
    }

    private String cardBase() {
        return cardBaseUrl.isEmpty() ? ServletUriComponentsBuilder.fromCurrentContextPath().build().toUriString() : cardBaseUrl;
    }

    @GetMapping
    public Map<String, Object> overview(@PathVariable long eventId) {
        Map<String, Object> data = service.overview(eventId);
        data.put("aiEnabled", ai.enabled());
        data.put("cardBase", cardBase());
        return Map.of("data", data);
    }

    @PostMapping("/send")
    public Map<String, Object> send(@PathVariable long eventId, @RequestBody SendRequest req, HttpSession session) {
        LocalDateTime at = null;
        if (req.scheduledAt() != null && !req.scheduledAt().isBlank()) {
            try {
                at = LocalDateTime.parse(req.scheduledAt().trim());
            } catch (DateTimeParseException e) {
                throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "예약 시각 형식이 올바르지 않아요");
            }
        }
        Object admin = session.getAttribute("LOGIN_USER_ID");
        return Map.of("data", service.send(eventId, req.guestIds(), req.text(), at, admin == null ? null : admin.toString(), cardBase()));
    }

    /** 감사 카드에서 하객에게 결혼식 사진 공개 (켜면 카드에 사진 보기 · ZIP 받기 버튼이 나와요) */
    @PostMapping("/photo-public")
    public Map<String, Object> photoPublic(@PathVariable long eventId, @RequestBody PhotoPublicRequest req) {
        service.setPhotoPublic(eventId, req.enabled());
        return Map.of("data", Map.of("photoPublic", req.enabled()));
    }

    @GetMapping("/history")
    public Map<String, Object> history(@PathVariable long eventId) {
        return Map.of("data", service.history(eventId));
    }

    @PostMapping("/cancel")
    public Map<String, Object> cancel(@PathVariable long eventId, @RequestBody CancelRequest req) {
        return Map.of("data", Map.of("canceled", service.cancel(eventId, req.msgIds())));
    }

    @PostMapping("/polish")
    public Map<String, Object> polish(@PathVariable long eventId, @RequestBody PolishRequest req) {
        if (!ai.enabled()) {
            throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE, "봉봇 AI가 아직 설정되지 않았어요 (namecheck.llm.api-key)");
        }
        String text = req.text() == null ? "" : req.text().strip();
        if (text.isEmpty()) throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "다듬을 문구를 먼저 써 주세요");
        if (text.length() > ThanksService.MAX_TEXT) throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "문구가 너무 길어요");
        String tone = switch (req.tone() == null ? "" : req.tone()) {
            case "warm" -> "다정하고 따뜻하게";
            case "short" -> "두세 문장으로 짧게";
            default -> "정중하고 예의 바르게";
        };
        String prompt = """
                너는 한국 결혼식 감사 문자를 다듬는 도우미야. 아래 문구를 신랑·신부가 하객에게 보내는 감사 문자로 %s 다듬어 줘.
                규칙: {이름} 과 {측} 같은 중괄호 표시는 글자 그대로 남겨. 300자 이내. 이모지·해시태그·따옴표 없이.
                다듬은 문자 본문만 답해. 설명은 쓰지 마.
                문구:
                %s""".formatted(tone, text);
        String out = ai.complete(prompt);
        if (out == null || out.isBlank()) {
            throw new ResponseStatusException(HttpStatus.BAD_GATEWAY, "봉봇이 문구를 다듬지 못했어요. 잠시 뒤 다시 눌러 주세요");
        }
        out = out.strip().replaceAll("^[\"'“”]+|[\"'“”]+$", "");
        if (out.length() > ThanksService.MAX_TEXT) out = out.substring(0, ThanksService.MAX_TEXT);
        return Map.of("data", Map.of("text", out));
    }
}
