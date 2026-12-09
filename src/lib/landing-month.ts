import { pickCurrentTerm, type TermRow } from "./term-window";
import { shiftYm, type YM } from "./timetable-month";

/**
 * **랜딩 시간표(신규생 안내)가 보여 줄 달** (2026-12-10 Alan — "오늘부터 1월 방학등록이야. 신규생안내는 1월달로 해줘").
 *
 * - 기준은 지금 기수(`pickCurrentTerm` — 달력의 1일~말일로 정하지 않는다). 기수가 하나도 없으면 오늘이 든 달.
 * - **그다음 달 반이 '모집 중'이면 그다음 달**을 보여 준다 — 반 편성의 반 상태 '모집 중' 은 원래 "공개 시간표에 노출" 이라는 뜻이다
 *   (반 하나씩 만들기 · 일괄 개설의 상태 칸). 평달은 강사가 다음 달 달력을 저장하면 반이 저절로 모집 중으로 열리고,
 *   방학달(1 · 2 · 7 · 8월)은 강사가 새 반 개설에서 열 때 바뀐다. 다음 달 반이 아직 없거나 준비 중이면 지금 기수의 달.
 * - 무엇을 보여 줄지(그 달 시간표가 없으면 앞선 달 · 기본 줄)는 그대로 `Schedule` 이 정한다.
 */
export function landingTerms<T extends TermRow>(terms: readonly T[], today: string): { current: YM; next: T | null } {
  const cur = pickCurrentTerm(terms, today);
  const current = cur ? { y: cur.year, m: cur.month } : { y: Number(today.slice(0, 4)), m: Number(today.slice(5, 7)) };
  const n = shiftYm(current, 1);
  return { current, next: terms.find((t) => t.year === n.y && t.month === n.m) ?? null };
}

/** 보여 줄 달 — 다음 달 반이 모집 중이면 다음 달 */
export function landingMonth(current: YM, next: { year: number; month: number } | null, nextRecruiting: boolean): { ym: YM; recruiting: boolean } {
  return next && nextRecruiting ? { ym: { y: next.year, m: next.month }, recruiting: true } : { ym: current, recruiting: false };
}
