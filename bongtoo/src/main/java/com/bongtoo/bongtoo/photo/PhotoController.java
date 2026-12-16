package com.bongtoo.bongtoo.photo;

import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.time.LocalDate;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.concurrent.TimeUnit;

import org.springframework.core.io.InputStreamResource;
import org.springframework.http.CacheControl;
import org.springframework.http.ContentDisposition;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.multipart.MultipartFile;
import org.springframework.web.server.ResponseStatusException;
import org.springframework.web.servlet.mvc.method.annotation.StreamingResponseBody;

/**
 * 결혼식 사진 API (/api/pic)
 *
 *  하객 (로그인 없음, QR 코드로 행사 구분)
 *   POST /api/pic/upload/{checkinCode}            사진 한 장 올리기 (form-data: file, uploader)
 *   GET  /api/pic/public/{checkinCode}            지금까지 올라온 사진 수
 *
 *  신랑·신부 / 운영자 (로그인 + 내 행사만, AdminEventInterceptor 가 검사)
 *   GET    /api/pic/events/{eventId}/photos               사진 목록
 *   GET    /api/pic/events/{eventId}/photos/{photoId}     사진 보기 (?thumb=1 이면 작은 사진)
 *   DELETE /api/pic/events/{eventId}/photos/{photoId}     사진 지우기
 *   POST   /api/pic/events/{eventId}/photos/delete        여러 장 한 번에 지우기 { "photoIds": [1, 2, 3] }
 *   GET    /api/pic/events/{eventId}/zip                  전체 사진 ZIP 다운로드
 */
@RestController
public class PhotoController {

    public record DeleteRequest(java.util.List<Long> photoIds) { }

    private final PhotoService photos;

    public PhotoController(PhotoService photos) {
        this.photos = photos;
    }

    // ==================== 하객 ====================

    @PostMapping("/api/pic/upload/{checkinCode}")
    @ResponseStatus(HttpStatus.CREATED)
    public Map<String, Object> upload(@PathVariable String checkinCode,
                                      @RequestParam("file") MultipartFile file,
                                      @RequestParam(value = "uploader", required = false) String uploader) throws IOException {
        if (file == null || file.isEmpty()) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "사진을 골라 주세요");
        }
        long eventId = photos.eventIdByCode(checkinCode);
        return Map.of("data", photos.upload(eventId, file.getBytes(), uploader));
    }

    @GetMapping("/api/pic/public/{checkinCode}")
    public Map<String, Object> publicCount(@PathVariable String checkinCode) {
        long eventId = photos.eventIdByCode(checkinCode);
        return Map.of("data", Map.of("count", photos.stats(eventId).get("count")));
    }

    // ==================== 신랑·신부 / 운영자 ====================

    @GetMapping("/api/pic/events/{eventId}/photos")
    public Map<String, Object> list(@PathVariable long eventId) {
        Map<String, Object> data = new LinkedHashMap<>();
        data.put("photos", photos.list(eventId));
        data.put("stats", photos.stats(eventId));
        data.put("storage", photos.storage().describe());
        return Map.of("data", data);
    }

    @GetMapping("/api/pic/events/{eventId}/photos/{photoId}")
    public ResponseEntity<InputStreamResource> image(@PathVariable long eventId, @PathVariable long photoId,
                                                     @RequestParam(value = "thumb", required = false) String thumb) throws IOException {
        String key = photos.keyOf(eventId, photoId, thumb != null);
        InputStream in = photos.storage().get(key);
        return ResponseEntity.ok()
                .contentType(MediaType.IMAGE_JPEG)
                .cacheControl(CacheControl.maxAge(1, TimeUnit.DAYS).cachePrivate())
                .body(new InputStreamResource(in));
    }

    @DeleteMapping("/api/pic/events/{eventId}/photos/{photoId}")
    public Map<String, Object> delete(@PathVariable long eventId, @PathVariable long photoId) {
        photos.delete(eventId, photoId);
        return Map.of("data", Map.of("deleted", true));
    }

    @PostMapping("/api/pic/events/{eventId}/photos/delete")
    public Map<String, Object> deleteMany(@PathVariable long eventId, @RequestBody DeleteRequest req) {
        int n = photos.deleteMany(eventId, req == null ? null : req.photoIds());
        return Map.of("data", Map.of("deleted", n));
    }

    /** 전체 ZIP, 또는 ?ids=3,5,8 로 고른 사진만 ZIP (관리자 화면에서 선택 다운로드) */
    @GetMapping("/api/pic/events/{eventId}/zip")
    public ResponseEntity<StreamingResponseBody> zip(@PathVariable long eventId,
                                                     @RequestParam(value = "ids", required = false) String ids) {
        java.util.Set<Long> chosen = PhotoService.parseIds(ids);
        String name = "봉투_결혼식사진_" + PhotoService.safeName(photos.eventTitle(eventId)) + "_" + LocalDate.now()
                + (chosen == null ? "" : "_선택" + chosen.size() + "장") + ".zip";
        StreamingResponseBody body = out -> photos.writeZip(eventId, chosen, out);
        return ResponseEntity.ok()
                .header(HttpHeaders.CONTENT_DISPOSITION,
                        ContentDisposition.attachment().filename(name, StandardCharsets.UTF_8).build().toString())
                .contentType(MediaType.parseMediaType("application/zip"))
                .body(body);
    }
}
