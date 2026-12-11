package com.bongtoo.bongtoo.photo;

import java.io.IOException;
import java.io.InputStream;
import java.nio.file.Path;

/**
 * 사진·영상 파일 저장소
 *  - S3PhotoStorage    : AWS S3 버킷 (EC2 운영용, photo.storage=s3)
 *  - LocalPhotoStorage : 서버 폴더 (팀원 PC 개발용, 기본값)
 * key 예) events/1/photos/3f2a….jpg
 */
public interface PhotoStorage {

    void put(String key, byte[] data, String contentType) throws IOException;

    void put(String key, Path file, String contentType) throws IOException;

    InputStream get(String key) throws IOException;

    boolean exists(String key);

    void delete(String key);

    /** 화면에 보여 줄 저장소 이름 (예: "S3 bongtoo-photos") */
    String describe();
}
