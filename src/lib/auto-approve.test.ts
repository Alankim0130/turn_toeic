import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { autoApproveBlockers, BLOCKER_LABEL, blockerLines, manualAutoApproveBlockers, manualNothingToFix, type AutoApproveBlocker, type AutoApproveInput } from "./auto-approve";

const quiet = { duplicateImage: false, staleCapture: false, sameCapture: false, alreadyEnrolled: [], decidedBefore: null } as const;
const ok: AutoApproveInput = {
  parsed: { gates: { academy: true, brand: true }, brandExact: true, card: true, modeEvidence: "online" },
  nameMatches: true,
  flags: quiet,
  matched: true,
};

describe("자동 승인 조건 — 수강증을 올린 자리와 예비 접수 다시 맞추기가 같은 조건을 본다", () => {
  it("전부 맞으면 막는 것이 없다 (강의실 호실로 읽은 현장도 된다)", () => {
    expect(autoApproveBlockers(ok)).toEqual([]);
    expect(autoApproveBlockers({ ...ok, parsed: { ...ok.parsed, modeEvidence: "room" } })).toEqual([]);
  });

  it("하나라도 어긋나면 그 까닭을 돌려준다", () => {
    expect(autoApproveBlockers({ ...ok, matched: false })).toEqual(["no_match"]);
    expect(autoApproveBlockers({ ...ok, nameMatches: false })).toEqual(["name"]);
    expect(autoApproveBlockers({ ...ok, nameMatches: null })).toEqual(["name"]);
    expect(autoApproveBlockers({ ...ok, parsed: { ...ok.parsed, brandExact: false } })).toEqual(["brand_word"]);
    // 강의실 칸은 2026-12-29 부터 막지 않는다 (Alan "강의실 조건은 빼줘" — 1월 현장 수강증의 강의실이 `별도공지`)
    expect(autoApproveBlockers({ ...ok, parsed: { ...ok.parsed, modeEvidence: "live" } })).toEqual([]);
    expect(autoApproveBlockers({ ...ok, parsed: { ...ok.parsed, modeEvidence: null } })).toEqual([]);
    expect(autoApproveBlockers({ ...ok, parsed: { ...ok.parsed, modeEvidence: "tba" } })).toEqual([]);
    expect(autoApproveBlockers({ ...ok, flags: { ...quiet, alreadyEnrolled: [12] } })).toEqual(["already_enrolled"]);
    expect(autoApproveBlockers({ ...ok, flags: { ...quiet, decidedBefore: "rejected" } })).toEqual(["decided_before"]);
    expect(autoApproveBlockers({ ...ok, flags: { ...quiet, sameCapture: true, duplicateImage: true } })).toEqual(["duplicate_image", "same_capture"]);
    // 화면 색은 2026-10-06 부터 보지 않는다 — 옛 기록의 flags 에 paletteOff 가 남아 있어도 막지 않는다
    expect(autoApproveBlockers({ ...ok, flags: { ...quiet, paletteOff: true } as never })).toEqual([]);
  });

  it("기간 숫자(4주 · 2주)를 못 가렸을 때만 막는다 — 2주완성 수강증도 다른 수강증처럼 본다 (2026-10-05 Alan \"2주 라는 글자가 있을거야\")", () => {
    expect(autoApproveBlockers({ ...ok, periodUnclear: true })).toEqual(["period_unclear"]);
    expect(autoApproveBlockers({ ...ok, periodUnclear: false })).toEqual([]);
    // 반을 못 찾았으면 기간은 따로 적지 않는다 — 반 대조가 남긴 까닭 문장이 말한다
    expect(autoApproveBlockers({ ...ok, matched: false, periodUnclear: true })).toEqual(["no_match"]);
  });

  it("몇 월 과정인지 못 읽고 열린 달 하나로 고른 반이면 막는다 — 다음 달 수강증이 이번 달 반에 붙지 않게 (2026-10-22)", () => {
    expect(autoApproveBlockers({ ...ok, monthUnclear: true })).toEqual(["month_unclear"]);
    expect(autoApproveBlockers({ ...ok, monthUnclear: false })).toEqual([]);
    expect(autoApproveBlockers({ ...ok, periodUnclear: true, monthUnclear: true })).toEqual(["period_unclear", "month_unclear"]);
    // 반을 못 찾았으면 달은 따로 적지 않는다 — 반 대조가 남긴 까닭 문장이 말한다
    expect(autoApproveBlockers({ ...ok, matched: false, monthUnclear: true })).toEqual(["no_match"]);
  });

  it("저장해 둔 예전 판독 결과에 칸이 없으면 막는 쪽으로 읽는다", () => {
    expect(autoApproveBlockers({ ...ok, parsed: { gates: { academy: true, brand: true } } })).toEqual(["brand_word", "card"]);
    expect(autoApproveBlockers({ ...ok, parsed: {}, nameMatches: undefined })).toEqual(["gate", "brand_word", "card", "name"]);
  });
});

describe("막은 까닭의 이름", () => {
  it("모든 까닭에 화면에 적을 말이 있다", () => {
    const flags = { duplicateImage: true, staleCapture: true, sameCapture: true, alreadyEnrolled: [1], decidedBefore: "approved" } as const;
    // no_match 와 period_unclear · month_unclear 는 함께 붙지 않는다 (반을 찾았을 때만 기간 · 달을 본다) — 두 번 불러 모은다
    const unmatched = autoApproveBlockers({ parsed: {}, nameMatches: false, matched: false, flags });
    const unclear = autoApproveBlockers({ parsed: {}, nameMatches: false, matched: true, periodUnclear: true, monthUnclear: true, flags });
    // two_week · palette 는 옛 기록의 까닭이라 지금은 붙지 않는다 — 그 기록을 읽을 이름표만 둔다 (palette 는 2026-10-06 에 뺀 검사)
    // choice_differs 는 수동 등업신청에서만 붙는다 (2026-12-22)
    const manual = manualAutoApproveBlockers({ parsed: {}, nameMatches: false, matchedIds: [1], chosenIds: [2], flags });
    // mode 도 옛 기록의 까닭이다 (2026-12-29 에 뺀 강의실 조건)
    const all = new Set<AutoApproveBlocker>([...unmatched, ...unclear, ...manual, "two_week", "palette", "mode"]);
    expect([...all].sort()).toEqual(Object.keys(BLOCKER_LABEL).sort());
    for (const b of all) expect(BLOCKER_LABEL[b]?.length, b).toBeGreaterThan(0);
  });

  it("옛 기록의 two_week 도 승인 화면에 그대로 읽힌다", () => {
    expect(blockerLines(["two_week"])).toEqual([BLOCKER_LABEL.two_week]);
  });
});

describe("승인 화면의 까닭 한 줄 — 반 대조가 남긴 문장을 적는다 (2026-10-02 운영 #17)", () => {
  it("반을 못 맞춘 까닭이 있으면 '딱 맞는 반을 못 찾음' 대신 그 문장을, 기수 키는 N월 로", () => {
    // #17 에 저장된 그대로 — 9월 기수 종강 전이라 9월 · 10월 반이 함께 걸렸다
    expect(blockerLines(["no_match"], "수강월을 읽지 못해 어느 달인지 가릴 수 없어요 (2026-09, 2026-10)")).toEqual([
      "수강월을 읽지 못해 어느 달인지 가릴 수 없어요 (9월, 10월)",
    ]);
    expect(blockerLines(["no_match", "name"], "2026-10 월수금 반이 없어요")).toEqual(["10월 월수금 반이 없어요", BLOCKER_LABEL.name]);
  });

  it("수업 시각 · 레벨 숫자는 그대로 둔다", () => {
    expect(blockerLines(["no_match"], "850 12:30~13:40 에 열린 반이 없어요")).toEqual(["850 12:30~13:40 에 열린 반이 없어요"]);
    expect(blockerLines(["no_match"], "레벨 숫자가 여러 개 읽혔어요 (650, 750)")).toEqual(["레벨 숫자가 여러 개 읽혔어요 (650, 750)"]);
  });

  it("문장이 없으면(예전 기록 · 판독 실패) 일반 문구, 다른 까닭은 이름 그대로, 모르는 값은 뺀다", () => {
    expect(blockerLines(["no_match"], null)).toEqual([BLOCKER_LABEL.no_match]);
    expect(blockerLines(["no_match"])).toEqual([BLOCKER_LABEL.no_match]);
    expect(blockerLines(["mystery", "palette"], "수강월을 읽지 못해")).toEqual([BLOCKER_LABEL.palette]);
  });
});

/**
 * 2027-01-01 운영 #692 · #693 (Alan — "왜 자동등업이 안된거야?") — 수강증만 올려 자동 등업된 학생이 1분 뒤 같은 수강증으로 같은 반을 골라 수동 등업신청을 또 냈다.
 * 정정 요청(`correctionOf`)으로 검토 대기에 남았는데 고른 반이 이미 배정된 그 반이라 강사가 할 일이 없었다.
 */
describe("수동 등업신청 — 고칠 것이 없는 신청은 검토 대기에 넣지 않는다 (manualNothingToFix)", () => {
  it("같은 수강증이 이미 승인돼 있고 고른 반에 전부 배정돼 있으면 고칠 것이 없다", () => {
    expect(manualNothingToFix({ priorApproved: true, chosenIds: [643], alreadyEnrolled: [643] })).toBe(true);
    // 주5일 두 반 다 배정돼 있다
    expect(manualNothingToFix({ priorApproved: true, chosenIds: [632, 620], alreadyEnrolled: [620, 632] })).toBe(true);
  });

  it("고른 반이 하나라도 지금 배정과 다르면 진짜 정정 요청이다 — 강사가 본다", () => {
    expect(manualNothingToFix({ priorApproved: true, chosenIds: [612], alreadyEnrolled: [643] })).toBe(false);
    expect(manualNothingToFix({ priorApproved: true, chosenIds: [632, 620], alreadyEnrolled: [632] })).toBe(false);
  });

  it("같은 수강증이 승인된 적이 없으면 보지 않는다 (다른 수강증 · 첫 신청) · 고른 반이 없으면 아니다", () => {
    expect(manualNothingToFix({ priorApproved: false, chosenIds: [643], alreadyEnrolled: [643] })).toBe(false);
    expect(manualNothingToFix({ priorApproved: true, chosenIds: [], alreadyEnrolled: [643] })).toBe(false);
  });

  it("수동 등업신청이 이 판정을 쓴다 — 바로 닫고 기록은 남기며, 확인 중이던 수강증을 지우지 않는다", () => {
    const src = readFileSync(join(process.cwd(), "src/app/my/verify/actions.ts"), "utf8");
    const body = src.slice(src.indexOf("export async function submitManualVerification"));
    expect(body).toContain("const nothingToFix = manualNothingToFix({ priorApproved: !!prior, chosenIds: resolved.sectionIds, alreadyEnrolled: flags.alreadyEnrolled });");
    // 바로 닫는 까닭은 둘이다 — 같은 수강증이 승인돼 있다(nothingToFix) · 새 캡처인데 그 반에 이미 있다(settled, 2027-01-02)
    expect(body).toContain("const closeNow = nothingToFix || settled;");
    expect(body).toContain("if (!closeNow) await replacePendingReceipts(");
    expect(body).toContain('result: closeNow ? "closed" : null,');
    expect(body).toContain('reject_reason: nothingToFix ? "이미 같은 수강증으로 승인돼 있어요" : settled ? "이미 그 반에 배정돼 있어요" : null,');
    expect(body).toContain("return { ok: true, alreadyApproved: true };");
    // 바로 닫는 신청은 강사에게 알리지 않는다 (알림보다 먼저 돌아간다)
    expect(body.indexOf("if (closeNow) {")).toBeLessThan(body.indexOf("notifyNew(admin, user.id, true);"));
  });
});
