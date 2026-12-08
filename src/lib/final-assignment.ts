/**
 * **수동 승인은 그 달의 최종 배정이다** (2026-09-23 Alan — 반려된 등업신청을 `승인하고 등업하기` 로 올리려는데
 * "이미 같은 반에 배정된 수강생입니다" 가 떴다. "강사가 직접 등급을 지정한 경우 직접 지정한 등급으로 최종 등급으로 저장해주면 좋겠어").
 *
 * 그전에는 승인이 늘 **새 등록**을 만들어서, 학생이 이미 그 반에 있으면(스태프 배정 · 같은 수강증을 다시 올림) 반 하나에 한 사람 규칙에 걸려 멈췄다.
 * 이제 스태프가 승인 화면에서 **체크한 반이 그 달(기수) 이 학생의 배정 그대로** 된다:
 * - 이미 있던 배정 중 체크한 반 → 이 승인의 등록으로 **옮겨 온다** (수강 방식은 승인 화면에서 고른 값으로)
 * - 체크했는데 없던 반 → 새로 넣는다
 * - 같은 달 기존 배정인데 **승인 화면에 떠 있었고 체크를 뺀** 반 → 뺀다
 * - 승인 화면에 뜰 수 없던 반(닫힌 반 등)은 **건드리지 않는다** — 스태프가 볼 수 없던 것을 지우면 안 된다
 * - 다른 달의 배정은 건드리지 않는다
 * 승인 화면은 같은 달 기존 배정을 **미리 체크해 둔다** — 아무것도 안 건드리면 기존 배정이 그대로 남는다.
 *
 * **다른 수강증으로 승인된 반은 그 등록에 그대로 둔다** (2026-10-06 Alan — 한 학생이 RC단과를 두 개 등록했다). 단과를 둘 산 학생은 수강증이 두 장이고
 * 둘째를 승인할 때 첫째 반도 체크돼 있다(같은 달 기존 배정). 예전에는 그 반까지 새 등록으로 옮겨 와서 **첫째 수강증의 등록이 비어 지워지고**
 * 수강 방식도 둘째 수강증 것으로 바뀌었다 — 학생 관리 "올린 수강증" 에 첫째가 `배정 없음` 으로 보였다. 이제 체크된 그 반은 제자리 · 제 방식 그대로다.
 * 단 체크한 반이 **모두** 다른 수강증의 반이면(같은 수강증을 또 올림) 예전처럼 옮겨 온다 — 이 승인의 등록이 빈 채로 남으면 안 된다.
 * 체크를 뺀 반은 다른 수강증의 반이어도 뺀다 — 스태프가 정한 그 달의 최종 배정이다.
 *
 * **OCR 자동 승인 · 받아 둔 수강증 다시 맞추기에는 쓰지 않는다** — 기계는 기존 배정을 바꾸지 않고 검토로 넘긴다.
 */
export type ExistingEnrollment = {
  id: number;
  order_id: number;
  section_id: number;
  term_id: number;
  /** 다른 승인된 수강증의 등록에 든 배정 (2026-10-06) — 체크돼 있으면 옮기지 않고 그대로 둔다 */
  otherReceipt?: boolean;
};

export type AssignmentPlan = {
  /** 이 승인의 등록으로 옮겨 올 기존 배정 (enrollments.id) */
  absorb: ExistingEnrollment[];
  /** 새로 넣을 반 (class_sections.id) */
  insert: number[];
  /** 뺄 기존 배정 (enrollments.id) */
  remove: ExistingEnrollment[];
};

export function planManualApproval(input: {
  /** 체크한 반 — 한 달(기수)의 반이어야 한다 (`assignableError` 가 먼저 본다) */
  chosen: { id: number; term_id: number }[];
  /** 이 학생의 지금 배정 (모든 달) */
  existing: ExistingEnrollment[];
  /** 승인 화면에 뜰 수 있는 반 — 열려 있고 종강 전 (화면의 반 고르기와 같은 조건) */
  selectable: ReadonlySet<number>;
}): AssignmentPlan {
  const term = input.chosen[0]?.term_id;
  const chosen = new Set(input.chosen.map((s) => s.id));
  const sameTerm = input.existing.filter((e) => e.term_id === term);
  const have = new Set(sameTerm.map((e) => e.section_id));
  const kept = sameTerm.filter((e) => chosen.has(e.section_id));
  const insert = [...chosen].filter((id) => !have.has(id));
  // 다른 수강증의 반은 제자리에 둔다 — 단 이 승인에 남는 반이 하나도 없으면(같은 수강증을 또 올림) 예전처럼 옮겨 온다
  const own = kept.filter((e) => !e.otherReceipt);
  return {
    absorb: insert.length === 0 && own.length === 0 ? kept : own,
    insert,
    remove: sameTerm.filter((e) => !chosen.has(e.section_id) && input.selectable.has(e.section_id)),
  };
}

/**
 * 승인 화면에서 미리 체크해 둘 반 — 학생이 고른 반(수동 신청) · OCR 이 찾은 반에 **같은 달 기존 배정**을 더한다.
 * 기존 배정을 체크해 두어야 스태프가 아무것도 안 건드렸을 때 그 배정이 빠지지 않는다 (체크 = 최종 배정).
 * 고른 반이 없으면 지금(또는 곧) 수강 중인 달의 기존 배정만 체크한다. 화면에 뜨지 않는 반은 체크하지 않는다.
 */
export function preselectForApproval(input: {
  suggested: number[];
  existing: { section_id: number; term_id: number; closes_at: string; opens_at: string }[];
  selectable: { id: number; term_id: number; month?: number | null }[];
  today: string;
  /** 수강증의 달 (`receiptMonthOf`) — 알면 그 달 반만 체크한다. 그 달 반이 없으면 아무것도 체크하지 않는다 (2026-12-08) */
  receiptMonth?: number | null;
}): number[] {
  // 수강증의 달을 알면 다른 달 반은 고를 수 없다 — 1월 수강증을 열었을 때 지금 듣는 12월 반이 체크돼 있으면
  // 그대로 승인하는 순간 12월 배정이 1월 수강증으로 옮겨진다 (2026-12-08 1월 등록 준비 점검, Alan "현재달에 영향 … 절대로 안돼")
  const month = input.receiptMonth ?? null;
  const selectable = month == null ? input.selectable : input.selectable.filter((s) => s.month == null || s.month === month);
  const termOf = new Map(selectable.map((s) => [s.id, s.term_id]));
  const suggested = input.suggested.filter((id) => termOf.has(id));
  const alive = input.existing.filter((e) => e.closes_at >= input.today && termOf.has(e.section_id));
  // 어느 달인가: 제안이 있으면 그 달, 없으면 지금 수강 중인 달 → 곧 시작하는 달
  const term =
    (suggested.length > 0 ? termOf.get(suggested[0]) : undefined) ??
    [...alive].sort((a, b) => Number(b.opens_at <= input.today) - Number(a.opens_at <= input.today) || a.opens_at.localeCompare(b.opens_at))[0]?.term_id;
  if (term === undefined) return [];
  const fromExisting = alive.filter((e) => e.term_id === term).map((e) => e.section_id);
  return [...new Set([...suggested.filter((id) => termOf.get(id) === term), ...fromExisting])];
}

/**
 * 수강증의 달 — 받아 둔 달(`hold`) · 받아 뒀다 다시 맞춘 달(`heldFor`) · 배지(`NN월 과정`) · 개강일 달 순서. 모르면 null.
 * 승인 화면이 그 달 반만 체크하고(`preselectForApproval`), 승인이 다른 달 반을 막는다(`receiptMonthMismatch`).
 */
export function receiptMonthOf(parsed: unknown, candidates: unknown): number | null {
  const month = (v: unknown) => (typeof v === "number" && Number.isInteger(v) && v >= 1 && v <= 12 ? v : null);
  const c = candidates && typeof candidates === "object" ? (candidates as { hold?: unknown; heldFor?: unknown }) : {};
  const p = parsed && typeof parsed === "object" ? (parsed as { courseMonth?: unknown; startMonth?: unknown }) : {};
  return month(c.hold) ?? month(c.heldFor) ?? month(p.courseMonth) ?? month(p.startMonth);
}

/**
 * 고른 반이 수강증과 다른 달이면 막는 말 (같으면 null). **다음 달 수강증이 이번 달 배정을 바꾸면 안 된다** (2026-12-08 Alan —
 * "이번달에도 수업을 진행하고 있고, 학생들이 이용중이니깐"). 승인은 고른 반이 그 달의 최종 배정이라(`final`) 1월 수강증을 12월 반으로
 * 승인하면 지금 듣는 12월 배정이 그 수강증의 등록으로 옮겨지고 1월 배정은 생기지 않는다. 수강월을 잘못 읽었으면 반려하고 다시 받는다.
 */
export function receiptMonthMismatch(receiptMonth: number | null, sectionMonths: readonly (number | null | undefined)[]): string | null {
  if (receiptMonth == null) return null;
  const others = [...new Set(sectionMonths.filter((m): m is number => typeof m === "number" && m !== receiptMonth))];
  if (others.length === 0) return null;
  return `${receiptMonth}월 수강증이에요 — ${receiptMonth}월 반을 골라 주세요 (고른 반: ${others.map((m) => `${m}월`).join(" · ")}). ${receiptMonth}월 반이 아직 없으면 반을 연 뒤 승인해 주세요. 수강월을 잘못 읽은 수강증이면 반려하고 다시 올려 달라고 해 주세요.`;
}
