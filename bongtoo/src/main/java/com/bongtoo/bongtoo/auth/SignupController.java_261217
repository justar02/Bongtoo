package com.bongtoo.bongtoo.auth;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.Map;

import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;

import jakarta.servlet.http.HttpSession;

// 관리자 회원가입 · 아이디 중복 확인
// 비밀번호는 AuthController.login과 맞추기 위해 SHA-256(hex)으로 저장
// TODO: 김은실 님과 협의해서 BCrypt로 바꾸면 login 쪽도 함께 바꾸기
@RestController
public class SignupController {

    private final JdbcTemplate jdbc;

    public SignupController(JdbcTemplate jdbc) {
        this.jdbc = jdbc;
    }

    public record SignupRequest(String name, String loginId, String password) {}

    // 아이디 중복 확인(/api/auth/check-id)은 AuthController 에 있어요.

    // 회원가입 → 가입과 동시에 로그인 상태로 만들어 줌
    @PostMapping("/api/auth/signup")
    public Map<String, Object> signup(@RequestBody SignupRequest req, HttpSession session) {
        if (req.name() == null || req.name().isBlank()) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "이름을 입력해 주세요");
        }
        validateLoginId(req.loginId());
        String pw = req.password() == null ? "" : req.password();
        if (pw.length() < 8 || !pw.matches(".*[A-Za-z].*") || !pw.matches(".*\\d.*")) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "비밀번호는 영문·숫자를 포함해 8자 이상이어야 합니다");
        }

        String loginId = req.loginId().trim();
        Integer count = jdbc.queryForObject(
                "SELECT COUNT(*) FROM users WHERE login_id = ?", Integer.class, loginId);
        if (count != null && count > 0) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "이미 사용 중인 아이디예요");
        }

        jdbc.update("INSERT INTO users (login_id, password_hash, name) VALUES (?, ?, ?)",
                loginId, sha256(pw), req.name().trim());

        session.setAttribute("LOGIN_USER_ID", loginId);
        session.setAttribute("LOGIN_USER_ROLE", "OWNER");   // 회원가입한 계정은 신랑·신부(OWNER). 운영자(ADMIN)는 DB에서만 지정
        return Map.of("data", Map.of("loginId", loginId, "name", req.name().trim()));
    }

    private void validateLoginId(String loginId) {
        if (loginId == null || !loginId.trim().matches("^[a-z0-9]{4,20}$")) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "아이디는 영문 소문자·숫자 4~20자예요");
        }
    }

    private String sha256(String input) {
        try {
            byte[] hash = MessageDigest.getInstance("SHA-256").digest(input.getBytes(StandardCharsets.UTF_8));
            StringBuilder sb = new StringBuilder();
            for (byte b : hash) {
                sb.append(String.format("%02x", b));
            }
            return sb.toString();
        } catch (Exception e) {
            throw new IllegalStateException(e);
        }
    }
}
