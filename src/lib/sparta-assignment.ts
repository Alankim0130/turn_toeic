import { parseTimeBlock } from "./time-blocks";
import { isSpartaProgram, VACATION_MONTHS, vacationSpartaName } from "./timetable";
import { TRACK_LABEL } from "./utils";

/**
 * 속성반 배정이 틀리게 들어가지 않게 — 승인 · 반 배정에서 막는 규칙 (2026-12-30 Alan — 틀리게 들어갈 수 있는 경우 셋을 보고 "잘못들어가면 안되잖아").
 *
 * 겪은 것 (1월 운영 자료): 수강증 `750 목표 실전속성 (650+850)` 학생이 이름이 같은 750 실전속성(750반 + 850반) 반에 붙어 교재주문에 750 책이 들어갔고,
 * 속성반 수강증을 승인하면서 속성반 대신(또는 속성반과 함께) 그 반이 품는 시간 반을 하나씩 골라 학생명단이 어지럽고 책이 열 권까지 나올 수 있었다.
 * 교재 · 불라방 · 숙제는 **배정된 반**에서 나온다 — 배정이 틀리면 전부 틀린다.
 *
 * 두 가지를 본다. 순수 함수라 테스트로 굳힌다 (`sparta-assignment.test.ts`).
 *  1. `spartaOverlapError` — **속성반과 같은 트랙 · 겹치는 시간의 다른 반은 함께 배정하지 않는다.** 속성반이 품는 시간은 저절로 열리고(DB `section_includes`),
 *     겹치는 다른 레벨 반은 같은 시간에 두 교실에 있는 것이라 있을 수 없다. 수강증이 없어도 보는 구조 규칙이다.
 *  2. `receiptClassError` — **속성반 수강증은 그 수강증의 속성반 한 반에만.** 수강증이 말하는 반 = 괄호 짝(`650+850` · `750+850` · 합반 `650+750`)이 먼저,
 *     못 읽었으면 목표 숫자(방학달은 쌤들이 부르는 이름의 숫자 — `750 목표` = `750 스파르타` = 650반 + 850반, 평달은 강좌 레벨). 주5일 수강증은 두 트랙 다.
 *     판독이 틀렸을 수 있어 스태프가 수강증을 직접 보고 넘길 수 있다(승인 화면의 확인 체크) — 1번은 넘기지 못한다.
 * 강사 · 관리자 계정은 시험하려고 여러 반에 함께 배정하므로 부르는 쪽이 이 검사를 건너뛴다.
 */

export type PickedSection = {
  id: number;
  term_id: number | null;
  track: string;
  time_block: string | null;
  term?: { month: number } | null;
  course: { id?: number | null; name?: string | null; program?: string | null; target_score?: number | null } | null;
};

/** 수강증에서 읽은 값 중 반을 가리는 것 (`parseReceipt` · 남겨 둔 판독 결과) */
export type ReceiptClass = {
  program?: string | null;
  level?: number | null;
  levels?: readonly number[] | null;
  spartaPair?: number | null;
  comboChain?: boolean | null;
  weekly?: number | null;
};

const overlaps = (a: string | null, b: string | null) => {
  const x = parseTimeBlock(a);
  const y = parseTimeBlock(b);
  return !!x && !!y && x.start < y.end && y.start < x.end;
};

/** 반 이름 — 방학달 속성반은 쌤들이 부르는 이름, 그 밖에는 강좌 이름 */
const nameOf = (s: PickedSection) => vacationSpartaName(s.course, s.term?.month) ?? s.course?.name ?? "반";
const label = (s: PickedSection) => [nameOf(s), TRACK_LABEL[s.track] ?? s.track, s.time_block].filter(Boolean).join(" ");

/**
 * 속성반과 같은 달 · 같은 트랙 · 겹치는 시간의 다른 반이 함께 있으면 까닭 문장, 없으면 null.
 * `sections` = 한 학생이 그 달에 갖게 될 반 전부 (승인은 고른 반, 반 배정은 고른 반 + 이미 배정된 반)
 */
export function spartaOverlapError(sections: readonly PickedSection[]): string | null {
  for (const p of sections) {
    if (!isSpartaProgram(p.course?.program)) continue;
    const other = sections.find((q) => q.id !== p.id && q.term_id === p.term_id && q.track === p.track && overlaps(p.time_block, q.time_block));
    if (other) {
      return `${label(p)} 반과 시간이 겹치는 ${label(other)} 반이 함께 있어요. 속성반 학생은 속성반 한 반에만 배정해요 — 함께 듣는 시간은 저절로 열려요.`;
    }
  }
  return null;
}

/**
 * **품는 반과 그 반이 품는 반**(묶음 반 + 그 안의 시간 반 · 속성반 + 품는 시간 반 · 2주완성 + 850 반)이 함께 있으면 까닭 문장, 없으면 null (2026-12-31).
 *
 * 1월 운영 자료로 현장 학생의 출석을 돌려 보다 찾았다 — `750 12:30~14:40` 묶음 반 수강증을 승인하면서 묶음 반과 그 안의 12:30 · 13:40 시간 반을 함께 골라
 * 한 학생이 하루에 반이 셋이었다. 품는 시간은 저절로 열려(권한 · 교재 · 명단은 같다) 겉으로는 안 보이는데, **출석은 직접 배정된 반마다 도장이 하나**라
 * (`private.attendance_sessions`) 하루에 세 번 찍어야 하고 안 찍은 두 반이 결석으로 쌓인다 (출석 요약의 수업 수도 세 배).
 * 품는 관계는 DB 가 준 것(`term_section_includes`)을 받는다 — 여기서 시간으로 다시 계산하지 않는다 (도메인 규칙 1 "반 권한").
 * `sections` = 한 학생이 그 달에 갖게 될 반 전부. 넘기는 길은 없다 — 함께 둘 까닭이 없는 배정이다.
 */
export function includedOverlapError(sections: readonly PickedSection[], includes: ReadonlyMap<number, readonly number[]>): string | null {
  for (const p of sections) {
    const inner = includes.get(p.id) ?? [];
    if (inner.length === 0) continue;
    const other = sections.find((q) => q.id !== p.id && inner.includes(q.id));
    if (other) {
      return `${label(p)} 반이 ${label(other)} 반을 품고 있어요. 품는 반 하나에만 배정해요 — 그 안의 시간은 저절로 열리고, 함께 배정하면 출석을 반마다 따로 찍어야 해요.`;
    }
  }
  return null;
}

/** 수강증이 속성반 수강증인가 */
export const isSpartaReceipt = (r: ReceiptClass | null | undefined): boolean => !!r && (isSpartaProgram(r.program) || !!r.comboChain || r.spartaPair != null);

/** 수강증이 말하는 속성반과 고른 속성반이 같은가. 모르면(목표 숫자를 못 읽음 등) null */
function courseMatches(r: ReceiptClass, s: PickedSection): boolean | null {
  const program = s.course?.program;
  const target = s.course?.target_score ?? null;
  if (r.comboChain || r.program === "combo") return program === "combo";
  if (r.spartaPair != null) return program === "sparta" && target === r.spartaPair;
  const level = r.levels && r.levels.length > 1 ? null : (r.level ?? null);
  if (level == null) return null;
  const month = s.term?.month ?? null;
  // 방학달은 쌤들이 부르는 이름의 숫자가 곧 수강증의 목표 숫자다 (`vacationSpartaName`) — 합반 650 · 650반+850반 750 · 750반+850반 850
  if (month != null && VACATION_MONTHS.includes(month)) return vacationSpartaName(s.course, month) === `${level} 스파르타`;
  return program === "sparta" && target === level;
}

const receiptName = (r: ReceiptClass): string =>
  r.comboChain || r.program === "combo"
    ? "650+750 (650 스파르타)"
    : r.spartaPair != null
      ? `${r.spartaPair}+850`
      : r.level != null
        ? `${r.level} 목표 속성반`
        : "속성반";

/**
 * 수강증과 고른 반이 어긋나면 까닭 문장, 맞으면 null (위 2번 규칙).
 * 수강증을 읽지 못했으면(`receipt` 없음) 보지 않는다 — 근거 없이 막지 않는다
 */
export function receiptClassError(receipt: ReceiptClass | null | undefined, picked: readonly PickedSection[]): string | null {
  if (!receipt || picked.length === 0) return null;
  const sparta = picked.filter((s) => isSpartaProgram(s.course?.program));

  if (!isSpartaReceipt(receipt)) {
    return sparta.length > 0 ? `속성반 수강증으로 읽히지 않았는데 ${label(sparta[0])} 반을 골랐어요. 수강증의 과정을 확인해 주세요.` : null;
  }
  if (sparta.length === 0) {
    return `${receiptName(receipt)} 수강증이에요 — 시간 반을 하나씩 고르지 말고 속성반 반을 골라 주세요 (함께 듣는 시간은 저절로 열려요). 목록에 없으면 새 반 개설에서 먼저 열어 주세요.`;
  }
  if (sparta.length !== picked.length || new Set(sparta.map((s) => `${s.course?.id ?? s.course?.name}|${s.time_block}`)).size > 1) {
    return "속성반 수강증은 속성반 한 반에만 배정해요 — 다른 반은 체크를 풀어 주세요.";
  }
  const wrong = sparta.find((s) => courseMatches(receipt, s) === false);
  if (wrong) return `수강증은 ${receiptName(receipt)}인데 ${label(wrong)} 반을 골랐어요. 수강증의 괄호 짝 · 목표 숫자와 같은 속성반을 골라 주세요.`;

  const tracks = new Set(sparta.map((s) => s.track));
  if (receipt.weekly === 5 && !(tracks.has("mwf") && tracks.has("ttf"))) return "주5일 수강증이에요 — 월수금 · 화목금 두 반을 다 골라 주세요 ([주5일] 버튼).";
  if (receipt.weekly === 3 && tracks.size > 1) return "주3일 수강증이에요 — 월수금 · 화목금 중 수강증에 적힌 쪽만 골라 주세요.";
  return null;
}
