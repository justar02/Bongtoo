package com.bongtoo.bongtoo.config;

import java.util.Map;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.http.converter.HttpMessageNotReadableException;
import org.springframework.web.bind.MethodArgumentNotValidException;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.RestControllerAdvice;
import org.springframework.web.servlet.resource.NoResourceFoundException;
import org.springframework.web.server.ResponseStatusException;

// 모든 Controller에서 나는 에러를 여기서 한 번에 잡아서 친절한 메시지로 바꿈
@RestControllerAdvice
public class GlobalExceptionHandler {

    private static final Logger log = LoggerFactory.getLogger(GlobalExceptionHandler.class);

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

    // 코드에서 일부러 던진 에러 (401 로그인 필요, 409 접수 중 아님 등) → 그 상태 코드 그대로
    @ExceptionHandler(ResponseStatusException.class)
    public ResponseEntity<Map<String, Object>> handleStatus(ResponseStatusException e) {
        HttpStatus status = HttpStatus.valueOf(e.getStatusCode().value());
        return error(status, e.getReason() != null ? e.getReason() : status.getReasonPhrase());
    }

    // 없는 주소로 요청했을 때 → 404 (서버에 그 API 가 없다는 뜻)
    @ExceptionHandler(NoResourceFoundException.class)
    public ResponseEntity<Map<String, Object>> handleNotFound(NoResourceFoundException e) {
        return error(HttpStatus.NOT_FOUND, "없는 API 주소예요: " + e.getResourcePath());
    }

    // 그 밖의 예상 못 한 에러 → 500 + 원인 메시지
    // (이게 없으면 브라우저에는 "서버에 연결할 수 없어요"로만 보여서 원인을 알 수 없음)
    @ExceptionHandler(Exception.class)
    public ResponseEntity<Map<String, Object>> handleOthers(Exception e) {
        log.error("처리하지 못한 에러", e);   // VS Code 터미널에 빨간 글씨로 자세한 내용이 찍힘
        String detail = e.getMessage() == null ? e.getClass().getSimpleName() : e.getMessage();
        return error(HttpStatus.INTERNAL_SERVER_ERROR, "서버 오류: " + detail);
    }

    // 지금까지 쓰던 에러 모양(status, error, message)과 똑같이 맞춤
    private ResponseEntity<Map<String, Object>> error(HttpStatus status, String message) {
        return ResponseEntity.status(status).body(Map.of(
                "status", status.value(),
                "error", status.getReasonPhrase(),
                "message", message));
    }
}