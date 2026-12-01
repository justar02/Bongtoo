package com.bongtoo.bongtoo.config;

import java.util.Map;

import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.http.converter.HttpMessageNotReadableException;
import org.springframework.web.bind.MethodArgumentNotValidException;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.RestControllerAdvice;

// 모든 Controller에서 나는 에러를 여기서 한 번에 잡아서 친절한 메시지로 바꿈
@RestControllerAdvice
public class GlobalExceptionHandler {

    // @NotBlank, @Positive 같은 입력값 검사에 걸렸을 때 → 첫 번째 메시지 보여주기
    @ExceptionHandler(MethodArgumentNotValidException.class)
    public ResponseEntity<Map<String, Object>> handleValidation(MethodArgumentNotValidException e) {
        String message = e.getBindingResult().getFieldErrors().stream()
                .findFirst()
                .map(err -> err.getDefaultMessage())
                .orElse("입력값이 올바르지 않습니다");
        return error(HttpStatus.BAD_REQUEST, message);
    }

    // DB 규칙에 걸렸을 때 (없는 측 번호, CHECK 제약 등)
    // @Transactional 안이면 번호 카운터도 자동으로 되돌아가서 번호가 건너뛰지 않음
    @ExceptionHandler(DataIntegrityViolationException.class)
    public ResponseEntity<Map<String, Object>> handleDb(DataIntegrityViolationException e) {
        return error(HttpStatus.BAD_REQUEST, "입력값이 올바르지 않습니다 (측 번호·금액 등을 확인해 주세요)");
    }

    // JSON 모양이 깨졌을 때 (따옴표 빠짐, 숫자 자리에 글자 등)
    @ExceptionHandler(HttpMessageNotReadableException.class)
    public ResponseEntity<Map<String, Object>> handleBadJson(HttpMessageNotReadableException e) {
        return error(HttpStatus.BAD_REQUEST, "요청 형식(JSON)이 올바르지 않습니다");
    }

    // 지금까지 쓰던 에러 모양(status, error, message)과 똑같이 맞춤
    private ResponseEntity<Map<String, Object>> error(HttpStatus status, String message) {
        return ResponseEntity.status(status).body(Map.of(
                "status", status.value(),
                "error", status.getReasonPhrase(),
                "message", message));
    }
}