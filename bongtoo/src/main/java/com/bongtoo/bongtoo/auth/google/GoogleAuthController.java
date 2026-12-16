package com.bongtoo.bongtoo.auth.google;

import java.io.IOException;
import java.net.URI;
import java.util.Map;
import java.util.UUID;

import jakarta.servlet.http.HttpServletResponse;
import jakarta.servlet.http.HttpSession;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.core.ParameterizedTypeReference;
import org.springframework.http.HttpEntity;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpMethod;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.util.LinkedMultiValueMap;
import org.springframework.util.MultiValueMap;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.client.RestTemplate;
import org.springframework.web.util.UriComponentsBuilder;

/**
 * 구글 간편 로그인 (하객 QR 화면용) · 카카오 로그인과 같은 구조
 *
 *  GET  /api/auth/google/login?returnTo=<돌아갈 화면 주소>  구글 계정 선택 화면으로 이동
 *  GET  /api/auth/google/callback                           구글이 돌려보내는 곳 → returnTo 로 다시 이동 (?google=ok | fail)
 *  GET  /api/auth/google/me                                 로그인한 하객의 구글 계정 이름 (이름 칸 자동 입력용)
 *  POST /api/auth/google/logout                             세션의 구글 정보 지우기 (접수 끝나면 호출)
 *
 *  GET  /api/auth/google/status                             구글 로그인이 켜져 있는지 (QR 화면이 버튼 동작을 정할 때)
 *
 * 설정 (내 PC 의 application-local.properties 에만! GitHub · EC2 에는 넣지 않기)
 *   google.auth.enabled=true                ← 이 줄이 있어야 켜져요 (EC2 에는 없으니 자동으로 꺼짐)
 *   google.auth.client-id=....apps.googleusercontent.com
 *   google.auth.client-secret=GOCSPX-....
 *   google.auth.redirect-uri=http://localhost:8080/api/auth/google/callback
 *
 * ※ 구글은 Redirect URI 로 IP 주소(54.180.121.102)를 허용하지 않고, localhost 가 아니면 HTTPS 여야 해요.
 *    그래서 지금은 내 PC(localhost)에서만 켜서 쓰고, EC2 는 도메인 + HTTPS 를 붙인 뒤 사용해요.
 *    꺼져 있으면 QR 화면의 Google 버튼은 "준비 중" 안내 후 바로 입력으로 넘어가요.
 */
@RestController
@RequestMapping("/api/auth/google")
public class GoogleAuthController {

    // 로그인 후 돌아갈 수 있는 주소 (아무 사이트로나 보내지 않도록 허용 목록으로 제한)
    // application(-local).properties 의 auth.return-hosts 로 바꿀 수 있어요 (쉼표로 구분)
    @Value("${auth.return-hosts:localhost,127.0.0.1,54.180.121.102}")
    private String[] RETURN_HOSTS;
    private static final ParameterizedTypeReference<Map<String, Object>> MAP_TYPE = new ParameterizedTypeReference<>() { };

    private final RestTemplate restTemplate = new RestTemplate();

    @Value("${google.auth.enabled:false}")
    private boolean enabledFlag;

    @Value("${google.auth.client-id:}")
    private String clientId;

    @Value("${google.auth.client-secret:}")
    private String clientSecret;

    @Value("${google.auth.redirect-uri:}")
    private String redirectUri;

    /** 켜짐 = google.auth.enabled=true + client-id · client-secret · redirect-uri 가 모두 있음 */
    private boolean enabled() {
        return enabledFlag && !clientId.isBlank() && !clientSecret.isBlank() && !redirectUri.isBlank();
    }

    @GetMapping("/status")
    public Map<String, Object> status() {
        return Map.of("data", Map.of("enabled", enabled()));
    }

    @GetMapping("/login")
    public void login(@RequestParam(name = "returnTo", required = false) String returnTo,
                      HttpSession session, HttpServletResponse response) throws IOException {
        if (!enabled()) {
            response.sendError(HttpStatus.SERVICE_UNAVAILABLE.value(),
                    "구글 로그인이 꺼져 있어요 (application-local.properties 의 google.auth.enabled=true, client-id, client-secret, redirect-uri)");
            return;
        }
        String state = UUID.randomUUID().toString();          // 우리가 시작한 로그인인지 확인하는 일회용 값 (CSRF 방지)
        session.setAttribute("GOOGLE_STATE", state);
        if (isAllowedReturn(returnTo)) session.setAttribute("GOOGLE_RETURN_TO", returnTo);
        else session.removeAttribute("GOOGLE_RETURN_TO");

        String url = UriComponentsBuilder.fromUriString("https://accounts.google.com/o/oauth2/v2/auth")
                .queryParam("response_type", "code")
                .queryParam("client_id", clientId)
                .queryParam("redirect_uri", redirectUri)
                .queryParam("scope", "openid profile")         // 이름만 필요 (이메일·연락처는 받지 않음)
                .queryParam("state", state)
                .queryParam("prompt", "select_account")         // 매번 계정 선택 (여러 사람이 같은 폰으로 쓸 때 대비)
                .encode()
                .build()
                .toUriString();
        response.sendRedirect(url);
    }

    @GetMapping("/callback")
    public ResponseEntity<?> callback(@RequestParam(required = false) String code,
                                      @RequestParam(required = false) String error,
                                      @RequestParam(required = false) String state,
                                      HttpSession session, HttpServletResponse servletResponse) throws IOException {
        Object returnTo = session.getAttribute("GOOGLE_RETURN_TO");
        Object savedState = session.getAttribute("GOOGLE_STATE");
        session.removeAttribute("GOOGLE_STATE");

        String result;
        String detail = null;
        if (error != null) {
            result = "fail";                                    // 하객이 취소한 경우 등
            detail = error;
        } else if (code == null || state == null || !state.equals(savedState)) {
            result = "fail";
            detail = "state 가 맞지 않거나 code 가 없어요";
        } else {
            try {
                Map<String, Object> user = requestUserInfo(requestAccessToken(code));
                session.setAttribute("GOOGLE_USER_ID", user.get("sub"));
                session.setAttribute("GOOGLE_NAME", nameOf(user));
                result = "ok";
            } catch (Exception e) {
                result = "fail";
                detail = e.getMessage();
            }
        }

        if (returnTo != null) {                                 // 화면에서 시작한 로그인 → 원래 화면으로
            session.removeAttribute("GOOGLE_RETURN_TO");
            String url = returnTo.toString();
            servletResponse.sendRedirect(url + (url.contains("?") ? "&" : "?") + "google=" + result);
            return null;
        }
        // 주소창에서 직접 테스트한 경우: JSON 으로 결과 보기
        return "ok".equals(result)
                ? ResponseEntity.ok(Map.of("message", "구글 로그인 성공", "name", session.getAttribute("GOOGLE_NAME")))
                : ResponseEntity.badRequest().body(Map.of("message", "구글 로그인 실패", "detail", detail == null ? "" : detail));
    }

    /** 로그인한 하객의 구글 계정 이름 (QR 화면이 이름 칸을 채울 때 사용) */
    @GetMapping("/me")
    public ResponseEntity<?> me(HttpSession session) {
        Object id = session.getAttribute("GOOGLE_USER_ID");
        if (id == null) {
            return ResponseEntity.status(HttpStatus.UNAUTHORIZED).body(Map.of("message", "구글 로그인이 필요해요"));
        }
        Object name = session.getAttribute("GOOGLE_NAME");
        return ResponseEntity.ok(Map.of("data", Map.of("name", name == null ? "" : name)));
    }

    @PostMapping("/logout")
    public ResponseEntity<?> logout(HttpSession session) {
        session.removeAttribute("GOOGLE_USER_ID");
        session.removeAttribute("GOOGLE_NAME");
        return ResponseEntity.ok(Map.of("data", Map.of("loggedOut", true)));
    }

    /** 구글 이름: name → (성 + 이름) 순서로 찾기. 한국 이름은 "홍길동"처럼 붙여 씀 */
    static String nameOf(Map<String, Object> user) {
        Object family = user.get("family_name"), given = user.get("given_name");
        if (family != null && given != null) {
            String f = family.toString().trim(), g = given.toString().trim();
            boolean korean = (f + g).matches("[가-힣]+");
            return korean ? f + g : g + " " + f;               // 한글이면 "홍길동", 영어면 "Gildong Hong"
        }
        return user.get("name") == null ? "" : user.get("name").toString().trim();
    }

    private boolean isAllowedReturn(String returnTo) {
        if (returnTo == null || returnTo.isBlank()) return false;
        try {
            URI uri = URI.create(returnTo);
            return ("http".equals(uri.getScheme()) || "https".equals(uri.getScheme())) && java.util.Arrays.stream(RETURN_HOSTS).map(String::trim).anyMatch(h -> h.equalsIgnoreCase(uri.getHost()));
        } catch (IllegalArgumentException e) {
            return false;
        }
    }

    private String requestAccessToken(String code) {
        HttpHeaders headers = new HttpHeaders();
        headers.setContentType(MediaType.APPLICATION_FORM_URLENCODED);
        MultiValueMap<String, String> params = new LinkedMultiValueMap<>();
        params.add("grant_type", "authorization_code");
        params.add("client_id", clientId);
        params.add("client_secret", clientSecret);
        params.add("redirect_uri", redirectUri);
        params.add("code", code);
        ResponseEntity<Map<String, Object>> res = restTemplate.exchange("https://oauth2.googleapis.com/token",
                HttpMethod.POST, new HttpEntity<>(params, headers), MAP_TYPE);
        Map<String, Object> body = res.getBody();
        if (body == null || body.get("access_token") == null) throw new IllegalStateException("액세스 토큰을 받지 못했어요");
        return body.get("access_token").toString();
    }

    private Map<String, Object> requestUserInfo(String accessToken) {
        HttpHeaders headers = new HttpHeaders();
        headers.setBearerAuth(accessToken);
        ResponseEntity<Map<String, Object>> res = restTemplate.exchange("https://openidconnect.googleapis.com/v1/userinfo",
                HttpMethod.GET, new HttpEntity<Void>(headers), MAP_TYPE);
        Map<String, Object> body = res.getBody();
        if (body == null || body.get("sub") == null) throw new IllegalStateException("사용자 정보를 받지 못했어요");
        return body;
    }
}
