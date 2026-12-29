import { monthsAhead } from "./verify-decision";
import { receiptMonthOf } from "./final-assignment";

/**
 * 동시등록 학생이 **그다음 달 수강증만** 올렸을 때 앞 달 수강증을 올려 달라고 안내한다 (2026-12-29 Alan —
 * "동시등록을 한 학생들은 2월달 수강증을 올릴 수가 있는데 2월달 수강증을 올리게 되면 1월달 수강증을 올려주세요라는 안내 메시지가 나오면 좋겠어").
 *
 * 2월 수강증은 거절하지 않고 예전처럼 받아 둔다(`upcoming`) — 2월 반이 열리면 저절로 배정돼 2월에 다시 올리지 않아도 된다.
 * 다만 그것만 올리고 끝내면 1월 반이 없어 1월 수업 권한이 생기지 않으니, **1월 배정도 확인 중인 1월 수강증도 없을 때** 1월 수강증을 올려 달라고 한다.
 */

/** 받아 둔 수강증 달의 바로 앞 달 — 그 앞 달이 아직 오지 않은 달(다음 달)일 때만. 다음 달 수강증이면 앞 달은 이번 달이라 묻지 않는다 */
export function prevMonthToAsk(heldMonth: number, today: string): number | null {
  if (monthsAhead(heldMonth, today) < 2) return null;
  return heldMonth === 1 ? 12 : heldMonth - 1;
}

type EnrollRow = { section: { term: { month: number } | null } | null; order: { status: string } | null };
type PendingRow = { parsed: unknown; candidates: unknown };

/** 그 달 배정(예비 · 수강 중)이나 확인 중인 그 달 수강증이 있나 — 있으면 안내하지 않는다 */
export function hasMonth(month: number, enrollments: readonly EnrollRow[], pending: readonly PendingRow[]): boolean {
  const enrolled = enrollments.some(
    (e) => e.section?.term?.month === month && (e.order?.status === "active" || e.order?.status === "preliminary"),
  );
  return enrolled || pending.some((v) => receiptMonthOf(v.parsed, v.candidates) === month);
}
