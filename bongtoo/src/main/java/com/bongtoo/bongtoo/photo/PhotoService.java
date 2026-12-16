package com.bongtoo.bongtoo.photo;

import java.awt.image.BufferedImage;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.sql.PreparedStatement;
import java.sql.Statement;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.Semaphore;
import java.util.zip.ZipEntry;
import java.util.zip.ZipOutputStream;

import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.support.GeneratedKeyHolder;
import org.springframework.jdbc.support.KeyHolder;
import org.springframework.stereotype.Service;
import org.springframework.web.server.ResponseStatusException;

/** 사진 올리기·목록·삭제·ZIP 묶기 */
@Service
public class PhotoService {

    /** 행사 하나에 올릴 수 있는 최대 사진 수 */
    public static final int MAX_PHOTOS_PER_EVENT = 2000;

    private final JdbcTemplate jdbc;
    private final PhotoStorage storage;
    /** 사진 줄이기는 메모리를 많이 써서 동시에 2장까지만 처리 (작은 EC2 보호) */
    private final Semaphore imageSlots = new Semaphore(2);

    public PhotoService(JdbcTemplate jdbc, PhotoStorage storage) {
        this.jdbc = jdbc;
        this.storage = storage;
    }

    public PhotoStorage storage() {
        return storage;
    }

    /** 하객 QR 코드 → 행사 번호 (없으면 404) */
    public long eventIdByCode(String checkinCode) {
        List<Long> ids = jdbc.queryForList("SELECT event_id FROM event WHERE checkin_code = ?", Long.class, checkinCode);
        if (ids.isEmpty()) throw new ResponseStatusException(HttpStatus.NOT_FOUND, "행사를 찾을 수 없어요");
        return ids.get(0);
    }

    /** 사진 한 장 저장: 원본은 긴 변 2560px JPEG, 목록용 썸네일은 480px */
    public Map<String, Object> upload(long eventId, byte[] data, String uploaderName) throws IOException {
        Integer count = jdbc.queryForObject("SELECT COUNT(*) FROM event_photo WHERE event_id = ?", Integer.class, eventId);
        if (count != null && count >= MAX_PHOTOS_PER_EVENT) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "이 결혼식은 사진이 가득 찼어요 (최대 " + MAX_PHOTOS_PER_EVENT + "장)");
        }

        byte[] full, thumb;
        int width, height;
        try {
            imageSlots.acquire();
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE, "잠시 후 다시 시도해 주세요");
        }
        try {
            BufferedImage img;
            try {
                img = ImageTools.read(data);
            } catch (IllegalArgumentException e) {
                throw new ResponseStatusException(HttpStatus.BAD_REQUEST, e.getMessage());
            }
            BufferedImage big = ImageTools.fit(img, 2560);
            width = big.getWidth();
            height = big.getHeight();
            full = ImageTools.jpeg(big, 0.88f);
            thumb = ImageTools.jpeg(ImageTools.fit(big, 480), 0.8f);
        } finally {
            imageSlots.release();
        }

        String id = UUID.randomUUID().toString().replace("-", "");
        String key = "events/" + eventId + "/photos/" + id + ".jpg";
        String thumbKey = "events/" + eventId + "/thumbs/" + id + ".jpg";
        storage.put(key, full, "image/jpeg");
        storage.put(thumbKey, thumb, "image/jpeg");

        String name = uploaderName == null ? null : uploaderName.trim();
        if (name != null && name.isEmpty()) name = null;
        if (name != null && name.length() > 50) name = name.substring(0, 50);

        // 같은 연결에서 새 번호를 받으려고 KeyHolder 사용 (LAST_INSERT_ID 를 따로 부르면 다른 연결일 수 있음)
        final String uploader = name;
        final int w = width, h = height, size = full.length;
        KeyHolder kh = new GeneratedKeyHolder();
        jdbc.update(con -> {
            PreparedStatement ps = con.prepareStatement("""
                    INSERT INTO event_photo (event_id, storage_key, thumb_key, uploader_name, width, height, size_bytes)
                    VALUES (?, ?, ?, ?, ?, ?, ?)
                    """, Statement.RETURN_GENERATED_KEYS);
            ps.setLong(1, eventId);
            ps.setString(2, key);
            ps.setString(3, thumbKey);
            ps.setString(4, uploader);
            ps.setInt(5, w);
            ps.setInt(6, h);
            ps.setInt(7, size);
            return ps;
        }, kh);
        Long photoId = kh.getKey() == null ? null : kh.getKey().longValue();

        Map<String, Object> res = new HashMap<>();
        res.put("photoId", photoId);
        res.put("width", width);
        res.put("height", height);
        return res;
    }

    public List<Map<String, Object>> list(long eventId) {
        return jdbc.queryForList("""
                SELECT photo_id      AS photoId,
                       uploader_name AS uploaderName,
                       width, height,
                       size_bytes    AS sizeBytes,
                       DATE_FORMAT(created_at, '%Y-%m-%d %H:%i:%s') AS createdAt
                  FROM event_photo
                 WHERE event_id = ?
                 ORDER BY created_at, photo_id
                """, eventId);
    }

    /** ZIP 용 (저장소 key 포함) */
    public List<Map<String, Object>> listWithKeys(long eventId) {
        return jdbc.queryForList("""
                SELECT photo_id AS photoId, storage_key AS storageKey, thumb_key AS thumbKey,
                       uploader_name AS uploaderName, created_at AS createdAt
                  FROM event_photo
                 WHERE event_id = ?
                 ORDER BY created_at, photo_id
                """, eventId);
    }

    public Map<String, Object> stats(long eventId) {
        return jdbc.queryForMap("""
                SELECT COUNT(*) AS count,
                       COALESCE(SUM(size_bytes), 0) AS totalBytes,
                       COUNT(DISTINCT uploader_name) AS uploaders
                  FROM event_photo WHERE event_id = ?
                """, eventId);
    }

    /** 사진 한 장의 저장소 key (thumb=true 면 썸네일) */
    public String keyOf(long eventId, long photoId, boolean thumb) {
        List<String> keys = jdbc.queryForList(
                "SELECT " + (thumb ? "thumb_key" : "storage_key") + " FROM event_photo WHERE event_id = ? AND photo_id = ?",
                String.class, eventId, photoId);
        if (keys.isEmpty()) throw new ResponseStatusException(HttpStatus.NOT_FOUND, "사진을 찾을 수 없어요");
        return keys.get(0);
    }

    /** 사진 삭제 (신랑·신부가 원치 않는 사진 지우기) → 저장소 파일도 같이 지움 */
    public void delete(long eventId, long photoId) {
        String key = keyOf(eventId, photoId, false);
        String thumbKey = keyOf(eventId, photoId, true);
        jdbc.update("DELETE FROM event_photo WHERE event_id = ? AND photo_id = ?", eventId, photoId);
        storage.delete(key);
        storage.delete(thumbKey);
    }

    /** 여러 장 한 번에 지우기 (관리자 화면에서 선택 삭제) → 실제로 지운 장수 */
    public int deleteMany(long eventId, List<Long> photoIds) {
        if (photoIds == null || photoIds.isEmpty()) return 0;
        if (photoIds.size() > 500) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "한 번에 500장까지 지울 수 있어요");
        }
        String marks = String.join(",", java.util.Collections.nCopies(photoIds.size(), "?"));
        Object[] args = new Object[photoIds.size() + 1];
        args[0] = eventId;
        for (int i = 0; i < photoIds.size(); i++) args[i + 1] = photoIds.get(i);

        // 이 행사의 사진만 골라서 (남의 행사 사진 번호를 섞어 보내도 지워지지 않음)
        List<Map<String, Object>> rows = jdbc.queryForList(
                "SELECT photo_id, storage_key, thumb_key FROM event_photo WHERE event_id = ? AND photo_id IN (" + marks + ")", args);
        if (rows.isEmpty()) return 0;
        jdbc.update("DELETE FROM event_photo WHERE event_id = ? AND photo_id IN (" + marks + ")", args);
        for (Map<String, Object> r : rows) {
            storage.delete(r.get("storage_key").toString());
            storage.delete(r.get("thumb_key").toString());
        }
        return rows.size();
    }

    /** 사진 전체를 ZIP 으로 묶어서 바로 내려보내기 (서버에 임시 파일 안 만듦) */
    public void writeZip(long eventId, OutputStream out) throws IOException {
        writeZip(eventId, null, out);
    }

    /** 고른 사진만 ZIP 으로 (photoIds 가 null 이면 전체) · 이 행사 사진만 들어가요 */
    public void writeZip(long eventId, java.util.Set<Long> photoIds, OutputStream out) throws IOException {
        List<Map<String, Object>> photos = listWithKeys(eventId);
        if (photoIds != null) {
            photos = photos.stream().filter(p -> photoIds.contains(((Number) p.get("photoId")).longValue())).toList();
        }
        try (ZipOutputStream zip = new ZipOutputStream(out)) {
            zip.setLevel(0);   // JPEG 는 이미 압축돼 있어서 다시 압축하지 않음 (빠름)
            int no = 1;
            for (Map<String, Object> p : photos) {
                String who = p.get("uploaderName") == null ? "하객" : safeName(p.get("uploaderName").toString());
                String when = p.get("createdAt").toString().replaceAll("[^0-9]", "");
                if (when.length() >= 12) when = when.substring(0, 8) + "_" + when.substring(8, 12);
                String name = String.format("%03d_%s_%s.jpg", no++, who, when);
                try (InputStream in = storage.get(p.get("storageKey").toString())) {
                    zip.putNextEntry(new ZipEntry(name));
                    in.transferTo(zip);
                    zip.closeEntry();
                } catch (IOException e) {
                    // 저장소에서 사라진 사진 한 장 때문에 전체 다운로드가 실패하지 않게 건너뜀
                }
            }
            if (photos.isEmpty()) {
                zip.putNextEntry(new ZipEntry("아직_올라온_사진이_없어요.txt"));
                zip.write("하객 QR 화면의 '결혼식 사진 올리기'로 사진을 받을 수 있어요.".getBytes(java.nio.charset.StandardCharsets.UTF_8));
                zip.closeEntry();
            }
        }
    }

    /** "3,5,8" → {3,5,8} (비어 있으면 null = 전체) · 최대 500장 */
    public static java.util.Set<Long> parseIds(String ids) {
        if (ids == null || ids.isBlank()) return null;
        java.util.Set<Long> out = new java.util.HashSet<>();
        for (String one : ids.split(",")) {
            if (one.isBlank()) continue;
            try {
                out.add(Long.parseLong(one.trim()));
            } catch (NumberFormatException e) {
                throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "사진 번호가 올바르지 않아요");
            }
            if (out.size() > 500) throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "한 번에 500장까지 받을 수 있어요");
        }
        return out.isEmpty() ? null : out;
    }

    static String safeName(String s) {
        String t = s.replaceAll("[\\\\/:*?\"<>|\\s]+", "_");
        return t.length() > 20 ? t.substring(0, 20) : t;
    }

    public String eventTitle(long eventId) {
        return jdbc.queryForObject("SELECT title FROM event WHERE event_id = ?", String.class, eventId);
    }
}
