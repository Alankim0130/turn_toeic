import type { ParsedReceipt } from "./receipt";

/**
 * 수강증 **자동 승인** 조건 — 한곳에서 정한다 (2026-09-22).
 *
 * 수강증을 올린 그 자리(`submitVerification`)와, 다음 달 반이 열린 뒤 맡겨 둔 예비 접수를 다시 맞출 때
 * (`rematchHeldVerifications`) **같은 조건**을 본다. 두 곳에 조건을 베껴 두면 한쪽만 고쳐져 갈라진다
 * (firsttoeic 사고 7 "판독 로직을 두 벌로 두었더니 한쪽만 고쳐졌다").
 *
 * 하나라도 걸리면 자동 승인하지 않고 스태프 검토로 보낸다. **거절 사유가 아니다** — 진짜 학생도 걸릴 수 있다.
 * 긴급 스위치(`feature_flags.verification_auto`)는 여기 들지 않는다 — 수강증 한 장의 성질이 아니라 사이트 전체의 상태다.
 */

export type AutoApproveBlocker =
  /** 열린 반 중 딱 맞는 반을 못 찾았다 (`matchSections`) */
  | "no_match"
  /** 우리 센터 · 역전토익 게이트 (G1 · G2) */
  | "gate"
  /** `역전토익` 글자를 그대로 못 읽었다 — 한 글자 다른 과정·강사명만으로 게이트를 지난 것 (firsttoeic 사고 3) */
  | "brand_word"
  /** 수강증 카드의 칸 라벨이 다 보이지 않는다 — 카드 밖 글자(광고 배너)로 반을 정하지 않는다 (firsttoeic 사고 2) */
  | "card"
  /** `수강생` 칸 이름 ≠ 가입 실명 (G3) */
  | "name"
  /** (옛 기록용) 수강 방식을 강의실 칸에서 읽지 못했다 — 2026-12-29 에 이 조건을 뺐다 (Alan "강의실 조건은 빼줘"). 옛 기록의 까닭을 읽으려고 이름만 둔다 */
  | "mode"
  | "duplicate_image"
  | "stale_capture"
  | "same_capture"
  /**
   * (옛 기록용) 화면 색이 YBM 수강증 팔레트와 달랐다 — **2026-10-06 에 이 검사를 뺐다** (Alan "화면색상으로 위조를 잡아내는거는 안해도 괜찮을 것 같아").
   * 아이폰 넓은 색 공간 캡처의 진짜 수강증이 하루 7장 걸렸다. 더는 붙이지 않고 옛 기록의 까닭을 읽으려고 이름만 둔다
   */
  | "palette"
  /** 그 달 반에 이미 배정돼 있다 — 새로 넣으면 등록이 두 건. 반을 바꾼 수강증이면 바꿔 넣는다 (`class-change.ts`, 2026-10-06) */
  | "already_enrolled"
  /** 같은 캡처를 전에 사람이 판정했다 (firsttoeic 사고 5) */
  | "decided_before"
  /**
   * 한 달 수강증인데 기간 숫자 `[4주-` 를 또렷이 못 읽었고 같은 레벨 · 시간에 2주완성도 열린다 (2026-10-05, `MatchResult.periodUnclear` — 시간표 줄 · 열린 반).
   * 두 수강증은 그 숫자 하나로만 갈려서(Alan "2주 라는 글자가 있을거야. 지금은 4주"), 짐작으로 붙이면 앞 절반 학생이 한 달 반에 들어간다
   */
  | "period_unclear"
  /**
   * 몇 월 과정인지(배지 `NN월 과정` · 개강일 `[4주-MM/DD]`) 못 읽어 열린 달이 하나라 그 달 반을 골랐다 (2026-10-22, `MatchResult.monthUnclear`).
   * 다음 달 반을 열기 전에 다음 달 수강증이 먼저 오므로, 짐작으로 붙이면 11월 학생이 10월 반에 들어간다
   */
  | "month_unclear"
  /**
   * (옛 기록용) 2026-10-05 몇 시간 동안 2주완성 수강증을 모두 사람에게 보냈다 — 표기를 확인하기 전이었다.
   * 같은 날 Alan 이 표기(`[2주-…]`)를 알려 줘 더는 붙이지 않는다. 그때 남은 기록의 까닭을 읽으려고 이름만 둔다
   */
  | "two_week"
  /**
   * 수동 등업신청에서 학생이 고른 반이 수강증으로 찾은 반과 다르다 (2026-12-22 Alan "수동도 자동으로 되게 바꿔줘", `manualAutoApproveBlockers`).
   * 고른 반은 학생이 스스로 정한 것이라 수강증이 그 반을 가리킬 때만 자동으로 넣는다 — 다르면 강사가 둘을 맞대 본다
   */
  | "choice_differs";

export type AutoApproveFlags = {
  duplicateImage: boolean;
  staleCapture: boolean;
  sameCapture: boolean;
  alreadyEnrolled: readonly number[];
  decidedBefore: "approved" | "rejected" | null;
};

export type AutoApproveInput = {
  /** 저장해 둔 판독 결과에서도 부른다 — 예전 기록에 칸이 없으면 **막는 쪽**으로 읽는다 */
  parsed: Partial<Pick<ParsedReceipt, "gates" | "brandExact" | "card" | "modeEvidence">>;
  // modeEvidence 는 더 보지 않는다 (2026-12-29) — 부르는 쪽 모양을 그대로 두려고 칸만 남긴다
  nameMatches: boolean | null | undefined;
  flags: AutoApproveFlags;
  /** 반 대조가 딱 맞았나 */
  matched: boolean;
  /** 반 대조가 기간 숫자(4주 · 2주)를 못 가렸다 (`MatchResult.periodUnclear`) */
  periodUnclear?: boolean;
  /** 반 대조가 수강월을 못 읽고 열린 달 하나로 골랐다 (`MatchResult.monthUnclear`) */
  monthUnclear?: boolean;
};

export function autoApproveBlockers({ parsed, nameMatches, flags, matched, periodUnclear = false, monthUnclear = false }: AutoApproveInput): AutoApproveBlocker[] {
  const out: AutoApproveBlocker[] = [];
  if (!matched) out.push("no_match");
  if (matched && periodUnclear) out.push("period_unclear");
  if (matched && monthUnclear) out.push("month_unclear");
  if (parsed.gates?.academy !== true || parsed.gates?.brand !== true) out.push("gate");
  if (parsed.brandExact !== true) out.push("brand_word");
  if (parsed.card !== true) out.push("card");
  if (nameMatches !== true) out.push("name");
  // 강의실 칸(온라인 강의 · 호실)은 2026-12-29 부터 자동 등업을 막지 않는다 (Alan "강의실은 등급설정하는데 영향을 안미치잖아. 강의실 조건은 빼줘" —
  // 1월 현장 수강증의 강의실이 `별도공지` 라 다 검토로 갔다). 수강 방식은 여전히 강의실 칸 · 라이브방송 글자로 정하고, 못 읽으면 현장이다
  if (flags.duplicateImage) out.push("duplicate_image");
  if (flags.staleCapture) out.push("stale_capture");
  if (flags.sameCapture) out.push("same_capture");
  if (flags.alreadyEnrolled.length > 0) out.push("already_enrolled");
  if (flags.decidedBefore !== null) out.push("decided_before");
  return out;
}

/** 같은 반 묶음인가 — 순서 · 중복은 보지 않는다 (주5일은 월수금 + 화목금 두 반) */
function sameIdSet(a: readonly number[], b: readonly number[]): boolean {
  const x = new Set(a);
  const y = new Set(b);
  return x.size > 0 && x.size === y.size && [...x].every((id) => y.has(id));
}

/**
 * **수동 등업신청의 자동 승인 조건** (2026-12-22 Alan "수동도 자동으로 되게 바꿔줘").
 *
 * 예전에는 수동 신청을 늘 강사가 봤다 — 고른 반을 그대로 넣으면 아무 수강증이나 올리고 원하는 반을 가져갈 수 있어서다.
 * 그래서 **수강증만 올리기와 똑같은 검사**(`autoApproveBlockers`)에 하나를 더한다: 학생이 고른 반 = 수강증으로 찾은 반.
 * 수강증이 반을 못 가리키면 `no_match`, 다른 반을 가리키면 `choice_differs` 로 강사에게 간다.
 * 반을 바꾼 수강증의 바꿔 넣기(`class-change.ts`)는 하지 않는다 — 그 달 반이 이미 있으면(`already_enrolled`) 강사가 본다.
 */
export function manualAutoApproveBlockers(
  input: Omit<AutoApproveInput, "matched"> & {
    /** 반 대조가 찾은 반 — 못 찾았으면 null */
    matchedIds: readonly number[] | null;
    /** 학생이 고른 반 (`resolveEnrollChoice` 가 서버에서 다시 푼 것) */
    chosenIds: readonly number[];
  },
): AutoApproveBlocker[] {
  const { matchedIds, chosenIds, ...rest } = input;
  const matched = matchedIds != null && matchedIds.length > 0;
  const out = autoApproveBlockers({ ...rest, matched });
  if (matched && !sameIdSet(matchedIds, chosenIds)) out.unshift("choice_differs");
  return out;
}

/**
 * 수동 등업신청이 **고칠 것이 없는 신청**인가 (2027-01-01 운영 #693 — Alan "왜 자동등업이 안된거야?").
 *
 * 수강증만 올려 자동 등업된 학생이 1분 뒤 **같은 수강증으로 같은 반을 골라** 수동 등업신청을 또 냈다. 같은 그림이 그 달 반으로 승인돼 있어
 * "반이 달라요" 정정 요청(`correctionOf`)으로 검토 대기에 남았는데, 고른 반이 이미 배정된 그 반이라 강사가 할 일이 없다 — 등업된 학생이 수동 대기 목록에 서 있었다.
 * 같은 수강증이 이미 승인돼 있고(`priorApproved`) **고른 반에 전부 배정돼 있으면** 검토 대기에 넣지 않고 바로 닫는다 — 수강증만 올리기의 "이미 승인된 수강증을 또 올렸다" 와 같다.
 * 고른 반이 하나라도 지금 배정과 다르면 진짜 정정 요청이라 예전처럼 강사가 본다.
 */
export function manualNothingToFix(input: { priorApproved: boolean; chosenIds: readonly number[]; alreadyEnrolled: readonly number[] }): boolean {
  if (!input.priorApproved || input.chosenIds.length === 0) return false;
  const mine = new Set(input.alreadyEnrolled);
  return input.chosenIds.every((id) => mine.has(id));
}

/**
 * 올린 수강증이 **가리키는 반에 이미 전부 배정돼 있고 수강 방식도 같은가** — 강사가 할 일이 없는 신청이다
 * (2027-01-02 Alan — "중복신청 대상자가 이후 이미 자동등업이 되었다면, 신청대기 기록에서 없애달라고").
 *
 * `manualNothingToFix` · 수강증만 올리기의 `alreadyApproved` 는 **같은 캡처**가 승인돼 있을 때만 닫았다. 등업된 학생이 수강증을 **새로 캡처해** 또 내면
 * (수동 신청으로 같은 반을 고르거나, 이름 · 카드 칸이 덜 읽혀 자동 등업이 막히면) 검토 대기에 남았다 — 이미 그 반에 있는 학생이 목록에 서 있었다.
 * 이때도 검토 대기에 넣지 않고 바로 닫는다. 기록은 남긴다.
 *
 * 닫지 않는 것 (강사가 본다):
 *  - 수강 방식이 다르다 (현장 → 불라방으로 바꾼 수강증) · 강의실 칸을 또렷이 못 읽었다 · 지금 배정을 읽지 못했다
 *  - 수동 신청에서 **고른 반이 수강증이 가리키는 반과 다르다** — 고른 반만 믿고 닫으면 다른 반의 수강증을 강사가 영영 못 본다
 *  - 돌려쓰기 신호(같은 파일 · 같은 초 캡처가 다른 계정에 있다) · 강사가 반려했던 캡처
 */
export function receiptAlreadySettled(input: {
  /** 수강증이 가리키는 반 — 반 대조 결과 (`matchSections`) */
  matchedIds: readonly number[] | null;
  /** 수동 등업신청이면 학생이 고른 반 — 수강증이 가리키는 반과 같아야 한다 */
  chosenIds?: readonly number[];
  /** 이 학생의 지금 배정 (반 id → 수강 방식). 읽지 못했으면 null */
  enrolled: ReadonlyMap<number, string> | null;
  /** 강의실 칸에서 또렷이 읽은 수강 방식 (`clearModeOf`). 못 읽었으면 null */
  receiptMode: string | null;
  suspicious: boolean;
}): boolean {
  const { matchedIds, chosenIds, enrolled, receiptMode, suspicious } = input;
  if (suspicious || !enrolled || !receiptMode || !matchedIds || matchedIds.length === 0) return false;
  if (chosenIds && !sameIdSet(matchedIds, chosenIds)) return false;
  return matchedIds.every((id) => enrolled.get(id) === receiptMode);
}

/** 승인 화면에 적는 말 — "왜 자동 등업이 안 됐나" (candidates.blockers) */
export const BLOCKER_LABEL: Record<AutoApproveBlocker, string> = {
  no_match: "딱 맞는 반을 못 찾음",
  gate: "우리 센터·역전토익 표시를 못 읽음",
  brand_word: "‘역전토익’ 글자를 그대로 못 읽음",
  card: "수강증 카드의 칸이 다 보이지 않음",
  name: "수강생 이름이 가입 실명과 다르거나 못 읽음",
  mode: "강의실 칸(온라인 강의·호실)을 못 읽음",
  duplicate_image: "다른 계정과 같은 파일",
  stale_capture: "45일 넘은 캡처",
  same_capture: "다른 계정과 같은 초에 캡처",
  palette: "화면 색이 YBM 수강증과 다름 (2026-10-06 부터 보지 않는 검사)",
  already_enrolled: "이미 그 달 반에 배정됨",
  decided_before: "같은 캡처를 전에 사람이 판정함",
  period_unclear: "수강 기간 숫자(4주 · 2주)를 또렷이 못 읽음 — 같은 시간에 2주완성반이 있어 한 달 반이 맞는지 강사가 확인",
  month_unclear: "몇 월 과정인지 못 읽음 — 지금 열린 달의 반을 골라 뒀어요. 다음 달 수강증이면 그 달 반을 연 뒤 그 반으로 승인해 주세요",
  two_week: "2주완성 수강증 — 표기를 확인하기 전이라 강사가 반을 확인",
  choice_differs: "학생이 고른 반과 수강증에 적힌 반이 다름",
};

/**
 * 승인 화면의 "자동 등업하지 않은 까닭" 에 적을 말들.
 * `no_match` 는 반 대조가 남긴 까닭 문장(`MatchResult.reason`)이 있으면 그것을 적는다 (2026-10-02 운영 #17 — "딱 맞는 반을 못 찾음" 만 떠서,
 * 오른쪽에 850 주5일 12:30~13:40 반이 버젓이 있는데 왜 안 됐는지 알 수 없었다. 실제는 수강월을 못 읽었는데 9월 기수가 아직 종강 전이라
 * 9월 · 10월의 같은 반이 함께 걸린 것이다). 반이 없어서인지, 여럿이라 못 고른 것인지가 그 문장에 있다.
 * 기수 키(`2026-09`)는 `9월` 로 적는다. 모르는 까닭 값은 뺀다.
 */
export function blockerLines(blockers: readonly string[], matchReason?: string | null): string[] {
  return blockers.flatMap((b) => {
    if (!(b in BLOCKER_LABEL)) return [];
    if (b === "no_match" && matchReason) return [matchReason.replace(/\b\d{4}-(\d{2})\b/g, (_, m: string) => `${Number(m)}월`)];
    return [BLOCKER_LABEL[b as AutoApproveBlocker]];
  });
}
