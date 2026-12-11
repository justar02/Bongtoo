package com.bongtoo.bongtoo.config;

import org.springframework.context.annotation.Configuration;
import org.springframework.web.servlet.config.annotation.CorsRegistry;
import org.springframework.web.servlet.config.annotation.InterceptorRegistry;
import org.springframework.web.servlet.config.annotation.WebMvcConfigurer;

@Configuration
public class WebConfig implements WebMvcConfigurer {

    private final AdminEventInterceptor adminEventInterceptor;

    public WebConfig(AdminEventInterceptor adminEventInterceptor) {
        this.adminEventInterceptor = adminEventInterceptor;
    }

    // 관리자 행사 API: 로그인 + 권한(ADMIN 전체 / 신랑·신부 본인 행사) 검사
    @Override
    public void addInterceptors(InterceptorRegistry registry) {
        registry.addInterceptor(adminEventInterceptor)
                .addPathPatterns("/api/admin/events/*", "/api/admin/events/*/**",
                        "/api/pic/events/*/**");          // 사진·영상·챗봇 (신랑·신부는 내 결혼식만)
    }

    // 프론트 화면(다른 포트)에서 우리 API를 부를 수 있게 허락
    @Override
    public void addCorsMappings(CorsRegistry registry) {
        registry.addMapping("/api/**")                       // 우리 API 주소 전부
                .allowedOriginPatterns(
                        "http://localhost:*",                // 개발 중: 내 PC의 아무 포트
                        "http://127.0.0.1:*",                // (Live Server 5500 등)
                        "http://192.168.*.*:*")              // 같은 와이파이의 실제 태블릿에서 열 때
                .allowedMethods("GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS")
                .allowedHeaders("*")
                .allowCredentials(true);                     // 로그인(세션) 붙일 때 필요
        // TODO: AWS에 배포하면 실제 도메인(예: https://bongtoo.xxx.com)도 추가
    }
}