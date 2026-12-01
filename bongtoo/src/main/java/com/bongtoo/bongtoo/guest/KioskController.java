package com.bongtoo.bongtoo.guest;

import java.util.List;
import java.util.Map;

import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;

@RestController
public class KioskController {

    private final JdbcTemplate jdbc;

    public KioskController(JdbcTemplate jdbc) {
        this.jdbc = jdbc;
    }

    // 태블릿에서 보내는 입력값 (JSON 이름과 똑같아야 함)
    // TODO: 태블릿 입장(세션)을 만들면 eventId, sideId는 세션에서 꺼내기
    public record KioskGuestRequest(
            long eventId,
            long sideId,
            String name,
            String relation,
            String affiliation,
            int amount,
            String payMethod,   // CASH 또는 TRANSFER
            int mealCount       // 식사 인원 (식권 수)
    ) {}

    // 태블릿 직접 입력 접수 → 1번부터 번호 매기고 저장
    @PostMapping("/api/kiosk/guests")
    @Transactional
    public Map<String, Object> create(@RequestBody KioskGuestRequest req) {

        // ① 행사 줄을 잠그고 다음 번호 가져오기 (태블릿 2대가 동시에 눌러도 번호가 안 겹침)
        List<Integer> next = jdbc.queryForList(
                "SELECT last_kiosk_no + 1 FROM event WHERE event_id = ? AND status = 'OPEN' FOR UPDATE",
                Integer.class, req.eventId());

        if (next.isEmpty()) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "접수 중인 행사가 아닙니다");
        }
        int receiptNo = next.get(0);

        // ② 번호 카운터 올리기
        jdbc.update("UPDATE event SET last_kiosk_no = ? WHERE event_id = ?",
                receiptNo, req.eventId());

        // ③ 하객 저장 (태블릿 하객은 식권을 바로 받으니까 식사 인원이 있으면 지급 시각도 기록)
        jdbc.update("""
                INSERT INTO guest (event_id, side_id, receipt_no, name, relation, affiliation,
                                   amount, pay_method, entry_channel, meal_count, ticket_issued_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'KIOSK', ?, IF(? > 0, NOW(), NULL))
                """,
                req.eventId(), req.sideId(), receiptNo, req.name(), req.relation(), req.affiliation(),
                req.amount(), req.payMethod(), req.mealCount(), req.mealCount());

        return Map.of("data", Map.of("receiptNo", receiptNo));
    }
}