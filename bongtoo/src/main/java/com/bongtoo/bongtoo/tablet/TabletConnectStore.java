package com.bongtoo.bongtoo.tablet;

import java.security.SecureRandom;
import java.time.Instant;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;

import org.springframework.stereotype.Component;

/**
 * 태블릿 "연결 코드(4자리)" 보관함.
 * - 태블릿이 코드를 받아 화면에 띄우고, 관리자가 그 코드를 승인하면 행사(eventId)가 붙어요.
 * - 3분짜리 임시 값이라 DB 대신 서버 메모리에 둬요. (서버를 재시작하면 사라져도 괜찮음)
 */
@Component
public class TabletConnectStore {

    public static final int EXPIRES_SEC = 180;

    /** 연결 요청 1건: 승인 전에는 eventId 가 null */
    public static final class Entry {
        final Instant expiresAt;
        volatile Long eventId;
        Entry(Instant expiresAt) { this.expiresAt = expiresAt; }
        boolean expired() { return Instant.now().isAfter(expiresAt); }
    }

    private final Map<String, Entry> entries = new ConcurrentHashMap<>();
    private final SecureRandom random = new SecureRandom();

    /** 겹치지 않는 4자리 코드 발급 */
    public synchronized String create() {
        entries.values().removeIf(Entry::expired);                 // 만료된 것 정리
        String code;
        do {
            code = String.format("%04d", random.nextInt(10000));
        } while (entries.containsKey(code));
        entries.put(code, new Entry(Instant.now().plusSeconds(EXPIRES_SEC)));
        return code;
    }

    /** 관리자 승인: 코드가 살아 있으면 행사 번호를 붙임 */
    public boolean approve(String code, long eventId) {
        Entry e = entries.get(code);
        if (e == null || e.expired()) return false;
        e.eventId = eventId;
        return true;
    }

    /** 태블릿이 승인 여부 확인 → 승인됐으면 eventId 를 돌려주고 코드는 버림 (한 번만 사용) */
    public Long takeApproved(String code) {
        Entry e = entries.get(code);
        if (e == null || e.expired() || e.eventId == null) return null;
        entries.remove(code);
        return e.eventId;
    }

    public boolean isAlive(String code) {
        Entry e = entries.get(code);
        return e != null && !e.expired();
    }
}
