package com.bongtoo.bongtoo.event;

import java.net.URI;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpEntity;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpMethod;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.http.client.SimpleClientHttpRequestFactory;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.client.RestClientResponseException;
import org.springframework.web.client.RestTemplate;
import org.springframework.web.util.UriComponentsBuilder;

import jakarta.servlet.http.HttpSession;

/**
 * 행사 장소 검색 (예식장·장례식장 이름 → 장소명 + 도로명 주소)
 *  - 카카오 로컬 "키워드로 장소 검색" API 를 서버가 대신 불러요 (키를 화면에 노출하지 않으려고)
 *  - 키: kakao.local.rest-key (없으면 카카오 로그인에 쓰는 kakao.auth.client-id = REST API 키)
 *  - 카카오 개발자 콘솔 → 내 애플리케이션 → 카카오맵 "사용 설정 ON" 이 필요해요
 *  - 키가 없거나 막혀 있으면 ready=false → 화면은 "도로명 주소 검색"(우편번호 서비스, 키 불필요)만 보여 줘요
 */
@RestController
public class PlaceSearchController {

    private static final Logger log = LoggerFactory.getLogger(PlaceSearchController.class);
    private static final String URL = "https://dapi.kakao.com/v2/local/search/keyword.json";

    private final String restKey;
    private final RestTemplate http;

    public PlaceSearchController(@Value("${kakao.local.rest-key:${kakao.auth.client-id:}}") String restKey) {
        this.restKey = restKey == null ? "" : restKey.trim();
        SimpleClientHttpRequestFactory f = new SimpleClientHttpRequestFactory();
        f.setConnectTimeout(3000);
        f.setReadTimeout(4000);
        this.http = new RestTemplate(f);
    }

    @GetMapping("/api/admin/places")
    public ResponseEntity<?> search(@RequestParam(defaultValue = "") String q, HttpSession session) {
        if (session.getAttribute("LOGIN_USER_ID") == null) {
            return ResponseEntity.status(HttpStatus.UNAUTHORIZED).body(Map.of("message", "로그인이 필요합니다."));
        }
        String query = q.trim();
        if (query.length() < 2) {
            return ResponseEntity.badRequest().body(Map.of("message", "두 글자 이상 입력해 주세요"));
        }
        if (restKey.isEmpty()) {
            return ResponseEntity.ok(Map.of("ready", false, "data", List.of(),
                    "message", "장소 이름 검색 설정이 없어요. 도로명 주소 검색을 이용해 주세요."));
        }
        try {
            URI uri = UriComponentsBuilder.fromUriString(URL)
                    .queryParam("query", query.length() > 50 ? query.substring(0, 50) : query)
                    .queryParam("size", 15)
                    .encode().build().toUri();
            HttpHeaders h = new HttpHeaders();
            h.set("Authorization", "KakaoAK " + restKey);
            @SuppressWarnings("rawtypes")
            ResponseEntity<Map> res = http.exchange(uri, HttpMethod.GET, new HttpEntity<>(h), Map.class);

            List<Map<String, Object>> out = new ArrayList<>();
            Object docs = res.getBody() == null ? null : res.getBody().get("documents");
            if (docs instanceof List<?> list) {
                for (Object o : list) {
                    if (!(o instanceof Map<?, ?> d)) continue;
                    String road = str(d.get("road_address_name"));
                    String jibun = str(d.get("address_name"));
                    String cat = str(d.get("category_name"));
                    int gt = cat.lastIndexOf('>');
                    out.add(Map.of(
                            "name", str(d.get("place_name")),
                            "roadAddress", road,
                            "address", jibun,
                            "phone", str(d.get("phone")),
                            "category", gt >= 0 ? cat.substring(gt + 1).trim() : cat));
                }
            }
            return ResponseEntity.ok(Map.of("ready", true, "data", out));
        } catch (RestClientResponseException e) {
            // 401/403: 키가 틀렸거나 카카오맵 사용 설정이 꺼져 있음
            log.warn("카카오 장소 검색 실패 {}: {}", e.getStatusCode().value(), e.getResponseBodyAsString());
            return ResponseEntity.ok(Map.of("ready", false, "data", List.of(),
                    "message", "장소 이름 검색을 사용할 수 없어요 (카카오맵 사용 설정 확인). 도로명 주소 검색을 이용해 주세요."));
        } catch (Exception e) {
            log.warn("카카오 장소 검색 오류: {}", e.getMessage());
            return ResponseEntity.ok(Map.of("ready", false, "data", List.of(),
                    "message", "장소 검색 서버에 연결하지 못했어요. 도로명 주소 검색을 이용해 주세요."));
        }
    }

    private static String str(Object v) {
        return v == null ? "" : v.toString();
    }
}
