// 관리자 로그인 api

package com.bongtoo.bongtoo.auth;

import jakarta.servlet.http.HttpSession;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.web.bind.annotation.*;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.List;
import java.util.Map;

@RestController
@RequestMapping("/api/auth")
public class AuthController {

    private final JdbcTemplate jdbcTemplate;

    public AuthController(JdbcTemplate jdbcTemplate) {
        this.jdbcTemplate = jdbcTemplate;
    }

    public record LoginRequest(String loginId, String password) {}

    @PostMapping("/login")
    public ResponseEntity<?> login(@RequestBody LoginRequest request, HttpSession session) {
        if (request == null || isBlank(request.loginId()) || isBlank(request.password())) {
            return ResponseEntity.badRequest().body(Map.of(
                    "message", "아이디와 비밀번호를 모두 입력해 주세요."
            ));
        }

        var rows = jdbcTemplate.queryForList(
                "SELECT * FROM users WHERE login_id = ?",
                request.loginId().trim()
        );

        if (rows.isEmpty()) {
            return ResponseEntity.status(HttpStatus.UNAUTHORIZED).body(Map.of(
                    "message", "아이디 또는 비밀번호가 올바르지 않습니다."
            ));
        }

        Map<String, Object> user = rows.get(0);
        String storedPassword = extractStoredPassword(user);
        if (storedPassword == null || !matchesPassword(request.password(), storedPassword)) {
            return ResponseEntity.status(HttpStatus.UNAUTHORIZED).body(Map.of(
                    "message", "아이디 또는 비밀번호가 올바르지 않습니다."
            ));
        }

        session.setAttribute("LOGIN_USER_ID", request.loginId().trim());
        session.setAttribute("LOGIN_USER_ROLE", String.valueOf(user.getOrDefault("role", "OWNER")));

        return ResponseEntity.ok(Map.of(
                "message", "로그인 성공",
                "loginId", request.loginId().trim(),
                "role", String.valueOf(user.getOrDefault("role", "OWNER"))
        ));
    }

    @GetMapping("/me")
    public ResponseEntity<?> me(HttpSession session) {
        Object loginUserId = session.getAttribute("LOGIN_USER_ID");
        if (loginUserId == null) {
            return ResponseEntity.status(HttpStatus.UNAUTHORIZED).body(Map.of(
                    "authenticated", false,
                    "message", "로그인이 필요합니다."
            ));
        }
        // 화면 오른쪽 위 "OOO 님" 에 쓸 이름 (없으면 아이디)
        String name = jdbcTemplate.queryForList("SELECT name FROM users WHERE login_id = ?",
                        String.class, loginUserId.toString())
                .stream().findFirst().orElse(loginUserId.toString());
        // 권한은 세션 값이 아니라 DB(users.role) 기준 (가입 직후·권한 변경 후에도 정확하게)
        Object role = jdbcTemplate.queryForList("SELECT role FROM users WHERE login_id = ?",
                        String.class, loginUserId.toString())
                .stream().findFirst().map(r -> (Object) r).orElse(session.getAttribute("LOGIN_USER_ROLE"));
        return ResponseEntity.ok(Map.of(
                "authenticated", true,
                "loginId", loginUserId,
                "name", name,
                "role", role == null ? "OWNER" : role
        ));
    }

    @PostMapping("/logout")
    public ResponseEntity<?> logout(HttpSession session) {
        session.invalidate();
        return ResponseEntity.ok(Map.of(
                "message", "로그아웃 완료"
        ));
    }

    private String extractStoredPassword(Map<String, Object> user) {
        for (String key : List.of("password_hash", "passwordHash", "password", "user_pw")) {
            Object value = user.get(key);
            if (value != null) {
                return value.toString();
            }
        }
        return null;
    }

    private boolean matchesPassword(String rawPassword, String storedPassword) {
        if (rawPassword.equals(storedPassword)) {
            return true;
        }
        String sha256Hex = sha256(rawPassword);
        return sha256Hex != null && sha256Hex.equalsIgnoreCase(storedPassword);
    }

    private String sha256(String input) {
        try {
            MessageDigest digest = MessageDigest.getInstance("SHA-256");
            byte[] hash = digest.digest(input.getBytes(StandardCharsets.UTF_8));
            StringBuilder sb = new StringBuilder();
            for (byte b : hash) {
                sb.append(String.format("%02x", b));
            }
            return sb.toString();
        } catch (Exception e) {
            return null;
        }
    }

    private boolean isBlank(String value) {
        return value == null || value.trim().isEmpty();
    }

    // 아이디 중복 확인 (회원가입 화면에서 사용)
    @GetMapping("/check-id")
    public ResponseEntity<?> checkId(@RequestParam String loginId) {
        if (isBlank(loginId)) {
            return ResponseEntity.badRequest().body(Map.of(
                    "available", false,
                    "message", "아이디를 입력해 주세요."
            ));
        }

        var rows = jdbcTemplate.queryForList(
                "SELECT 1 FROM users WHERE login_id = ?",
                loginId.trim()
        );

        var available = rows.isEmpty();
        return ResponseEntity.ok(Map.of(
                "available", available,
                "message", available ? "사용 가능한 아이디입니다." : "이미 사용 중인 아이디입니다."
        ));
    }
}
