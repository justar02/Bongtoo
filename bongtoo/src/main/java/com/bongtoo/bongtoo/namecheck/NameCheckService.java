package com.bongtoo.bongtoo.namecheck;

import java.util.ArrayDeque;
import java.util.Collections;
import java.util.Deque;
import java.util.LinkedHashMap;
import java.util.Map;

import org.springframework.stereotype.Service;

/**
 * 이름 검사 전체 흐름
 *   1단계 규칙 → 통과/차단이면 끝 (AI 비용 0원)
 *   애매하면 2단계 AI → 실명·단체명이면 통과, 별명이면 차단, 모르면 "확인해 주세요"
 *
 * 최종 결과
 *   OK    : 그대로 접수
 *   BLOCK : 실명을 다시 입력해야 접수 가능
 *   CHECK : 하객이 "이 이름이 맞아요"를 누르면 접수 가능 (추천 이름이 있으면 한 번에 바꾸기)
 */
@Service
public class NameCheckService {

    public enum Final { OK, BLOCK, CHECK }

    public record Result(Final verdict, String stage, String message, String suggestion) {
        public Map<String, Object> toMap() {
            Map<String, Object> m = new LinkedHashMap<>();
            m.put("verdict", verdict.name());
            m.put("stage", stage);          // RULE | AI | LIMIT
            m.put("message", message);
            m.put("suggestion", suggestion);
            return m;
        }
    }

    /** 같은 이름은 다시 AI 에게 묻지 않기 (최근 5,000개 기억) */
    private final Map<String, Result> cache = Collections.synchronizedMap(new LinkedHashMap<>(256, 0.75f, true) {
        @Override
        protected boolean removeEldestEntry(Map.Entry<String, Result> e) {
            return size() > 5000;
        }
    });
    /** 서버 전체 AI 호출 1분 최대 횟수 (요금·무료 한도 보호) */
    private static final int GLOBAL_PER_MINUTE = 120;
    private final Deque<Long> recentCalls = new ArrayDeque<>();

    private final NameAiClient ai;

    public NameCheckService(NameAiClient ai) {
        this.ai = ai;
    }

    public String aiModel() {
        return ai.modelName();
    }

    /** @param allowAi false 면 AI 를 부르지 않음 (한 사람이 너무 많이 물어볼 때) */
    public Result check(String raw, boolean allowAi) {
        String name = NameRules.normalize(raw);
        NameRules.Result rule = NameRules.check(name);
        switch (rule.verdict()) {
            case PASS:
                return new Result(Final.OK, "RULE", null, null);
            case BLOCK:
                return new Result(Final.BLOCK, "RULE", rule.reason(), null);
            default:
                break;
        }

        Result cached = cache.get(name);
        if (cached != null) return cached;

        if (!ai.enabled()) {
            return new Result(Final.CHECK, "RULE", "실명이 맞는지 한 번 더 확인해 주세요", null);
        }
        if (!allowAi || !takeGlobalSlot()) {
            return new Result(Final.CHECK, "LIMIT", "실명이 맞는지 한 번 더 확인해 주세요", null);
        }

        NameAiClient.AiResult r = ai.judge(name);
        Result res = switch (r.verdict()) {
            case REAL, GROUP -> (r.suggestion() != null && !r.suggestion().equals(name))
                    ? new Result(Final.CHECK, "AI", "'" + r.suggestion() + "'(으)로 적을까요? " + r.reason(), r.suggestion())
                    : new Result(Final.OK, "AI", null, null);
            case NICKNAME -> new Result(Final.BLOCK, "AI",
                    "카카오·네이버 별명으로 보여요. 봉투에 적은 실명을 입력해 주세요" + (r.reason().isEmpty() ? "" : " (" + r.reason() + ")"),
                    r.suggestion());
            default -> new Result(Final.CHECK, "AI", "실명이 맞는지 한 번 더 확인해 주세요", null);
        };
        if (!"AI 판별에 실패했어요".equals(r.reason())) cache.put(name, res);   // 실패한 건 다음에 다시 물어봄
        return res;
    }

    private synchronized boolean takeGlobalSlot() {
        long now = System.currentTimeMillis();
        while (!recentCalls.isEmpty() && now - recentCalls.peekFirst() > 60_000) recentCalls.pollFirst();
        if (recentCalls.size() >= GLOBAL_PER_MINUTE) return false;
        recentCalls.addLast(now);
        return true;
    }
}
