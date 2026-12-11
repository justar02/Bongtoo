package com.bongtoo.bongtoo.photo;

import java.awt.Color;
import java.awt.Graphics2D;
import java.awt.RenderingHints;
import java.awt.image.BufferedImage;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.util.Iterator;

import javax.imageio.IIOImage;
import javax.imageio.ImageIO;
import javax.imageio.ImageReader;
import javax.imageio.ImageWriteParam;
import javax.imageio.ImageWriter;
import javax.imageio.stream.ImageInputStream;
import javax.imageio.stream.ImageOutputStream;

/** 사진 줄이기·JPEG 저장·품질 분석 (외부 라이브러리 없이 자바 기본 기능만) */
public final class ImageTools {

    private ImageTools() { }

    /** 서버 메모리를 지키려고 너무 큰 사진은 거절 (휴대폰 화면은 업로드 전에 2560px 로 줄여서 보냄) */
    public static final long MAX_PIXELS = 4096L * 4096L;

    /** 사진 읽기. 사진이 아니거나 너무 크면 IllegalArgumentException */
    public static BufferedImage read(byte[] data) throws IOException {
        try (ImageInputStream in = ImageIO.createImageInputStream(new ByteArrayInputStream(data))) {
            if (in == null) throw new IllegalArgumentException("사진 파일이 아니에요");
            Iterator<ImageReader> readers = ImageIO.getImageReaders(in);
            if (!readers.hasNext()) throw new IllegalArgumentException("JPG·PNG 사진만 올릴 수 있어요");
            ImageReader reader = readers.next();
            try {
                reader.setInput(in, true, true);
                long px = (long) reader.getWidth(0) * reader.getHeight(0);
                if (px > MAX_PIXELS) throw new IllegalArgumentException("사진이 너무 커요 (최대 4096×4096)");
                BufferedImage img = reader.read(0);
                if (img == null) throw new IllegalArgumentException("사진을 읽을 수 없어요");
                return img;
            } catch (javax.imageio.IIOException e) {
                throw new IllegalArgumentException("사진을 읽을 수 없어요 (손상되었거나 지원하지 않는 형식)");
            } finally {
                reader.dispose();
            }
        }
    }

    public static BufferedImage read(InputStream in) throws IOException {
        return read(in.readAllBytes());
    }

    /** 긴 변이 maxSide 가 되게 줄이기 (작으면 그대로). 투명 배경은 흰색으로 */
    public static BufferedImage fit(BufferedImage src, int maxSide) {
        int w = src.getWidth(), h = src.getHeight();
        double scale = Math.min(1.0, (double) maxSide / Math.max(w, h));
        int tw = Math.max(1, (int) Math.round(w * scale)), th = Math.max(1, (int) Math.round(h * scale));

        BufferedImage cur = src;
        int cw = w, ch = h;
        // 한 번에 확 줄이면 계단 현상이 생겨서 절반씩 여러 번 줄여요
        while (cw / 2 >= tw && ch / 2 >= th) {
            cw /= 2; ch /= 2;
            cur = draw(cur, cw, ch);
        }
        return draw(cur, tw, th);
    }

    private static BufferedImage draw(BufferedImage src, int w, int h) {
        BufferedImage out = new BufferedImage(w, h, BufferedImage.TYPE_INT_RGB);
        Graphics2D g = out.createGraphics();
        g.setColor(Color.WHITE);
        g.fillRect(0, 0, w, h);
        g.setRenderingHint(RenderingHints.KEY_INTERPOLATION, RenderingHints.VALUE_INTERPOLATION_BILINEAR);
        g.setRenderingHint(RenderingHints.KEY_RENDERING, RenderingHints.VALUE_RENDER_QUALITY);
        g.drawImage(src, 0, 0, w, h, null);
        g.dispose();
        return out;
    }

    /** JPEG 로 저장 (위치 정보 같은 EXIF 는 다시 저장하면서 지워져요) */
    public static byte[] jpeg(BufferedImage img, float quality) throws IOException {
        ImageWriter writer = ImageIO.getImageWritersByFormatName("jpg").next();
        ByteArrayOutputStream bos = new ByteArrayOutputStream();
        try (ImageOutputStream out = ImageIO.createImageOutputStream(bos)) {
            writer.setOutput(out);
            ImageWriteParam p = writer.getDefaultWriteParam();
            p.setCompressionMode(ImageWriteParam.MODE_EXPLICIT);
            p.setCompressionQuality(quality);
            writer.write(null, new IIOImage(img, null, null), p);
        } finally {
            writer.dispose();
        }
        return bos.toByteArray();
    }

    // ==================== AI 영상용 사진 분석 ====================

    /** 사진 한 장의 품질 점수 */
    public record Quality(double sharpness, double brightness, long hash) { }

    /**
     * - sharpness  : 선명도 (라플라시안 분산, 흐리면 작음)
     * - brightness : 평균 밝기 0~255 (너무 어둡거나 하얗게 날아간 사진 찾기)
     * - hash       : 비슷한 사진 찾기용 64비트 지문 (dHash)
     */
    public static Quality analyze(BufferedImage img) {
        BufferedImage small = fit(img, 320);
        int w = small.getWidth(), h = small.getHeight();
        double[][] g = new double[h][w];
        double sum = 0;
        for (int y = 0; y < h; y++) {
            for (int x = 0; x < w; x++) {
                int rgb = small.getRGB(x, y);
                double v = 0.299 * ((rgb >> 16) & 255) + 0.587 * ((rgb >> 8) & 255) + 0.114 * (rgb & 255);
                g[y][x] = v;
                sum += v;
            }
        }
        double mean = 0, sq = 0;
        int n = 0;
        for (int y = 1; y < h - 1; y++) {
            for (int x = 1; x < w - 1; x++) {
                double lap = g[y - 1][x] + g[y + 1][x] + g[y][x - 1] + g[y][x + 1] - 4 * g[y][x];
                mean += lap;
                sq += lap * lap;
                n++;
            }
        }
        double sharp = 0;
        if (n > 0) {
            mean /= n;
            sharp = sq / n - mean * mean;
        }
        return new Quality(sharp, sum / (w * h), dHash(small));
    }

    private static long dHash(BufferedImage img) {
        BufferedImage s = draw(img, 9, 8);
        long hash = 0;
        for (int y = 0; y < 8; y++) {
            for (int x = 0; x < 8; x++) {
                int la = luma(s.getRGB(x, y)), lb = luma(s.getRGB(x + 1, y));
                hash = (hash << 1) | (la > lb ? 1 : 0);
            }
        }
        return hash;
    }

    private static int luma(int rgb) {
        return (int) (0.299 * ((rgb >> 16) & 255) + 0.587 * ((rgb >> 8) & 255) + 0.114 * (rgb & 255));
    }

    /** 두 지문이 몇 비트 다른지 (작을수록 비슷한 사진, 6 이하면 거의 같은 장면) */
    public static int distance(long a, long b) {
        return Long.bitCount(a ^ b);
    }
}
