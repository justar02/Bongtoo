package com.bongtoo.bongtoo.thanks;

import java.nio.charset.StandardCharsets;
import java.security.SecureRandom;
import java.time.OffsetDateTime;
import java.time.format.DateTimeFormatter;
import java.util.HexFormat;
import java.util.Map;

import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpEntity;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.http.client.SimpleClientHttpRequestFactory;
import org.springframework.stereotype.Component;
import org.springframework.web.client.HttpStatusCodeException;
import org.springframework.web.client.RestTemplate;

/**
 * 감사 문자 보내기
 *   thanks.sms.provider   = none   → 테스트 모드: 실제로 보내지 않고 "테스트 발송"으로 기록만 (기본값)
 *                         = solapi → SOLAPI(쿨에스엠에스) 로 실제 문자 발송 (건당 요금)
 *   thanks.sms.api-key    = SOLAPI API Key      ┐ application-local.properties 에만!
 *   thanks.sms.api-secret = SOLAPI API Secret   ┘ GitHub 에 올리지 않기
 *   thanks.sms.from       = 보내는 번호 (SOLAPI 에 등록·인증한 번호, 숫자만)
 * 90바이트가 넘으면 SOLAPI 가 알아서 장문(LMS)으로 보내요.
 */
@Component
public class SmsSender {

    public record Result(boolean ok, boolean test, String error) { }

    private static final SecureRandom RANDOM = new SecureRandom();

    private final String provider;
    private final String apiKey;
    private final String apiSecret;
    private final String from;
    private final RestTemplate http;

    public SmsSender(@Value("${thanks.sms.provider:none}") String provider,
                     @Value("${thanks.sms.api-key:}") String apiKey,
                     @Value("${thanks.sms.api-secret:}") String apiSecret,
                     @Value("${thanks.sms.from:}") String from) {
        this.provider = provider.trim().toLowerCase();
        this.apiKey = apiKey.trim();
        this.apiSecret = apiSecret.trim();
        this.from = from.replaceAll("[^0-9]", "");
        SimpleClientHttpRequestFactory f = new SimpleClientHttpRequestFactory();
        f.setConnectTimeout(3000);
        f.setReadTimeout(10000);
        this.http = new RestTemplate(f);
    }

    /** 실제로 보내는지 (false 면 테스트 모드) */
    public boolean real() {
        return "solapi".equals(provider) && !apiKey.isEmpty() && !apiSecret.isEmpty() && !from.isEmpty();
    }

    public String modeLabel() {
        return real() ? "문자 발송 (SOLAPI)" : "테스트 모드 · 실제로 보내지 않아요";
    }

    public Result send(String to, String subject, String text) {
        if (!real()) return new Result(true, true, null);
        try {
            String date = OffsetDateTime.now().format(DateTimeFormatter.ISO_OFFSET_DATE_TIME);
            byte[] saltBytes = new byte[16];
            RANDOM.nextBytes(saltBytes);
            String salt = HexFormat.of().formatHex(saltBytes);
            Mac mac = Mac.getInstance("HmacSHA256");
            mac.init(new SecretKeySpec(apiSecret.getBytes(StandardCharsets.UTF_8), "HmacSHA256"));
            String signature = HexFormat.of().formatHex(mac.doFinal((date + salt).getBytes(StandardCharsets.UTF_8)));

            HttpHeaders h = new HttpHeaders();
            h.setContentType(MediaType.APPLICATION_JSON);
            h.set("Authorization", "HMAC-SHA256 apiKey=" + apiKey + ", date=" + date + ", salt=" + salt + ", signature=" + signature);
            Map<String, Object> message = text.getBytes(java.nio.charset.Charset.forName("EUC-KR")).length > 90
                    ? Map.of("to", to, "from", from, "text", text, "subject", subject)
                    : Map.of("to", to, "from", from, "text", text);
            http.postForEntity("https://api.solapi.com/messages/v4/send", new HttpEntity<>(Map.of("message", message), h), String.class);
            return new Result(true, false, null);
        } catch (HttpStatusCodeException e) {
            return new Result(false, false, cut("발송 실패 " + e.getStatusCode().value() + " " + e.getResponseBodyAsString()));
        } catch (Exception e) {
            return new Result(false, false, cut("발송 실패: " + e.getMessage()));
        }
    }

    private static String cut(String s) {
        return s == null ? null : s.length() > 250 ? s.substring(0, 250) : s;
    }
}
