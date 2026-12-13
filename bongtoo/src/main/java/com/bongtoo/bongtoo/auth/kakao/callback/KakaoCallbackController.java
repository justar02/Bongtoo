package com.bongtoo.bongtoo.auth.kakao.callback;

import jakarta.servlet.http.HttpServletResponse;
import jakarta.servlet.http.HttpSession;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.core.ParameterizedTypeReference;
import org.springframework.http.*;
import org.springframework.util.LinkedMultiValueMap;
import org.springframework.util.MultiValueMap;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.client.RestTemplate;
import org.springframework.web.util.UriComponentsBuilder;

import java.io.IOException;
import java.net.URI;
import java.util.Map;
import java.util.Set;
import java.util.UUID;

/**
 * 카카오 간편 로그인 (하객 QR 화면용)
 *
 *  GET  /api/auth/kakao/login?returnTo=<돌아갈 화면 주소>  카카오 로그인 화면으로 이동
 *  GET  /api/auth/kakao/callback                           카카오가 돌려보내는 곳 → returnTo 로 다시 이동 (?kakao=ok | fail)
 *  GET  /api/auth/kakao/me                                 로그인한 하객의 카카오 닉네임 (이름 칸 자동 입력용)
 *  POST /api/auth/kakao/logout                             세션의 카카오 정보 지우기 (접수 끝나면 호출)
 */
@RestController
@RequestMapping("/api/auth/kakao")
public class KakaoCallbackController {

    // 로그인 후 돌아갈 수 있는 주소 (아무 사이트로나 보내지 않도록 허용 목록으로 제한)
    // application(-local).properties 의 auth.return-hosts 로 바꿀 수 있어요 (쉼표로 구분)
    @Value("${auth.return-hosts:localhost,127.0.0.1,54.180.121.102}")
    private String[] RETURN_HOSTS;

    private final RestTemplate restTemplate = new RestTemplate();

    // 응답(JSON)을 Map<String, Object> 로 받기 위한 타입 정보
    // (ResponseEntity 를 <> 없이 쓰면 getBody() 가 Object 가 돼서 컴파일 에러)
    private static final ParameterizedTypeReference<Map<String, Object>> MAP_TYPE = new ParameterizedTypeReference<>() {};

    @Value("${kakao.auth.client-id:}")      // 없으면 빈칸 → 서버는 켜지고 /login 에서 안내
    private String clientId;

    @Value("${kakao.auth.client-secret:}")
    private String clientSecret;

    @Value("${kakao.auth.redirect-uri:}")
    private String redirectUri;

    @GetMapping("/login")
    public void login(@RequestParam(name = "returnTo", required = false) String returnTo,
                      HttpSession session,
                      HttpServletResponse response) throws IOException {
        if (clientId == null || clientId.isBlank() || redirectUri == null || redirectUri.isBlank()) {
            response.sendError(HttpStatus.SERVICE_UNAVAILABLE.value(),
                    "카카오 로그인 설정이 없어요 (application-local.properties 의 kakao.auth.client-id, kakao.auth.redirect-uri)");
            return;
        }
        // state: 우리가 시작한 로그인인지 콜백에서 확인하는 일회용 값 (CSRF 방지)
        String state = UUID.randomUUID().toString();
        session.setAttribute("KAKAO_STATE", state);
        if (isAllowedReturn(returnTo)) {
            session.setAttribute("KAKAO_RETURN_TO", returnTo);
        } else {
            session.removeAttribute("KAKAO_RETURN_TO");
        }

        String kakaoAuthorizeUrl = UriComponentsBuilder
                .fromUriString("https://kauth.kakao.com/oauth/authorize")
                .queryParam("response_type", "code")
                .queryParam("client_id", clientId)
                .queryParam("redirect_uri", redirectUri)
                .queryParam("state", state)
                .build()
                .toUriString();

        response.sendRedirect(kakaoAuthorizeUrl);
    }

    @GetMapping("/callback")
    public ResponseEntity<?> callback(
            @RequestParam(required = false) String code,
            @RequestParam(required = false) String error,
            @RequestParam(name = "error_description", required = false) String errorDescription,
            @RequestParam(required = false) String state,
            HttpSession session,
            HttpServletResponse servletResponse
    ) throws IOException {
        Object returnTo = session.getAttribute("KAKAO_RETURN_TO");
        Object savedState = session.getAttribute("KAKAO_STATE");
        session.removeAttribute("KAKAO_STATE");

        // 화면에서 시작한 로그인이면: 결과를 들고 원래 화면으로 돌아감
        if (returnTo != null) {
            String result;
            if (error != null) {
                result = "fail";                                   // 하객이 동의 화면에서 취소한 경우 등
            } else if (code == null || state == null || !state.equals(savedState)) {
                result = "fail";
            } else {
                try {
                    saveKakaoUser(session, requestUserInfo(requestAccessToken(code)));
                    result = "ok";
                } catch (Exception e) {
                    result = "fail";
                }
            }
            session.removeAttribute("KAKAO_RETURN_TO");
            String url = returnTo.toString();
            servletResponse.sendRedirect(url + (url.contains("?") ? "&" : "?") + "kakao=" + result);
            return null;
        }

        // 주소창에서 직접 테스트한 경우: 예전처럼 JSON 으로 결과 보기
        if (error != null) {
            return ResponseEntity.status(HttpStatus.BAD_REQUEST).body(Map.of(
                    "message", "카카오 로그인 실패",
                    "error", error,
                    "errorDescription", errorDescription != null ? errorDescription : ""
            ));
        }

        if (code == null || code.isBlank()) {
            return ResponseEntity.badRequest().body(Map.of(
                    "message", "인가 코드(code)가 없습니다."
            ));
        }

        try {
            Map<String, Object> userInfo = requestUserInfo(requestAccessToken(code));
            saveKakaoUser(session, userInfo);

            return ResponseEntity.ok(Map.of(
                    "message", "카카오 로그인 성공",
                    "kakaoId", userInfo.get("id"),
                    "nickname", nicknameOf(userInfo)
            ));
        } catch (Exception e) {
            return ResponseEntity.status(HttpStatus.INTERNAL_SERVER_ERROR).body(Map.of(
                    "message", "카카오 토큰 또는 사용자 정보 조회 중 오류가 발생했습니다.",
                    "detail", e.getMessage()
            ));
        }
    }

    /** 로그인한 하객의 카카오 정보 (QR 화면이 이름 칸을 채울 때 사용) */
    @GetMapping("/me")
    public ResponseEntity<?> me(HttpSession session) {
        Object kakaoId = session.getAttribute("KAKAO_USER_ID");
        if (kakaoId == null) {
            return ResponseEntity.status(HttpStatus.UNAUTHORIZED).body(Map.of("message", "카카오 로그인이 필요해요"));
        }
        Object nickname = session.getAttribute("KAKAO_NICKNAME");
        return ResponseEntity.ok(Map.of("data", Map.of(
                "kakaoId", kakaoId,
                "nickname", nickname == null ? "" : nickname)));
    }

    /** 세션의 카카오 정보 지우기 (접수가 끝나면 화면에서 호출) */
    @PostMapping("/logout")
    public ResponseEntity<?> logout(HttpSession session) {
        session.removeAttribute("KAKAO_USER_ID");
        session.removeAttribute("KAKAO_NICKNAME");
        return ResponseEntity.ok(Map.of("data", Map.of("loggedOut", true)));
    }

    /** 세션에는 카카오 번호와 닉네임만 저장 (액세스 토큰은 저장하지 않음) */
    private void saveKakaoUser(HttpSession session, Map<String, Object> userInfo) {
        session.setAttribute("KAKAO_USER_ID", userInfo.get("id"));
        session.setAttribute("KAKAO_NICKNAME", nicknameOf(userInfo));
    }

    /** 카카오 응답에서 닉네임 꺼내기: kakao_account.profile.nickname → properties.nickname */
    private String nicknameOf(Map<String, Object> userInfo) {
        Object account = userInfo.get("kakao_account");
        if (account instanceof Map<?, ?> acc && acc.get("profile") instanceof Map<?, ?> profile
                && profile.get("nickname") != null) {
            return profile.get("nickname").toString();
        }
        if (userInfo.get("properties") instanceof Map<?, ?> props && props.get("nickname") != null) {
            return props.get("nickname").toString();
        }
        return "";
    }

    /** returnTo 가 우리 화면 주소인지 (http(s) + 허용된 호스트) */
    private boolean isAllowedReturn(String returnTo) {
        if (returnTo == null || returnTo.isBlank()) return false;
        try {
            URI uri = URI.create(returnTo);
            return ("http".equals(uri.getScheme()) || "https".equals(uri.getScheme()))
                    && java.util.Arrays.stream(RETURN_HOSTS).map(String::trim).anyMatch(h -> h.equalsIgnoreCase(uri.getHost()));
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
        params.add("redirect_uri", redirectUri);
        params.add("code", code);
        if (clientSecret != null && !clientSecret.isBlank()) {
            params.add("client_secret", clientSecret);
        }

        HttpEntity<MultiValueMap<String, String>> request = new HttpEntity<>(params, headers);
        ResponseEntity<Map<String, Object>> response = restTemplate.exchange(
                "https://kauth.kakao.com/oauth/token",
                HttpMethod.POST,
                request,
                MAP_TYPE
        );

        Map<String, Object> body = response.getBody();
        if (body == null || body.get("access_token") == null) {
            throw new IllegalStateException("액세스 토큰을 받지 못했습니다.");
        }
        return body.get("access_token").toString();
    }

    private Map<String, Object> requestUserInfo(String accessToken) {
        HttpHeaders headers = new HttpHeaders();
        headers.setBearerAuth(accessToken);

        HttpEntity<Void> request = new HttpEntity<>(headers);
        ResponseEntity<Map<String, Object>> response = restTemplate.exchange(
                "https://kapi.kakao.com/v2/user/me",
                HttpMethod.GET,
                request,
                MAP_TYPE
        );

        Map<String, Object> body = response.getBody();
        if (body == null) {
            throw new IllegalStateException("사용자 정보를 받지 못했습니다.");
        }
        return body;
    }
}