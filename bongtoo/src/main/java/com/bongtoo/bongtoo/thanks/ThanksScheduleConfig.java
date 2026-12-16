package com.bongtoo.bongtoo.thanks;

import org.springframework.context.annotation.Configuration;
import org.springframework.scheduling.annotation.EnableScheduling;

/** 예약 발송을 위해 스케줄러(1분마다 확인)를 켜요 */
@Configuration
@EnableScheduling
public class ThanksScheduleConfig {
}
