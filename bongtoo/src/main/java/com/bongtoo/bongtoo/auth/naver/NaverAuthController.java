package com.bongtoo.bongtoo.auth.naver;

import java.io.IOException;
import java.net.URI;
import java.util.Map;
import java.util.Set;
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
 * 네이버 간편 로그인 (하객 QR 화면용) · 카카오·구글 로그인과 같은 구조
 *
 *  GET  /api/auth/naver/login?returnTo=<돌아갈 화면 주소>  네이버 로그인 화면으로 이동
 *  GET  /api/auth/naver/callback                           네이버가 돌려보내는 곳 → returnTo 로 다시 이동 (?naver=ok | fail)
 *  GET  /api/auth/naver/me                                 로그인한 하객의 이름 (이름 칸 자동 입력용)
 *  POST /api/auth/naver/logout                             세션의 네이버 정보 지우기 (접수 끝나면 호출)
 *
 * 설정 (application-local.properties 에만! GitHub 에 올리지 않기)
 *   naver.auth.client-id=...
 *   naver.auth.client-secret=...
 *   naver.auth.redirect-uri=http://localhost:8080/api/auth/naver/callback
 *
 * 네이버 개발자센터 "제공 정보"에서 회원이름을 고르면 실명(name)을, 아니면 별명(nickname)을 이름 칸에 넣어요.
 */
@RestController
@RequestMapping("/api/auth/naver")
public class NaverAuthController {

    // 로그인 후 돌아갈 수 있는 주소 (아무 사이트로나 보내지 않도록 허용 목록으로 제한)
    // application(-local).properties 의 auth.return-hosts 로 바꿀 수 있어요 (쉼표로 구분)
    @Value("${auth.return-hosts:localhost,127.0.0.1,54.180.121.102}")
    private String[] RETURN_HOSTS;
    private static final ParameterizedTypeReference<Map<String, Object>> MAP_TYPE = new ParameterizedTypeReference<>() { };

    private final RestTemplate restTemplate = new RestTemplate();

    @Value("${naver.auth.client-id:}")
    private String clientId;

    @Value("${naver.auth.client-secret:}")
    private String clientSecret;

    @Value("${naver.auth.redirect-uri:}")
    private String redirectUri;

    @GetMapping("/login")
    public void login(@RequestParam(name = "returnTo", required = false) String returnTo,
                      HttpSession session, HttpServletResponse response) throws IOException {
        if (clientId.isBlank() || clientSecret.isBlank() || redirectUri.isBlank()) {
            response.sendError(HttpStatus.SERVICE_UNAVAILABLE.value(),
                    "네이버 로그인 설정이 없어요 (application-local.properties 의 naver.auth.client-id, client-secret, redirect-uri)");
            return;
        }
        String state = UUID.randomUUID().toString();          // 우리가 시작한 로그인인지 확인하는 일회용 값 (CSRF 방지)
        session.setAttribute("NAVER_STATE", state);
        if (isAllowedReturn(returnTo)) session.setAttribute("NAVER_RETURN_TO", returnTo);
        else session.removeAttribute("NAVER_RETURN_TO");

        String url = UriComponentsBuilder.fromUriString("https://nid.naver.com/oauth2.0/authorize")
                .queryParam("response_type", "code")
                .queryParam("client_id", clientId)
                .queryParam("redirect_uri", redirectUri)
                .queryParam("state", state)
                .encode()
                .build()
                .toUriString();
        response.sendRedirect(url);
    }

    @GetMapping("/callback")
    public ResponseEntity<?> callback(@RequestParam(required = false) String code,
                                      @RequestParam(required = false) String error,
                                      @RequestParam(name = "error_description", required = false) String errorDescription,
                                      @RequestParam(required = false) String state,
                                      HttpSession session, HttpServletResponse servletResponse) throws IOException {
        Object returnTo = session.getAttribute("NAVER_RETURN_TO");
        Object savedState = session.getAttribute("NAVER_STATE");
        session.removeAttribute("NAVER_STATE");

        String result;
        String detail = null;
        if (error != null) {
            result = "fail";                                    // 하객이 동의 화면에서 취소한 경우 등
            detail = error + (errorDescription == null ? "" : " " + errorDescription);
        } else if (code == null || state == null || !state.equals(savedState)) {
            result = "fail";
            detail = "state 가 맞지 않거나 code 가 없어요";
        } else {
            try {
                Map<String, Object> user = requestUserInfo(requestAccessToken(code, state));
                session.setAttribute("NAVER_USER_ID", user.get("id"));
                session.setAttribute("NAVER_NAME", nameOf(user));
                result = "ok";
            } catch (Exception e) {
                result = "fail";
                detail = e.getMessage();
            }
        }

        if (returnTo != null) {                                 // 화면에서 시작한 로그인 → 원래 화면으로
            session.removeAttribute("NAVER_RETURN_TO");
            String url = returnTo.toString();
            servletResponse.sendRedirect(url + (url.contains("?") ? "&" : "?") + "naver=" + result);
            return null;
        }
        // 주소창에서 직접 테스트한 경우: JSON 으로 결과 보기
        return "ok".equals(result)
                ? ResponseEntity.ok(Map.of("message", "네이버 로그인 성공", "name", session.getAttribute("NAVER_NAME")))
                : ResponseEntity.badRequest().body(Map.of("message", "네이버 로그인 실패", "detail", detail == null ? "" : detail));
    }

    /** 로그인한 하객의 이름 (QR 화면이 이름 칸을 채울 때 사용) */
    @GetMapping("/me")
    public ResponseEntity<?> me(HttpSession session) {
        Object id = session.getAttribute("NAVER_USER_ID");
        if (id == null) {
            return ResponseEntity.status(HttpStatus.UNAUTHORIZED).body(Map.of("message", "네이버 로그인이 필요해요"));
        }
        Object name = session.getAttribute("NAVER_NAME");
        return ResponseEntity.ok(Map.of("data", Map.of("name", name == null ? "" : name)));
    }

    @PostMapping("/logout")
    public ResponseEntity<?> logout(HttpSession session) {
        session.removeAttribute("NAVER_USER_ID");
        session.removeAttribute("NAVER_NAME");
        return ResponseEntity.ok(Map.of("data", Map.of("loggedOut", true)));
    }

    /** 네이버 이름: 회원이름(name) → 없으면 별명(nickname) */
    static String nameOf(Map<String, Object> user) {
        Object name = user.get("name");
        if (name != null && !name.toString().isBlank()) return name.toString().trim();
        Object nick = user.get("nickname");
        return nick == null ? "" : nick.toString().trim();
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

    private String requestAccessToken(String code, String state) {
        HttpHeaders headers = new HttpHeaders();
        headers.setContentType(MediaType.APPLICATION_FORM_URLENCODED);
        MultiValueMap<String, String> params = new LinkedMultiValueMap<>();
        params.add("grant_type", "authorization_code");
        params.add("client_id", clientId);
        params.add("client_secret", clientSecret);
        params.add("code", code);
        params.add("state", state);
        ResponseEntity<Map<String, Object>> res = restTemplate.exchange("https://nid.naver.com/oauth2.0/token",
                HttpMethod.POST, new HttpEntity<>(params, headers), MAP_TYPE);
        Map<String, Object> body = res.getBody();
        if (body == null || body.get("access_token") == null) {
            Object err = body == null ? null : body.get("error_description");
            throw new IllegalStateException("액세스 토큰을 받지 못했어요" + (err == null ? "" : ": " + err));
        }
        return body.get("access_token").toString();
    }

    /** 네이버 응답 { resultcode: "00", message: "success", response: { id, name, nickname, ... } } */
    private Map<String, Object> requestUserInfo(String accessToken) {
        HttpHeaders headers = new HttpHeaders();
        headers.setBearerAuth(accessToken);
        ResponseEntity<Map<String, Object>> res = restTemplate.exchange("https://openapi.naver.com/v1/nid/me",
                HttpMethod.GET, new HttpEntity<Void>(headers), MAP_TYPE);
        Map<String, Object> body = res.getBody();
        if (body == null || !"00".equals(String.valueOf(body.get("resultcode")))
                || !(body.get("response") instanceof Map<?, ?> r) || r.get("id") == null) {
            throw new IllegalStateException("사용자 정보를 받지 못했어요");
        }
        @SuppressWarnings("unchecked")
        Map<String, Object> user = (Map<String, Object>) body.get("response");
        return user;
    }
}
