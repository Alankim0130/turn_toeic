import { periodKey, receiptCourseMonth, type ParsedReceipt } from "./receipt";
import { termKeyOf, type EnrollSection } from "./enroll-options";

/**
 * 수강증 판독 결과 → 배정할 반 (2026-09-18 Alan: "반을 찾아서 자동승인까지 가줘야 해").
 *
 * 가중합 점수를 매기지 않는다. 수강증 표기(CLAUDE.md "수강증 표기 규칙")가 방식·트랙·레벨·과정·시간을 **글자로** 정하므로
 * 열린 반을 **키로 거른다** — 레벨 = `courses.target_score`, 과정 = `courses.program`, 시간 = `time_block` 문자열 정확 일치,
 * 트랙 = 주3일은 적힌 트랙 하나 · 주5일은 같은 (기수·강좌·시간대)의 월수금 + 화목금 둘.
 *
 * **딱 맞는 반이 정확히 그 수만큼 남을 때만 `match`** 다 (주3일 1개 · 주5일 2개). 둘 이상 남거나 하나도 없으면
 * 스태프 검토로 넘긴다 — 애매한데 골라 넣으면 오배정이고, 오배정은 학생이 남의 반 다시보기를 보게 한다.
 *
 * 수강월은 (1) 배지 `NN월 과정` → (2) 수강요일 줄의 개강일 달 `[4주-09/04]` → (3) 열린 기수가 하나뿐이면 그것, 순서로 정한다.
 * **(3) 으로 고른 것은 짐작이라 자동 승인하지 않는다** (2026-10-22, `monthUnclear`) — 다음 달 수강증은 그 달 반이 열리기 전에 먼저 오므로
 * (받아 두기 — `decideVerification` 의 `upcoming`), 이번 달 반만 열린 동안 몇 월인지 못 읽은 11월 수강증이 10월 반에 그대로 붙었다.
 * **캡처 시각(`현재시간`)으로는 달을 고르지 않는다** (2026-09-22) — 9월 25일에 캡처한 10월 수강증이 배지를 못 읽으면
 * 9월 반에 자동 배정됐다 (재현). 수강월을 읽었는데 **그 달 반이 없으면 다른 달로 넘어가지 않는다** — 예전에는 날짜로 내려가
 * 10월 과정 수강증을 같은 시간대의 9월 반에 붙였다.
 *
 * 레벨이 흔들리면 대조하지 않는다 — 과정명(`중급속성` = 650)과 숫자가 다르거나, 점수보장반 수강증에 레벨 숫자가 여럿이면
 * 앞의 숫자를 골라 **다른 레벨 반에 자동 배정**할 수 있다 (스파르타는 두 레벨을 함께 들어 숫자가 여럿일 수 있어 뺀다).
 *
 * **속성반은 괄호 짝이 먼저다** (2026-12-30 — 쌤들 "750 스파르타는 650 4권 + 850 2권 · 850 스파르타는 750 4권 + 850 2권").
 * 방학달 수강증은 과정 이름이 평달과 다르다: 1월 `750 목표 · 실전속성 · 프리미어반 (650+850)` 은 **650반 + 850반**을 듣는다.
 * 이름(실전속성 = 750)으로 맞추면 사이트의 750 실전속성(750+850) 반에 붙어 교재주문에 750 책이 들어갔다. 수강요일 줄의 짝
 * `(650+850)` · `(750+850)` 이 읽히면(`spartaPair`) **앞 숫자 = 강좌 레벨**(`courses.target_score`)로 반을 찾고 목표 숫자 · 과정 이름은 보지 않는다.
 * 짝을 못 읽은 속성반 수강증은 평달이면 예전처럼 목표 숫자로 맞추고, **그 달에 합반(650+750)이 열려 속성반이 셋이면** 사람이 본다 —
 * 그 달은 이름으로는 반을 가릴 수 없다.
 * 화면·엔진·DB 가 없는 순수 함수라 테스트로 굳힌다.
 */

export type MatchInput = Pick<ParsedReceipt, "level" | "levels" | "courseLevel" | "program" | "weekly" | "tracks" | "time" | "courseMonth" | "startMonth"> &
  Partial<Pick<ParsedReceipt, "weeks" | "comboChain" | "spartaPair">>;

export type MatchResult =
  | {
      kind: "match";
      sectionIds: number[];
      term: string;
      /**
       * 한 달 수강증인데 기간 숫자 `[4주-` 를 또렷이 못 읽었고, 같은 레벨 · 시간에 **2주완성도 열린다** (2026-10-05, `twoWeekSpots`).
       * 두 수강증은 그 숫자 하나로만 갈린다 — 찾은 한 달 반은 승인 화면에 골라 두되 자동 승인하지 않는다 (`period_unclear`)
       */
      periodUnclear?: true;
      /**
       * 수강월(배지 · 개강일)을 못 읽었는데 열린 기수가 하나뿐이라 그 달 반을 골랐다 (2026-10-22). 다음 달 수강증은 그 달 반이 열리기 전에 먼저 오고
       * (11월 등록은 10월 셋째 주부터), 그동안 열린 반은 이번 달뿐이라 **11월 수강증이 10월 반에 자동 배정**될 수 있었다 —
       * 찾은 반은 승인 화면에 골라 두되 자동 승인하지 않는다 (`month_unclear`). 받아 둔 수강증을 다시 맞출 때는 달을 못박아 넘기므로 붙지 않는다
       */
      monthUnclear?: true;
    }
  | { kind: "none" | "ambiguous"; reason: string };

/** 시간표의 2주완성 줄 (`timetable_slots` — program twoweek, 달 줄 · 기본 줄) */
export type TwoWeekSlot = { level: number; start_time: string; end_time: string };

/**
 * 2주완성이 열리는 `레벨|시간` (2026-10-05) — **열린 2주완성 반**과 **시간표의 2주완성 줄**을 합친다.
 * 이 자리의 수강증은 한 달 과정과 기간 숫자 하나(`[4주-` ↔ `[2주-`)로만 갈려서, 그 숫자까지 읽혀야 판독을 멈추고(`readEnoughFor`)
 * 끝내 못 읽은 한 달 수강증은 자동 승인하지 않는다(`periodUnclear`).
 * - **시간표도 보는 까닭**: 그 달 2주완성 반을 아직 안 열었어도 수강증은 먼저 온다 — 반만 보면 그 사이 숫자를 못 읽은 2주완성 수강증이
 *   한 달 반에 그대로 자동 배정된다 (받아 둔 다음 달 수강증도 한 달 반이 먼저 열리면 그 반에 붙는다).
 * - **기수는 보지 않는다**: 읽기 전에는 수강월을 모른다. 조금 넓게 잡을 뿐이다 — 숫자를 또렷이 읽은 수강증은 그대로 자동 승인된다.
 */
export function twoWeekSpots(sections: readonly EnrollSection[], timetable: readonly TwoWeekSlot[] = []): Set<string> {
  const out = new Set<string>();
  for (const s of sections) {
    if (s.course?.program === "twoweek" && s.course.target_score != null && s.time_block) out.add(periodKey(s.course.target_score, s.time_block));
  }
  for (const r of timetable) out.add(periodKey(r.level, `${r.start_time.slice(0, 5)}~${r.end_time.slice(0, 5)}`));
  return out;
}

/**
 * 열린 반에 합반(650+750 속성반)이 있나 (2026-12-30) — 합반이 열리는 달(방학달)은 속성반이 셋이고 과정 이름이 평달과 달라,
 * 속성반 수강증의 괄호 짝(`650+850` · `750+850`)까지 읽어야 반이 갈린다 (`readEnoughFor` 의 `spartaPair`). 달은 보지 않는다 — 읽기 전에는 수강월을 모른다
 */
export const hasComboSection = (sections: readonly EnrollSection[]): boolean => sections.some((s) => s.course?.program === "combo");

/** 스태프 화면용 대조 기록 — 같은 레벨 반마다 어느 키가 맞았는지 */
export type MatchLog = {
  section_id: number;
  term: string;
  track: string;
  time_block: string | null;
  program: string;
  match: { time: boolean; program: boolean; term: boolean; track: boolean };
};

const usable = (s: EnrollSection): s is EnrollSection & { time_block: string; term: { year: number; month: number }; course: NonNullable<EnrollSection["course"]> } =>
  !!s.course && !!s.time_block && !!s.term;

/**
 * 수강월 후보 기수 — 수강월(배지 → 개강일 달)을 읽었으면 **그 달만**, 못 읽었으면 전부(하나뿐이면 그것이 답이다).
 * 캡처 시각으로 고르지 않는다 (위 설명).
 */
export function pickTerms(parsed: Pick<MatchInput, "courseMonth" | "startMonth">, terms: readonly string[]): string[] {
  const uniq = [...new Set(terms)];
  const month = receiptCourseMonth(parsed);
  return month == null ? uniq : uniq.filter((k) => Number(k.split("-")[1]) === month);
}

/**
 * `twoWeekSpots` — 2주완성이 열리는 자리 (`twoWeekSpots(반, 시간표)`). 주지 않으면 열린 반에서만 센다.
 */
export function matchSections(
  parsed: MatchInput,
  sections: readonly EnrollSection[],
  opts: { twoWeekSpots?: ReadonlySet<string> } = {},
): { result: MatchResult; log: MatchLog[] } {
  const all = sections.filter(usable);

  if (parsed.level == null) return { result: { kind: "none", reason: "레벨을 읽지 못했어요" }, log: [] };
  if (!parsed.time) return { result: { kind: "none", reason: "수업 시간을 읽지 못했어요" }, log: [] };
  if (!parsed.weekly || parsed.tracks.length === 0) return { result: { kind: "none", reason: "주3일/주5일을 읽지 못했어요" }, log: [] };

  // 속성반의 괄호 짝이 읽혔으면 그 앞 숫자가 반의 레벨이다 (위 설명) — 목표 숫자(1월 `750 목표` = 650+850)로 고르지 않는다
  const pairLevel = parsed.program === "sparta" ? (parsed.spartaPair ?? null) : null;
  const classLevel = pairLevel ?? parsed.level;
  const sameLevel = all.filter((s) => s.course.target_score === classLevel);
  const byKey = sameLevel.filter((s) => s.course.program === parsed.program && s.time_block === parsed.time!.timeBlock);

  const terms = pickTerms(parsed, byKey.map((s) => termKeyOf(s.term)));
  const wantTracks = parsed.weekly === 5 ? ["mwf", "ttf"] : [parsed.tracks[0]];

  const log: MatchLog[] = sameLevel.map((s) => ({
    section_id: s.id,
    term: termKeyOf(s.term),
    track: s.track,
    time_block: s.time_block,
    program: s.course.program,
    match: {
      time: s.time_block === parsed.time!.timeBlock,
      program: s.course.program === parsed.program,
      term: terms.includes(termKeyOf(s.term)),
      track: wantTracks.includes(s.track),
    },
  }));

  // 레벨이 흔들리면 대조를 멈춘다 — 앞의 숫자를 골라 다른 레벨 반에 넣지 않는다 (괄호 짝이 읽힌 속성반은 짝이 레벨을 정해 이 둘을 보지 않는다)
  if (pairLevel == null && parsed.courseLevel != null && parsed.courseLevel !== parsed.level) {
    return { result: { kind: "ambiguous", reason: `과정명의 레벨(${parsed.courseLevel})과 레벨 숫자(${parsed.level})가 달라요` }, log };
  }
  if (parsed.program === "score" && parsed.levels.length > 1) {
    return { result: { kind: "ambiguous", reason: `레벨 숫자가 여러 개 읽혔어요 (${parsed.levels.join(", ")})` }, log };
  }
  // 속성반 수강증에 **650 과 750 이 함께** 있으면 합반 속성반(650+750, `combo`)일 수 있다 — 앞 숫자로 650 중급속성 반에 넣지 않고 사람이 본다
  // (2026-12-08 1월 등록 준비 점검 — 합반 실물 수강증을 아직 못 봐 자동 대조에 넣지 않았다, `d1-section-access.md` 합반 속성반).
  // 다른 짝(650 + 850 처럼 겹치는 반을 함께 듣는 속성반)은 예전처럼 막지 않는다
  // 레벨 칸이 하나만 읽혀도 원문에 `650+750` 이 있으면 같다 (2026-12-11 1월 등록 점검 — `650+750 목표` 는 750 만, 과정명 줄의 650+750 은 칸에 밀려 안 읽혔다)
  // 2026-12-29 — 실물 합반 수강증(`프리미어반 (650+750)`)을 받아 `650+750` 표기는 합반(program combo)으로 읽고 **합반 반에 대조한다**.
  // 표기 없이 스파르타 수강증에 650 · 750 이 함께 읽힌 것만 여전히 사람이 본다 (합반을 잘못 읽었을 수 있다)
  if (pairLevel == null && parsed.program === "sparta" && parsed.levels.includes(650) && parsed.levels.includes(750)) {
    return { result: { kind: "ambiguous", reason: `속성반 수강증에 650 · 750 이 함께 있어요 — 650+750 합반이면 합반 반을 골라 주세요` }, log };
  }

  if (byKey.length === 0) {
    const programName = parsed.program === "sparta" ? "프리미어반" : parsed.program === "combo" ? "합반 속성반" : parsed.program === "twoweek" ? "2주완성" : "";
    const levelName = pairLevel != null ? `${pairLevel}+850` : `${parsed.level}`;
    return { result: { kind: "none", reason: `${levelName} ${programName} ${parsed.time.timeBlock} 에 열린 반이 없어요`.replace(/\s+/g, " ") }, log };
  }
  if (terms.length === 0) {
    // 수강월은 읽었는데 그 달에 이 시간대 반이 없다 — 다른 달 반에 붙이지 않는다
    return { result: { kind: "none", reason: `${receiptCourseMonth(parsed)}월 ${parsed.time.timeBlock} 반이 아직 없어요` }, log };
  }
  if (terms.length !== 1) {
    return { result: { kind: "ambiguous", reason: `수강월을 읽지 못해 어느 달인지 가릴 수 없어요 (${terms.join(", ")})` }, log };
  }

  // 짝을 못 읽은 속성반 수강증 — 그 달에 합반(650+750)이 열려 속성반이 셋이면 이름으로 반을 가릴 수 없다 (2026-12-30).
  // 그 달은 `750 목표 실전속성` 이 650+850 이고 `850 목표` 가 750+850 이라, 목표 숫자로 고르면 다른 레벨 반에 붙는다 — 사람이 본다
  if (parsed.program === "sparta" && pairLevel == null && all.some((s) => termKeyOf(s.term) === terms[0] && s.course.program === "combo")) {
    return {
      result: {
        kind: "ambiguous",
        reason: "이 달은 속성반이 셋이라 과정 이름으로 반을 가릴 수 없어요 — 수강증의 괄호 짝(650+850 · 750+850)을 못 읽었어요. 짝에 맞는 반을 골라 주세요",
      },
      log,
    };
  }

  const inTerm = byKey.filter((s) => termKeyOf(s.term) === terms[0]);
  const picked: number[] = [];
  for (const track of wantTracks) {
    const hit = inTerm.filter((s) => s.track === track);
    if (hit.length !== 1) {
      return {
        result: {
          kind: hit.length === 0 ? "none" : "ambiguous",
          reason: hit.length === 0 ? `${terms[0]} ${track === "mwf" ? "월수금" : "화목금"} 반이 없어요` : `${track === "mwf" ? "월수금" : "화목금"} 반이 여러 개예요`,
        },
        log,
      };
    }
    picked.push(hit[0].id);
  }

  // 한 달 수강증과 2주완성 수강증은 기간 숫자 하나로만 갈린다 (2026-10-05 Alan "2주 라는 글자가 있을거야. 지금은 4주") —
  // 그 숫자(`[4주-`)를 또렷이 못 읽었는데 같은 레벨 · 시간에 2주완성이 열리면 사람이 본다 (찾은 한 달 반은 승인 화면에 골라 둔다)
  const spots = opts.twoWeekSpots ?? twoWeekSpots(sections);
  const periodUnclear = parsed.program === "score" && parsed.weeks !== 4 && spots.has(periodKey(parsed.level, parsed.time.timeBlock));
  // 수강월을 못 읽어 열린 기수 하나로 고른 것 — 다음 달 수강증일 수 있어 사람이 본다 (2026-10-22, 위 `monthUnclear`)
  const monthUnclear = receiptCourseMonth(parsed) == null;
  return {
    result: {
      kind: "match",
      sectionIds: picked,
      term: terms[0],
      ...(periodUnclear ? { periodUnclear: true as const } : {}),
      ...(monthUnclear ? { monthUnclear: true as const } : {}),
    },
    log,
  };
}
