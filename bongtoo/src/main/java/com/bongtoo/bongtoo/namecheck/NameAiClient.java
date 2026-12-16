package com.bongtoo.bongtoo.namecheck;

import java.util.List;
import java.util.Map;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.core.ParameterizedTypeReference;
import org.springframework.http.HttpEntity;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpMethod;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.http.client.SimpleClientHttpRequestFactory;
import org.springframework.stereotype.Component;
import org.springframework.web.client.RestTemplate;

/**
 * 2단계: 경량 LLM 에게 이름이 실명인지 묻기
 *   namecheck.llm.provider = gemini | openai | none
 *   namecheck.llm.api-key  = (application-local.properties 에만! GitHub 에 올리지 않기)
 *   namecheck.llm.model    = 비우면 gemini-flash-lite-latest / gpt-5.4-mini
 *
 * 답은 "판정|추천이름|이유" 한 줄로만 받게 해서, JSON 라이브러리 버전과 상관없이 안정적으로 읽어요.
 */
@Component
public class NameAiClient {

    public enum AiVerdict { REAL, GROUP, NICKNAME, UNSURE }

    public record AiResult(AiVerdict verdict, String suggestion, String reason) { }

    private static final ParameterizedTypeReference<Map<String, Object>> MAP_TYPE = new ParameterizedTypeReference<>() { };

    private final String provider;
    private final String apiKey;
    private final String model;
    private final RestTemplate http;

    public NameAiClient(@Value("${namecheck.llm.provider:none}") String provider,
                        @Value("${namecheck.llm.api-key:}") String apiKey,
                        @Value("${namecheck.llm.model:}") String model) {
        this.provider = provider.trim().toLowerCase();
        this.apiKey = apiKey.trim();
        this.model = model.isBlank()
                ? ("openai".equals(this.provider) ? "gpt-5.4-mini" : "gemini-flash-lite-latest")
                : model.trim();
        SimpleClientHttpRequestFactory f = new SimpleClientHttpRequestFactory();
        f.setConnectTimeout(3000);
        f.setReadTimeout(8000);     // 하객이 오래 기다리지 않게
        this.http = new RestTemplate(f);
    }

    /** API 키가 설정돼 있는지 */
    public boolean enabled() {
        return !apiKey.isEmpty() && ("gemini".equals(provider) || "openai".equals(provider));
    }

    public String modelName() {
        return enabled() ? provider + ":" + model : "사용 안 함";
    }

    static String prompt(String name) {
        return """
                너는 한국 결혼식 방명록의 이름 검사기야. 하객이 입력한 '이름' 칸 값이 무엇인지 판정해.
                - 실명: 사람의 실제 이름 (한국 이름, 복성(독고·남궁·제갈 등), 외국인 이름(제임스, John Smith) 포함)
                - 단체명: 여러 사람이 함께 내는 이름 (예: 영업팀 일동, OO회사, 대학 동기 모임, 김민수 외 2명)
                - 별명: 카카오·네이버 닉네임처럼 실명이 아닌 것 (예: 망고엄마, 강남불주먹, 행복한곰, 민수짱)
                - 모름: 정말 판단할 수 없음
                실명에 소속·직함·괄호·이모지가 붙어 있으면 실명만 추천이름으로 적어 (예: 김민수(영업팀) → 김민수).
                반드시 아래 형식 한 줄로만 답해. 다른 말은 쓰지 마.
                판정|추천이름|이유(20자 이내)
                예) 실명|김민수|소속이 괄호로 붙음
                예) 별명|-|닉네임으로 보임
                이름: """ + "\"" + name.replace("\"", "'") + "\"";
    }

    public AiResult judge(String name) {
        if (!enabled()) return new AiResult(AiVerdict.UNSURE, null, "AI 판별이 설정되지 않았어요");
        try {
            String text = "openai".equals(provider) ? callOpenAi(prompt(name)) : callGemini(prompt(name));
            return parse(text);
        } catch (Exception e) {
            return new AiResult(AiVerdict.UNSURE, null, "AI 판별에 실패했어요");
        }
    }

    /** 아무 질문이나 한 번 묻고 답 글자만 받기 (감사 문자 다듬기에서 씀). 실패하면 null */
    public String complete(String prompt) {
        if (!enabled()) return null;
        try {
            return "openai".equals(provider) ? callOpenAi(prompt) : callGemini(prompt);
        } catch (Exception e) {
            return null;
        }
    }

    private String callGemini(String prompt) {
        String url = "https://generativelanguage.googleapis.com/v1beta/models/" + model + ":generateContent";
        HttpHeaders h = new HttpHeaders();
        h.setContentType(MediaType.APPLICATION_JSON);
        h.set("x-goog-api-key", apiKey);
        Map<String, Object> body = Map.of(
                "contents", List.of(Map.of("role", "user", "parts", List.of(Map.of("text", prompt)))),
                "generationConfig", Map.of("temperature", 0, "maxOutputTokens", 1024));
        ResponseEntity<Map<String, Object>> res = http.exchange(url, HttpMethod.POST, new HttpEntity<>(body, h), MAP_TYPE);
        StringBuilder sb = new StringBuilder();
        Object cands = res.getBody() == null ? null : res.getBody().get("candidates");
        if (cands instanceof List<?> cl && !cl.isEmpty() && cl.get(0) instanceof Map<?, ?> c0
                && c0.get("content") instanceof Map<?, ?> content && content.get("parts") instanceof List<?> parts) {
            for (Object p : parts) {
                if (p instanceof Map<?, ?> pm && pm.get("text") != null && !Boolean.TRUE.equals(pm.get("thought"))) {
                    sb.append(pm.get("text"));
                }
            }
        }
        return sb.toString();
    }

    private String callOpenAi(String prompt) {
        HttpHeaders h = new HttpHeaders();
        h.setContentType(MediaType.APPLICATION_JSON);
        h.setBearerAuth(apiKey);
        Map<String, Object> body = Map.of(
                "model", model,
                "messages", List.of(Map.of("role", "user", "content", prompt)),
                "max_completion_tokens", 1000);
        ResponseEntity<Map<String, Object>> res = http.exchange("https://api.openai.com/v1/chat/completions",
                HttpMethod.POST, new HttpEntity<>(body, h), MAP_TYPE);
        Object choices = res.getBody() == null ? null : res.getBody().get("choices");
        if (choices instanceof List<?> cl && !cl.isEmpty() && cl.get(0) instanceof Map<?, ?> c0
                && c0.get("message") instanceof Map<?, ?> msg && msg.get("content") != null) {
            return msg.get("content").toString();
        }
        return "";
    }

    /** "실명|김민수|소속이 괄호로 붙음" → AiResult */
    static AiResult parse(String text) {
        if (text == null) return new AiResult(AiVerdict.UNSURE, null, "AI 답을 읽지 못했어요");
        for (String line : text.strip().split("\\R")) {
            String[] p = line.replace("`", "").strip().split("\\|", -1);
            if (p.length < 2) continue;
            AiVerdict v = switch (p[0].strip()) {
                case "실명" -> AiVerdict.REAL;
                case "단체명" -> AiVerdict.GROUP;
                case "별명" -> AiVerdict.NICKNAME;
                case "모름" -> AiVerdict.UNSURE;
                default -> null;
            };
            if (v == null) continue;
            String sug = p[1].strip();
            if (sug.isEmpty() || "-".equals(sug) || sug.length() > 50) sug = null;
            String reason = p.length > 2 ? p[2].strip() : "";
            return new AiResult(v, sug, reason.length() > 40 ? reason.substring(0, 40) : reason);
        }
        return new AiResult(AiVerdict.UNSURE, null, "AI 답을 읽지 못했어요");
    }
}
