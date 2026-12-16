package com.bongtoo.bongtoo;

import java.util.TimeZone;

import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.SpringBootApplication;

@SpringBootApplication
public class BongtooApplication {

	public static void main(String[] args) {
		// 서버(EC2) 시간대가 UTC 여도 Java 쪽 "지금 시각"은 한국 시간 (예약 발송 비교 등)
		TimeZone.setDefault(TimeZone.getTimeZone("Asia/Seoul"));
		SpringApplication.run(BongtooApplication.class, args);
	}

}
