import type { EnrollSection } from "./enroll-options";
import type { MatchInput } from "./match-sections";
import type { ParsedReceipt } from "./receipt";

/**
 * 받아 둔 예비 접수(다음 달 수강증 — `decideVerification` 의 `upcoming`)를 **다시 맞출 때가 됐나** (2026-09-22).
 * 순수 함수라 테스트로 굳힌다 (`held-receipt.test.ts`). DB 를 만지는 쪽은 `rematch-held.ts`.
 */

/** `enrollment_verifications.parsed` 에 남긴 판독 결과 (actions.ts 의 `parsedSummary`). 예전 기록은 칸이 빠져 있을 수 있다 */
export type StoredParsed = Partial<
  Pick<
    ParsedReceipt,
    | "gates"
    | "mode"
    | "modeEvidence"
    | "card"
    | "brandExact"
    | "weekly"
    | "tracks"
    | "levels"
    | "level"
    | "courseLevel"
    | "comboChain"
    | "spartaPair"
    | "program"
    | "weeks"
    | "time"
    | "courseMonth"
    | "startMonth"
    | "capturedOn"
    | "capturedAt"
  >
> & { nameMatches?: boolean | null };

/**
 * 그 달 · **이 수강증 레벨**의 반이 열렸나. 한 달의 반을 레벨마다 나눠 여는 날(650 부터 열고 750 은 나중에)이 있어,
 * 그 달 반이 하나라도 열렸다고 곧장 맞추면 750 수강증이 "맞는 반 없음" 으로 스태프에게 떨어진다 — 그래서 레벨 반을 기다린다.
 * 레벨을 못 읽은 수강증은 어차피 자동으로 맞출 수 없으니 그 달 반이 하나라도 열리면 스태프에게 넘긴다.
 */
export function heldReady(month: number, parsed: StoredParsed, sections: readonly EnrollSection[]): boolean {
  const inMonth = sections.filter((s) => s.term?.month === month);
  if (parsed.level == null) return inMonth.length > 0;
  // 합반 속성반(650+750) 수강증 — 650 '스파르타' 반을 기다리면 합반만 여는 달에는 영영 기다린다 (2026-12-11 점검).
  // 2026-12-29 부터 합반 반에 대조하므로 그 달 **합반 반**이 열리면 다시 맞춘다 (예전 기록은 program 이 sparta 로 남아 있다)
  if (parsed.comboChain) return inMonth.some((s) => s.course?.program === "combo");
  // 괄호 짝이 읽힌 속성반 수강증은 짝의 앞 숫자가 반의 레벨이다 (2026-12-30 — `matchSections`). 1월 `750 목표 (650+850)` 은 650 속성반을 기다린다
  const level = parsed.program === "sparta" && parsed.spartaPair != null ? parsed.spartaPair : parsed.level;
  return inMonth.some((s) => s.course?.target_score === level && s.course?.program === (parsed.program ?? "score"));
}

/** 남겨 둔 판독 결과 → 반 대조 입력. 빠진 칸은 "못 읽음" 으로 채운다 (대조가 알아서 멈춘다) */
export function toMatchInput(parsed: StoredParsed): MatchInput {
  return {
    level: parsed.level ?? null,
    levels: parsed.levels ?? [],
    courseLevel: parsed.courseLevel ?? null,
    comboChain: parsed.comboChain ?? false,
    // 2026-12-30 전 기록에는 없다 — 비면 "못 읽음" 이라 합반이 열리는 달의 속성반 수강증은 사람이 본다
    spartaPair: parsed.spartaPair ?? null,
    // 2026-12-29 전에 읽은 합반 수강증은 program 이 sparta 로 남았다 — 표기가 있으면 합반으로 대조한다
    program: parsed.comboChain ? "combo" : (parsed.program ?? "score"),
    weekly: parsed.weekly ?? null,
    tracks: parsed.tracks ?? [],
    time: parsed.time ?? null,
    courseMonth: parsed.courseMonth ?? null,
    startMonth: parsed.startMonth ?? null,
    // 2026-10-05 전 기록에는 없다 — 비면 "못 읽음" 이라 같은 시간에 2주완성 반이 있으면 사람이 본다
    weeks: parsed.weeks ?? null,
  };
}

/**
 * 검토 대기 중인 자동 접수 중 **맞는 반이 없어서만** 멈춘 것 — 다른 자동 승인 조건(이름 · 카드 · 강의실 · 위조 신호 …)은 다 통과했다 (2026-12-22 Alan
 * "이거 자동으로 되도록 설정해줘" — 1월 650 월수금 12:30~14:40 불라방 수강증이 그 반이 열리기 전에 올라와 검토로 갔고, 반이 열려도 다시 맞추지 않았다).
 * 반이 열릴 때마다(`rematchHeldVerifications`) 이것들도 다시 맞춘다 — 받아 둔 것(`hold`)은 따로 다룬다. 수동 등업신청은 아니다(고른 반은 배정이 아니다)
 */
export function retryableNoMatch(row: { source?: string | null; candidates: unknown }): boolean {
  if (row.source !== "auto") return false;
  const c = row.candidates && typeof row.candidates === "object" && !Array.isArray(row.candidates) ? (row.candidates as Record<string, unknown>) : null;
  if (!c || heldMonthOfCandidates(c) != null) return false;
  const blockers = c.blockers;
  return Array.isArray(blockers) && blockers.length === 1 && blockers[0] === "no_match";
}

const heldMonthOfCandidates = (c: Record<string, unknown>) => (typeof c.hold === "number" ? c.hold : null);

