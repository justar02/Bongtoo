package com.bongtoo.bongtoo.photo;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;

/** photo.storage 값에 따라 저장소 하나를 골라요: s3 → S3, 그 외(기본) → 서버 폴더 */
@Configuration
public class PhotoStorageConfig {

    @Bean
    public PhotoStorage photoStorage(@Value("${photo.storage:local}") String type,
                                     @Value("${photo.local.dir:./uploads}") String localDir,
                                     @Value("${photo.s3.bucket:}") String bucket,
                                     @Value("${photo.s3.region:ap-northeast-2}") String region) {
        if ("s3".equalsIgnoreCase(type.trim())) {
            return new S3PhotoStorage(bucket.trim(), region.trim());
        }
        return new LocalPhotoStorage(localDir);
    }
}
