package com.bongtoo.bongtoo.photo;

import java.io.IOException;
import java.io.InputStream;
import java.nio.file.Path;

import software.amazon.awssdk.core.sync.RequestBody;
import software.amazon.awssdk.regions.Region;
import software.amazon.awssdk.services.s3.S3Client;
import software.amazon.awssdk.services.s3.model.DeleteObjectRequest;
import software.amazon.awssdk.services.s3.model.GetObjectRequest;
import software.amazon.awssdk.services.s3.model.HeadObjectRequest;
import software.amazon.awssdk.services.s3.model.NoSuchKeyException;
import software.amazon.awssdk.services.s3.model.PutObjectRequest;
import software.amazon.awssdk.services.s3.model.S3Exception;

/**
 * AWS S3 저장 (photo.storage=s3)
 * 접근 키를 코드·설정에 적지 않아요. EC2 에 붙인 IAM 역할 권한으로 접근해요.
 * 버킷은 "퍼블릭 액세스 차단" 그대로 → 사진은 항상 우리 서버를 거쳐서만 보여요.
 */
public class S3PhotoStorage implements PhotoStorage {

    private final S3Client s3;
    private final String bucket;

    public S3PhotoStorage(String bucket, String region) {
        if (bucket == null || bucket.isBlank()) {
            throw new IllegalStateException("photo.storage=s3 인데 photo.s3.bucket 이 비어 있어요. application-local.properties 를 확인해 주세요.");
        }
        this.bucket = bucket;
        this.s3 = S3Client.builder().region(Region.of(region)).build();
    }

    @Override
    public void put(String key, byte[] data, String contentType) throws IOException {
        try {
            s3.putObject(PutObjectRequest.builder().bucket(bucket).key(key).contentType(contentType).build(),
                    RequestBody.fromBytes(data));
        } catch (S3Exception e) {
            throw new IOException("S3 업로드 실패: " + e.awsErrorDetails().errorMessage(), e);
        }
    }

    @Override
    public void put(String key, Path file, String contentType) throws IOException {
        try {
            s3.putObject(PutObjectRequest.builder().bucket(bucket).key(key).contentType(contentType).build(),
                    RequestBody.fromFile(file));
        } catch (S3Exception e) {
            throw new IOException("S3 업로드 실패: " + e.awsErrorDetails().errorMessage(), e);
        }
    }

    @Override
    public InputStream get(String key) throws IOException {
        try {
            return s3.getObject(GetObjectRequest.builder().bucket(bucket).key(key).build());
        } catch (NoSuchKeyException e) {
            throw new IOException("S3 에 파일이 없어요: " + key, e);
        } catch (S3Exception e) {
            throw new IOException("S3 다운로드 실패: " + e.awsErrorDetails().errorMessage(), e);
        }
    }

    @Override
    public boolean exists(String key) {
        try {
            s3.headObject(HeadObjectRequest.builder().bucket(bucket).key(key).build());
            return true;
        } catch (S3Exception e) {
            return false;
        }
    }

    @Override
    public void delete(String key) {
        try {
            s3.deleteObject(DeleteObjectRequest.builder().bucket(bucket).key(key).build());
        } catch (S3Exception ignored) { }
    }

    @Override
    public String describe() {
        return "S3 " + bucket;
    }
}
