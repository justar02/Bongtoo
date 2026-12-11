package com.bongtoo.bongtoo.namecheck;

import java.text.Normalizer;
import java.util.List;
import java.util.Set;

/**
 * 1단계: 정규표현식·규칙으로 이름 검사 (돈 안 드는 1차 필터)
 *
 *  즉시 차단 : 특수문자만(***), 이모지만(🐶❤️), 숫자만(1234), 자음·모음만(ㅋㅋㅋ, ㅇㅇ),
 *              한글 이름이 1글자 또는 6글자 이상
 *  즉시 통과 : 한국인 성씨(약 100개)로 시작하는 2~4글자 완성형 한글
 *  애매함    : 나머지 전부 → 2단계 AI 판별 (예: 독고탁, 제임스, 김민수(영업팀), 망고엄마, 강남불주먹)
 *
 * 보완한 점
 *  - "영업팀 일동", "삼성전자영업팀"처럼 단체명은 6글자가 넘어도 차단하지 않고 AI 에게 물어봐요
 *    (QR 화면 안내 문구가 "이름 또는 단체명 (예: OO팀 일동)" 이라서)
 *  - "김치맨", "박엄마"처럼 성씨로 시작해도 별명 냄새가 나는 단어가 있으면 AI 에게 물어봐요
 */
public final class NameRules {

    private NameRules() { }

    public enum Verdict { BLOCK, PASS, AMBIGUOUS }

    public record Result(Verdict verdict, String reason) { }

    /** 한국인 성씨 약 110개 (통계청 인구 상위 + 두음법칙 표기) */
    static final Set<Character> SURNAMES = toSet(
            "김이박최정강조윤장임한오서신권황안송전홍유고문양손배백허남심노하곽성차주우구민류나진지엄채원천방공현함변염여추도소석선설마길연위표명기반라왕금옥육인맹제모탁국어은편용예경봉사부가복태목형피두감음빈동온호범좌팽승간상시갈단견당화창옹순빙종풍묵리림로량렴");

    /** 성씨로 시작해도 별명일 가능성이 큰 단어 → AI 에게 */
    static final List<String> NICK_HINTS = List.of(
            "엄마", "아빠", "맘", "이모", "삼촌", "언니", "오빠", "누나", "짱", "공주", "왕자", "대장", "사랑", "행복",
            "귀요미", "천사", "바보", "최고", "냥", "멍", "곰돌", "토끼", "강아지", "고양이", "맨", "킹", "퀸", "님", "씨");

    /** 단체명일 수 있는 단어 → 길어도 차단하지 않고 AI 에게 */
    static final List<String> GROUP_HINTS = List.of(
            "팀", "일동", "회사", "동기", "동창", "모임", "동호회", "가족", "학과", "친구", "주식회사", "(주)", "외", "부서", "센터", "본부", "협회", "교회", "성당");

    public static Result check(String raw) {
        String s = normalize(raw);
        if (s.isEmpty()) return block("이름을 입력해 주세요");

        int syllables = 0, latin = 0, digits = 0, jamo = 0, emoji = 0, others = 0;
        for (int i = 0; i < s.length(); ) {
            int cp = s.codePointAt(i);
            i += Character.charCount(cp);
            if (cp >= 0xAC00 && cp <= 0xD7A3) syllables++;                       // 가~힣
            else if ((cp >= 0x3131 && cp <= 0x318E) || (cp >= 0x1100 && cp <= 0x11FF)) jamo++;   // ㄱ~ㅣ
            else if (Character.isLetter(cp)) latin++;                             // 영어·한자 등 글자
            else if (Character.isDigit(cp)) digits++;
            else if (isEmoji(cp)) emoji++;
            else if (!Character.isWhitespace(cp)) others++;
        }

        // ---- 즉시 차단: 글자(완성형 한글·영어 등)가 하나도 없음 ----
        if (syllables == 0 && latin == 0) {
            if (jamo > 0) return block("'ㅋㅋ', 'ㅇㅇ'처럼 자음·모음만으로는 이름을 확인할 수 없어요. 실명을 입력해 주세요");
            if (digits > 0 && emoji == 0 && others == 0) return block("숫자만으로는 이름을 확인할 수 없어요. 실명을 입력해 주세요");
            if (emoji > 0) return block("이모지만으로는 이름을 확인할 수 없어요. 실명을 입력해 주세요");
            return block("특수문자만으로는 이름을 확인할 수 없어요. 실명을 입력해 주세요");
        }

        // ---- 순수 한글 이름 (가운데 띄어쓰기는 무시: "김 민수" → "김민수") ----
        String compact = s.replace(" ", "");
        if (compact.matches("[가-힣]+")) {
            int len = compact.length();
            if (len == 1) return block("한 글자로는 이름을 확인할 수 없어요. 성과 이름을 함께 입력해 주세요");
            if (len >= 6 && !containsAny(compact, GROUP_HINTS)) {
                return block("이름이 너무 길어요 (6글자 이상). 실명을 입력해 주세요");
            }
            if (len <= 4 && SURNAMES.contains(compact.charAt(0)) && !containsAny(compact, NICK_HINTS)) {
                return new Result(Verdict.PASS, "한국인 성씨로 시작하는 2~4글자 이름이에요");
            }
        }
        return new Result(Verdict.AMBIGUOUS, "규칙만으로는 판단하기 어려워요");
    }

    /** 앞뒤 공백 제거, 여러 칸 공백 → 한 칸, 유니코드 정규화(NFC) */
    public static String normalize(String raw) {
        if (raw == null) return "";
        return Normalizer.normalize(raw, Normalizer.Form.NFC).trim().replaceAll("\\s+", " ");
    }

    private static boolean isEmoji(int cp) {
        return (cp >= 0x1F000 && cp <= 0x1FAFF)    // 이모지·그림 기호
            || (cp >= 0x2600 && cp <= 0x27BF)      // ☀ ❤ ✨ 등
            || (cp >= 0x2B00 && cp <= 0x2BFF)      // ⭐ 등
            || cp == 0xFE0F || cp == 0x200D        // 이모지 모양 선택자·연결자
            || (cp >= 0x1F1E6 && cp <= 0x1F1FF);   // 국기
    }

    private static boolean containsAny(String s, List<String> words) {
        for (String w : words) if (s.contains(w)) return true;
        return false;
    }

    private static Result block(String reason) {
        return new Result(Verdict.BLOCK, reason);
    }

    private static Set<Character> toSet(String chars) {
        Set<Character> set = new java.util.HashSet<>();
        for (char c : chars.toCharArray()) set.add(c);
        return Set.copyOf(set);
    }
}
