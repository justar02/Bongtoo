package com.bongtoo.bongtoo.guest;

import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.Map;

import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;

@RestController
public class CsvController {

    private final JdbcTemplate jdbc;

    public CsvController(JdbcTemplate jdbc) {
        this.jdbc = jdbc;
    }

    // 하객 명단 CSV 다운로드
    // 예) localhost:8080/api/admin/events/1/export            ← 전체
    //     localhost:8080/api/admin/events/1/export?sideId=1   ← 신랑측만
    @GetMapping("/api/admin/events/{eventId}/export")
    public ResponseEntity<byte[]> export(@PathVariable long eventId,
                                         @RequestParam(required = false) Long sideId) {

        List<Map<String, Object>> guests = jdbc.queryForList("""
                SELECT s.label AS side, g.receipt_no, g.name, g.relation, g.affiliation, g.amount,
                       CASE g.pay_method WHEN 'CASH' THEN '현장 봉투' ELSE '계좌이체' END AS pay,
                       CASE g.entry_channel WHEN 'KIOSK' THEN '태블릿'
                                            WHEN 'QR_WEB' THEN 'QR 웹'
                                            ELSE '관리자 입력' END AS channel,
                       g.meal_count,
                       IF(g.ticket_issued_at IS NULL, '', '지급') AS ticket,
                       DATE_FORMAT(g.created_at, '%Y-%m-%d %H:%i') AS created,
                       IF(g.is_verified = 1, 'O', '') AS verified
                  FROM guest g
                  JOIN event_side s ON s.side_id = g.side_id
                 WHERE g.event_id = ?
                   AND (? IS NULL OR g.side_id = ?)
                   AND g.deleted_at IS NULL
                 ORDER BY s.sort_order, g.receipt_no
                """, eventId, sideId, sideId);

        if (guests.isEmpty()) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "다운로드할 하객이 없습니다");
        }

        // CSV 글자 만들기: 첫 줄은 제목, 그 아래 한 줄에 하객 1명
        StringBuilder csv = new StringBuilder();
        csv.append("구분,접수번호,이름,관계,소속,금액,전달방식,접수경로,식사인원,식권,접수시간,봉투확인\r\n");

        for (Map<String, Object> g : guests) {
            csv.append(String.join(",",
                    cell(g.get("side")),
                    cell(g.get("receipt_no")),
                    cell(g.get("name")),
                    cell(g.get("relation")),
                    cell(g.get("affiliation")),
                    cell(g.get("amount")),
                    cell(g.get("pay")),
                    cell(g.get("channel")),
                    cell(g.get("meal_count")),
                    cell(g.get("ticket")),
                    cell(g.get("created")),
                    cell(g.get("verified"))
            )).append("\r\n");
        }

        // 맨 앞에 BOM(\uFEFF)을 붙여야 엑셀에서 열 때 한글이 안 깨짐
        byte[] body = ("\uFEFF" + csv).getBytes(StandardCharsets.UTF_8);

        String fileName = "봉투_하객명단_행사" + eventId
                + (sideId == null ? "_전체" : "_측" + sideId) + ".csv";
        String encoded = URLEncoder.encode(fileName, StandardCharsets.UTF_8).replace("+", "%20");

        return ResponseEntity.ok()
                .header(HttpHeaders.CONTENT_DISPOSITION, "attachment; filename*=UTF-8''" + encoded)
                .contentType(MediaType.parseMediaType("text/csv; charset=UTF-8"))
                .body(body);
    }

    // 칸 하나 만들기: 값에 쉼표나 큰따옴표가 있으면 "..."로 감싸서 칸이 안 밀리게
    private String cell(Object value) {
        if (value == null) {
            return "";
        }
        String s = String.valueOf(value);
        if (s.contains(",") || s.contains("\"") || s.contains("\n")) {
            s = "\"" + s.replace("\"", "\"\"") + "\"";
        }
        return s;
    }
}