package com.bongtoo.bongtoo.photo;

import java.io.IOException;
import java.io.InputStream;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardCopyOption;

/** S3 없이 서버 폴더에 저장 (photo.storage=local, 기본값) */
public class LocalPhotoStorage implements PhotoStorage {

    private final Path root;

    public LocalPhotoStorage(String dir) {
        this.root = Path.of(dir).toAbsolutePath().normalize();
    }

    private Path resolve(String key) throws IOException {
        Path p = root.resolve(key).normalize();
        if (!p.startsWith(root)) throw new IOException("잘못된 파일 경로");   // ../ 로 폴더 밖 접근 막기
        return p;
    }

    @Override
    public void put(String key, byte[] data, String contentType) throws IOException {
        Path p = resolve(key);
        Files.createDirectories(p.getParent());
        Files.write(p, data);
    }

    @Override
    public void put(String key, Path file, String contentType) throws IOException {
        Path p = resolve(key);
        Files.createDirectories(p.getParent());
        Files.copy(file, p, StandardCopyOption.REPLACE_EXISTING);
    }

    @Override
    public InputStream get(String key) throws IOException {
        return Files.newInputStream(resolve(key));
    }

    @Override
    public boolean exists(String key) {
        try { return Files.exists(resolve(key)); } catch (IOException e) { return false; }
    }

    @Override
    public void delete(String key) {
        try { Files.deleteIfExists(resolve(key)); } catch (IOException ignored) { }
    }

    @Override
    public String describe() {
        return "서버 폴더 " + root;
    }
}
