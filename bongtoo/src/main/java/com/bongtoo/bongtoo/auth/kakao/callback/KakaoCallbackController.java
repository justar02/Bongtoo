package com.bongtoo.bongtoo.auth.kakao.callback;

import jakarta.servlet.http.HttpServletResponse;
import jakarta.servlet.http.HttpSession;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.core.ParameterizedTypeReference;
import org.springframework.http.*;
import org.springframework.util.LinkedMultiValueMap;
import org.springframework.util.MultiValueMap;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.client.RestTemplate;
import org.springframework.web.util.UriComponentsBuilder;

import java.io.IOException;
import java.util.Map;

@RestController
@RequestMapping("/api/auth/kakao")
public class KakaoCallbackController {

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
    public void login(HttpServletResponse response) throws IOException {
        if (clientId == null || clientId.isBlank() || redirectUri == null || redirectUri.isBlank()) {
            response.sendError(HttpStatus.SERVICE_UNAVAILABLE.value(),
                    "카카오 로그인 설정이 없어요 (application-local.properties 의 kakao.auth.client-id, kakao.auth.redirect-uri)");
            return;
        }
        String kakaoAuthorizeUrl = UriComponentsBuilder
                .fromUriString("https://kauth.kakao.com/oauth/authorize")
                .queryParam("response_type", "code")
                .queryParam("client_id", clientId)
                .queryParam("redirect_uri", redirectUri)
                .build()
                .toUriString();

        response.sendRedirect(kakaoAuthorizeUrl);
    }

    @GetMapping("/callback")
    public ResponseEntity<?> callback(
            @RequestParam(required = false) String code,
            @RequestParam(required = false) String error,
            @RequestParam(name = "error_description", required = false) String errorDescription,
            HttpSession session
    ) {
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
            String accessToken = requestAccessToken(code);
            Map<String, Object> userInfo = requestUserInfo(accessToken);

            Object kakaoId = userInfo.get("id");
            session.setAttribute("KAKAO_USER_ID", kakaoId);
            session.setAttribute("KAKAO_ACCESS_TOKEN", accessToken);

            return ResponseEntity.ok(Map.of(
                    "message", "카카오 로그인 성공",
                    "kakaoId", kakaoId,
                    "userInfo", userInfo
            ));
        } catch (Exception e) {
            return ResponseEntity.status(HttpStatus.INTERNAL_SERVER_ERROR).body(Map.of(
                    "message", "카카오 토큰 또는 사용자 정보 조회 중 오류가 발생했습니다.",
                    "detail", e.getMessage()
            ));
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