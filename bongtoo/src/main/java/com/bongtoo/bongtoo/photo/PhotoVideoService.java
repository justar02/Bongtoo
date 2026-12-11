package com.bongtoo.bongtoo.photo;

import java.awt.image.BufferedImage;
import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.LocalDateTime;
import java.time.format.DateTimeFormatter;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;
import java.util.stream.Stream;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.web.server.ResponseStatusException;

/**
 * AI 웨딩 영상 만들기
 *
 * 1) AI 사진 고르기 : 모든 사진의 선명도·밝기·비슷한 정도를 분석해서
 *                     흐린 사진, 너무 어둡거나 하얗게 날아간 사진, 거의 같은 사진(연사)을 빼고
 *                     예식 시간 순서를 고르게 대표하는 사진을 최대 40장 골라요.
 * 2) 결혼식 분위기 편집 : 따뜻한 색감 보정, 천천히 확대·이동(켄 번즈), 부드러운 전환,
 *                     세로 사진은 흐린 배경으로 채우기, 오프닝·엔딩 카드, 잔잔한 배경음
 * 3) ffmpeg 으로 1280×720 MP4 생성 → 저장소(S3)에 저장
 *
 * 영상 만들기는 시간이 걸려서 백그라운드에서 한 번에 하나씩 처리하고, 화면은 진행률을 물어봐요.
 */
@Service
public class PhotoVideoService {

    private static final int W = 1280, H = 720, FPS = 25;
    private static final double PHOTO_SEC = 3.6, CARD_SEC = 4.0, FADE_SEC = 0.8;
    private static final int MIN_PHOTOS = 3;
    private static final String[] TRANSITIONS = { "fade", "fade", "smoothleft", "fade", "fadewhite" };

    private final JdbcTemplate jdbc;
    private final PhotoService photos;
    private final PhotoStorage storage;
    private final String ffmpeg;
    private final String musicFile;
    private final String fontOverride;
    private final int maxPhotos;

    private final Map<Long, Job> jobs = new ConcurrentHashMap<>();
    private final ExecutorService worker = Executors.newSingleThreadExecutor(r -> {
        Thread t = new Thread(r, "wedding-video");
        t.setDaemon(true);
        return t;
    });

    public PhotoVideoService(JdbcTemplate jdbc, PhotoService photos,
                             @Value("${photo.video.ffmpeg:ffmpeg}") String ffmpeg,
                             @Value("${photo.video.music:}") String musicFile,
                             @Value("${photo.video.font:}") String fontOverride,
                             @Value("${photo.video.max-photos:40}") int maxPhotos) {
        this.jdbc = jdbc;
        this.photos = photos;
        this.storage = photos.storage();
        this.ffmpeg = ffmpeg;
        this.musicFile = musicFile;
        this.fontOverride = fontOverride;
        this.maxPhotos = Math.max(MIN_PHOTOS, Math.min(maxPhotos, 80));
    }

    public static String videoKey(long eventId) {
        return "events/" + eventId + "/video/wedding.mp4";
    }

    /** 진행 상황 (화면이 3초마다 물어봄) */
    public static class Job {
        public volatile String state = "IDLE";        // IDLE | RUNNING | DONE | FAILED
        public volatile int progress = 0;             // 0~100
        public volatile String message = "";
        public volatile Map<String, Object> summary = Map.of();
        public volatile String finishedAt;
    }

    public Map<String, Object> status(long eventId) {
        Job j = jobs.get(eventId);
        if (j == null) {
            j = new Job();
            if (storage.exists(videoKey(eventId))) {   // 서버를 다시 켜도 이미 만든 영상은 그대로
                j.state = "DONE";
                j.progress = 100;
                j.message = "만들어 둔 영상이 있어요";
            }
        }
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("state", j.state);
        m.put("progress", j.progress);
        m.put("message", j.message);
        m.put("summary", j.summary);
        m.put("finishedAt", j.finishedAt);
        return m;
    }

    /** 영상 만들기 시작 (이미 만드는 중이면 그대로 진행 상황만 돌려줌) */
    public synchronized Map<String, Object> start(long eventId) {
        Job cur = jobs.get(eventId);
        if (cur != null && "RUNNING".equals(cur.state)) return status(eventId);

        int count = photos.listWithKeys(eventId).size();
        if (count < MIN_PHOTOS) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST,
                    "사진이 " + MIN_PHOTOS + "장 이상 있어야 영상을 만들 수 있어요 (지금 " + count + "장)");
        }
        if (!ffmpegReady()) {
            throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE,
                    "서버에 ffmpeg 이 없어요. EC2 에서 sudo apt install -y ffmpeg fonts-nanum 을 실행해 주세요.");
        }
        Job job = new Job();
        job.state = "RUNNING";
        job.message = "영상 만들 준비 중이에요";
        jobs.put(eventId, job);
        worker.submit(() -> run(eventId, job));
        return status(eventId);
    }

    private boolean ffmpegReady() {
        try {
            Process p = new ProcessBuilder(ffmpeg, "-hide_banner", "-version").redirectErrorStream(true).start();
            p.getInputStream().readAllBytes();
            return p.waitFor(10, TimeUnit.SECONDS) && p.exitValue() == 0;
        } catch (Exception e) {
            return false;
        }
    }

    // ==================== 실제 작업 ====================

    private record Cand(String key, String thumbKey, int order, ImageTools.Quality q) { }

    private void run(long eventId, Job job) {
        Path dir = null;
        try {
            dir = Files.createTempDirectory("bongtoo-video-");
            List<Map<String, Object>> rows = photos.listWithKeys(eventId);

            // ---- 1. AI 사진 분석 (썸네일로 빠르게) ----
            job.message = "AI가 사진 " + rows.size() + "장을 살펴보는 중이에요";
            List<Cand> all = new ArrayList<>();
            for (int i = 0; i < rows.size(); i++) {
                Map<String, Object> r = rows.get(i);
                try (InputStream in = storage.get(r.get("thumbKey").toString())) {
                    BufferedImage t = ImageTools.read(in);
                    all.add(new Cand(r.get("storageKey").toString(), r.get("thumbKey").toString(), i, ImageTools.analyze(t)));
                } catch (Exception skip) {
                    // 읽을 수 없는 사진은 건너뜀
                }
                job.progress = (int) (15.0 * (i + 1) / rows.size());
            }
            Selection sel = select(all);
            if (sel.picked.size() < MIN_PHOTOS) {
                throw new IllegalStateException("영상에 쓸 만한 사진이 " + MIN_PHOTOS + "장보다 적어요");
            }

            // ---- 2. 장면 만들기 ----
            String font = findFont();
            Map<String, Object> ev = jdbc.queryForMap(
                    "SELECT title, DATE_FORMAT(event_at, '%Y.%m.%d') AS d FROM event WHERE event_id = ?", eventId);
            List<Path> segs = new ArrayList<>();
            List<Double> durs = new ArrayList<>();

            if (font != null) {
                Path c = dir.resolve("seg_open.mp4");
                try {
                    card(c, font, dir, "Our Wedding Day", ev.get("title").toString(), ev.get("d").toString());
                } catch (IOException e) {
                    font = null;   // 글자 카드를 못 만들면 카드 없이 사진만으로 계속
                }
                if (font != null) {
                    segs.add(c);
                    durs.add(CARD_SEC);
                }
            }
            int n = sel.picked.size();
            for (int i = 0; i < n; i++) {
                job.message = "AI가 고른 사진으로 장면을 만드는 중이에요 (" + (i + 1) + "/" + n + ")";
                Path src = dir.resolve(String.format("p%03d.jpg", i));
                try (InputStream in = storage.get(sel.picked.get(i).key())) {
                    Files.copy(in, src);
                }
                Path seg = dir.resolve(String.format("seg_%03d.mp4", i));
                photoSegment(src, seg, i);
                Files.deleteIfExists(src);
                segs.add(seg);
                durs.add(PHOTO_SEC);
                job.progress = 15 + (int) (70.0 * (i + 1) / n);
            }
            if (font != null) {
                Path c = dir.resolve("seg_end.mp4");
                try {
                    card(c, font, dir, "Thank you", "함께해 주셔서 감사합니다", ev.get("title").toString());
                    segs.add(c);
                    durs.add(CARD_SEC);
                } catch (IOException ignored) { }
            }

            // ---- 3. 이어 붙이기 + 배경음 ----
            job.message = "장면을 부드럽게 이어 붙이고 배경음을 넣는 중이에요";
            Path out = dir.resolve("wedding.mp4");
            double total = assemble(segs, durs, out, dir);
            job.progress = 95;

            job.message = "영상을 저장하는 중이에요";
            storage.put(videoKey(eventId), out, "video/mp4");

            Map<String, Object> sum = new LinkedHashMap<>(sel.summary);
            sum.put("seconds", Math.round(total));
            sum.put("music", hasMusicFile() ? "직접 넣은 음악" : "기본 잔잔한 배경음");
            job.summary = sum;
            job.progress = 100;
            job.state = "DONE";
            job.message = String.format("사진 %d장 중 %d장을 골라 %d초 영상을 만들었어요",
                    rows.size(), n, Math.round(total));
            job.finishedAt = LocalDateTime.now().format(DateTimeFormatter.ofPattern("yyyy-MM-dd HH:mm:ss"));
        } catch (Exception e) {
            job.state = "FAILED";
            job.message = "영상을 만들지 못했어요: " + (e.getMessage() == null ? e.getClass().getSimpleName() : e.getMessage());
        } finally {
            if (dir != null) deleteDir(dir);
        }
    }

    // ==================== AI 사진 고르기 ====================

    private record Selection(List<Cand> picked, Map<String, Object> summary) { }

    private Selection select(List<Cand> all) {
        int dark = 0, blurry = 0, dup = 0;
        List<Cand> pool = new ArrayList<>(all);

        // 1) 너무 어둡거나 하얗게 날아간 사진 빼기 (남는 사진이 충분할 때만)
        List<Cand> exposed = pool.stream().filter(c -> c.q().brightness() >= 35 && c.q().brightness() <= 235).toList();
        if (exposed.size() >= MIN_PHOTOS) {
            dark = pool.size() - exposed.size();
            pool = new ArrayList<>(exposed);
        }

        // 2) 흐린 사진 빼기: 이 결혼식 사진들의 중간 선명도보다 훨씬 흐린 것
        double[] s = pool.stream().mapToDouble(c -> c.q().sharpness()).sorted().toArray();
        double median = s.length == 0 ? 0 : s[s.length / 2];
        List<Cand> sharp = pool.stream().filter(c -> c.q().sharpness() >= median * 0.25).toList();
        if (sharp.size() >= MIN_PHOTOS) {
            blurry = pool.size() - sharp.size();
            pool = new ArrayList<>(sharp);
        }

        // 3) 거의 같은 사진(연사·같은 장면) 묶어서 가장 선명한 한 장만
        List<Cand> uniq = new ArrayList<>();
        for (Cand c : pool) {
            int same = -1;
            for (int i = 0; i < uniq.size(); i++) {
                if (ImageTools.distance(uniq.get(i).q().hash(), c.q().hash()) <= 6) { same = i; break; }
            }
            if (same < 0) {
                uniq.add(c);
            } else {
                dup++;
                if (c.q().sharpness() > uniq.get(same).q().sharpness()) uniq.set(same, c);
            }
        }
        uniq.sort(Comparator.comparingInt(Cand::order));

        // 4) 너무 많으면 시간 순서를 고르게 나눠서 구간마다 가장 선명한 사진
        List<Cand> picked;
        if (uniq.size() <= maxPhotos) {
            picked = uniq;
        } else {
            picked = new ArrayList<>();
            for (int b = 0; b < maxPhotos; b++) {
                int from = (int) ((long) b * uniq.size() / maxPhotos);
                int to = (int) ((long) (b + 1) * uniq.size() / maxPhotos);
                Cand best = null;
                for (int i = from; i < to; i++) {
                    if (best == null || uniq.get(i).q().sharpness() > best.q().sharpness()) best = uniq.get(i);
                }
                if (best != null) picked.add(best);
            }
        }

        Map<String, Object> sum = new LinkedHashMap<>();
        sum.put("total", all.size());
        sum.put("used", picked.size());
        sum.put("excludedDark", dark);
        sum.put("excludedBlurry", blurry);
        sum.put("excludedSimilar", dup);
        sum.put("excludedForLength", uniq.size() - picked.size());
        return new Selection(picked, sum);
    }

    // ==================== ffmpeg 장면 ====================

    /** 사진 한 장 → 3.6초 장면 (흐린 배경 + 천천히 확대/이동 + 따뜻한 색감) */
    private void photoSegment(Path src, Path out, int i) throws IOException, InterruptedException {
        int frames = (int) Math.round(PHOTO_SEC * FPS);
        int last = frames - 1;
        String z, x, y;
        switch (i % 4) {
            case 0 -> { z = "1+0.12*on/" + last; x = "iw/2-(iw/zoom/2)"; y = "ih/2-(ih/zoom/2)"; }      // 천천히 확대
            case 1 -> { z = "1.12-0.12*on/" + last; x = "iw/2-(iw/zoom/2)"; y = "ih/2-(ih/zoom/2)"; }   // 천천히 축소
            case 2 -> { z = "1.10"; x = "(iw-iw/zoom)*on/" + last; y = "(ih-ih/zoom)/2"; }              // 왼쪽 → 오른쪽
            default -> { z = "1.10"; x = "(iw-iw/zoom)*(1-on/" + last + ")"; y = "(ih-ih/zoom)/2"; }    // 오른쪽 → 왼쪽
        }
        String filter = "[0:v]split=2[a][b];"
                + "[a]scale=" + W + ":" + H + ":force_original_aspect_ratio=increase,crop=" + W + ":" + H
                + ",boxblur=24:2,eq=brightness=-0.06:saturation=0.85[bg];"
                + "[b]scale=" + W + ":" + H + ":force_original_aspect_ratio=decrease[fg];"
                + "[bg][fg]overlay=(W-w)/2:(H-h)/2,scale=" + (W * 2) + ":" + (H * 2)
                + ",zoompan=z='" + z + "':x='" + x + "':y='" + y + "':d=" + frames + ":s=" + W + "x" + H + ":fps=" + FPS
                + ",eq=saturation=1.06:contrast=1.03:brightness=0.012"
                + ",colorbalance=rs=0.04:gs=0.01:bs=-0.04:rm=0.02:bm=-0.02"
                + ",vignette=angle=PI/5,setsar=1,format=yuv420p[v]";
        exec(List.of(ffmpeg, "-y", "-hide_banner", "-loglevel", "error",
                "-i", src.toString(), "-filter_complex", filter, "-map", "[v]",
                "-frames:v", String.valueOf(frames), "-r", String.valueOf(FPS),
                "-c:v", "libx264", "-preset", "veryfast", "-crf", "20", "-pix_fmt", "yuv420p", "-an",
                out.toString()), out.getParent());
    }

    /** 글자 카드 (오프닝·엔딩) */
    private void card(Path out, String font, Path dir, String small, String big, String sub)
            throws IOException, InterruptedException {
        String tag = out.getFileName().toString().replace(".mp4", "");
        Path t1 = dir.resolve(tag + "_1.txt"), t2 = dir.resolve(tag + "_2.txt"), t3 = dir.resolve(tag + "_3.txt");
        Files.writeString(t1, small, StandardCharsets.UTF_8);
        Files.writeString(t2, big, StandardCharsets.UTF_8);
        Files.writeString(t3, sub, StandardCharsets.UTF_8);
        String f = "fontfile='" + font + "'";
        String alpha = ":alpha='if(lt(t,0.7),t/0.7,1)'";
        String filter = "drawtext=" + f + ":textfile='" + t1 + "':fontsize=34:fontcolor=0x9A7B4F:x=(w-text_w)/2:y=h/2-110" + alpha
                + ",drawtext=" + f + ":textfile='" + t2 + "':fontsize=56:fontcolor=0x2B2F45:x=(w-text_w)/2:y=h/2-40" + alpha
                + ",drawtext=" + f + ":textfile='" + t3 + "':fontsize=28:fontcolor=0x6B6F80:x=(w-text_w)/2:y=h/2+50" + alpha
                + ",drawbox=x=(iw-120)/2:y=ih/2+110:w=120:h=2:color=0xC9A96E:t=fill"
                + ",setsar=1,format=yuv420p";
        exec(List.of(ffmpeg, "-y", "-hide_banner", "-loglevel", "error",
                "-f", "lavfi", "-i", String.format(Locale.ROOT, "color=c=0xF7F2EA:s=%dx%d:r=%d:d=%.2f", W, H, FPS, CARD_SEC),
                "-vf", filter, "-c:v", "libx264", "-preset", "veryfast", "-crf", "20", "-pix_fmt", "yuv420p", "-an",
                out.toString()), dir);
    }

    /** 장면들을 부드러운 전환으로 이어 붙이고 배경음 넣기 → 전체 길이(초) */
    private double assemble(List<Path> segs, List<Double> durs, Path out, Path dir)
            throws IOException, InterruptedException {
        List<String> cmd = new ArrayList<>(List.of(ffmpeg, "-y", "-hide_banner", "-loglevel", "error"));
        for (Path p : segs) { cmd.add("-i"); cmd.add(p.toString()); }

        StringBuilder fc = new StringBuilder();
        String prev = "[0:v]";
        double offset = 0;
        for (int i = 1; i < segs.size(); i++) {
            offset += durs.get(i - 1) - FADE_SEC;
            String label = "[x" + i + "]";
            fc.append(prev).append("[").append(i).append(":v]xfade=transition=")
              .append(TRANSITIONS[i % TRANSITIONS.length])
              .append(String.format(Locale.ROOT, ":duration=%.2f:offset=%.3f", FADE_SEC, offset))
              .append(label).append(";");
            prev = label;
        }
        double total = offset + durs.get(durs.size() - 1);
        fc.append(prev).append(String.format(Locale.ROOT, "fade=t=in:st=0:d=0.8,fade=t=out:st=%.3f:d=1.2[v]", total - 1.2));

        int audioIndex = segs.size();
        if (hasMusicFile()) {
            cmd.addAll(List.of("-stream_loop", "-1", "-i", musicFile));
        } else {
            cmd.addAll(List.of("-f", "lavfi", "-i", softPad(total)));
        }
        fc.append(String.format(Locale.ROOT, ";[%d:a]atrim=0:%.3f,asetpts=PTS-STARTPTS,afade=t=in:d=2,afade=t=out:st=%.3f:d=3,volume=%s[a]",
                audioIndex, total, Math.max(0, total - 3), hasMusicFile() ? "1.0" : "1.6"));

        cmd.addAll(List.of("-filter_complex", fc.toString(), "-map", "[v]", "-map", "[a]",
                "-c:v", "libx264", "-preset", "veryfast", "-crf", "21", "-pix_fmt", "yuv420p",
                "-c:a", "aac", "-b:a", "160k", "-movflags", "+faststart",
                "-t", String.format(Locale.ROOT, "%.3f", total), out.toString()));
        exec(cmd, dir);
        return total;
    }

    /** 음악 파일이 없을 때: 잔잔한 코드 진행(C–G–Am–F) 배경음을 직접 만들어요 (저작권 걱정 없음) */
    private static String softPad(double total) {
        // 4초마다 화음이 바뀌고, 화음마다 부드럽게 커졌다 작아지는 소리
        String[][] chords = {
                { "130.81", "261.63", "329.63", "392.00" },   // C
                { "98.00", "246.94", "293.66", "392.00" },    // G
                { "110.00", "261.63", "329.63", "440.00" },   // Am
                { "87.31", "261.63", "349.23", "440.00" },    // F
        };
        String k = "floor(mod(t,16)/4)";
        StringBuilder sum = new StringBuilder();
        for (int v = 0; v < 4; v++) {
            String f = "if(eq(" + k + ",0)," + chords[0][v] + ",if(eq(" + k + ",1)," + chords[1][v]
                    + ",if(eq(" + k + ",2)," + chords[2][v] + "," + chords[3][v] + ")))";
            if (v > 0) sum.append("+");
            sum.append(v == 0 ? "0.9" : "0.55").append("*sin(2*PI*").append(f).append("*t)");
        }
        String env = "min(1,mod(t,4)/0.9)*(1-0.35*mod(t,4)/4)";
        String expr = "0.07*(" + sum + ")*" + env;
        return String.format(Locale.ROOT,
                "aevalsrc='%s|%s':s=44100:d=%.2f,lowpass=f=1800,aecho=0.8:0.6:90|170:0.25|0.15", expr, expr, total + 1);
    }

    private boolean hasMusicFile() {
        return musicFile != null && !musicFile.isBlank() && Files.isRegularFile(Path.of(musicFile));
    }

    /** 한글 글꼴 찾기 (없으면 오프닝·엔딩 카드 없이 사진만) */
    private String findFont() {
        List<String> cands = new ArrayList<>();
        if (fontOverride != null && !fontOverride.isBlank()) cands.add(fontOverride);
        cands.addAll(List.of(
                "/usr/share/fonts/truetype/nanum/NanumMyeongjoBold.ttf",
                "/usr/share/fonts/truetype/nanum/NanumMyeongjo.ttf",
                "/usr/share/fonts/truetype/nanum/NanumGothic.ttf",
                "/usr/share/fonts/opentype/noto/NotoSerifCJK-Regular.ttc",
                "/usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc"));
        for (String c : cands) {
            if (Files.isRegularFile(Path.of(c))) return c;
        }
        return null;
    }

    private void exec(List<String> cmd, Path dir) throws IOException, InterruptedException {
        Path log = Files.createTempFile(dir, "ffmpeg-", ".log");
        Process p = new ProcessBuilder(cmd).redirectErrorStream(true).redirectOutput(log.toFile()).start();
        if (!p.waitFor(15, TimeUnit.MINUTES)) {
            p.destroyForcibly();
            throw new IOException("ffmpeg 시간이 너무 오래 걸려서 멈췄어요");
        }
        if (p.exitValue() != 0) {
            String tail = Files.readString(log, StandardCharsets.UTF_8);
            if (tail.length() > 400) tail = tail.substring(tail.length() - 400);
            throw new IOException("ffmpeg 오류: " + tail.trim());
        }
    }

    private static void deleteDir(Path dir) {
        try (Stream<Path> s = Files.walk(dir)) {
            s.sorted(Comparator.reverseOrder()).forEach(p -> { try { Files.deleteIfExists(p); } catch (IOException ignored) { } });
        } catch (IOException ignored) { }
    }
}
