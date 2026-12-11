import { describe, expect, it } from "vitest";
import { planManualApproval, preselectForApproval, receiptMonthMismatch, receiptMonthOf } from "./final-assignment";

// 9월 기수(term 9) · 10월 기수(term 10). 알런 계정의 실제 모양: 스태프 배정으로 9월 650 주5일 10:00~12:10 (97 화목금 · 105 월수금)
const SEPT = 9;
const OCT = 10;
const existing = [
  { id: 111, order_id: 79, section_id: 97, term_id: SEPT },
  { id: 112, order_id: 79, section_id: 105, term_id: SEPT },
];
const selectable = new Set([97, 105, 98, 106, 200]);

describe("수동 승인 = 그 달의 최종 배정 (2026-09-23 Alan — '이미 같은 반에 배정된 수강생입니다' 가 뜨던 것)", () => {
  it("이미 있는 반을 그대로 체크하면 새로 넣지 않고 이 승인으로 옮겨 온다 — 막히지 않는다", () => {
    const plan = planManualApproval({ chosen: [{ id: 97, term_id: SEPT }, { id: 105, term_id: SEPT }], existing, selectable });
    expect(plan.absorb.map((e) => e.id)).toEqual([111, 112]);
    expect(plan.insert).toEqual([]);
    expect(plan.remove).toEqual([]);
  });

  it("반을 바꾸면 새 반은 넣고, 체크를 뺀 기존 반은 뺀다", () => {
    const plan = planManualApproval({ chosen: [{ id: 98, term_id: SEPT }, { id: 106, term_id: SEPT }], existing, selectable });
    expect(plan.absorb).toEqual([]);
    expect(plan.insert).toEqual([98, 106]);
    expect(plan.remove.map((e) => e.id)).toEqual([111, 112]);
  });

  it("주5일 → 주3일: 남긴 반은 옮기고 뺀 반만 뺀다", () => {
    const plan = planManualApproval({ chosen: [{ id: 105, term_id: SEPT }], existing, selectable });
    expect(plan.absorb.map((e) => e.id)).toEqual([112]);
    expect(plan.remove.map((e) => e.id)).toEqual([111]);
  });

  it("다른 달의 배정은 건드리지 않는다", () => {
    const plan = planManualApproval({ chosen: [{ id: 200, term_id: OCT }], existing, selectable });
    expect(plan).toEqual({ absorb: [], insert: [200], remove: [] });
  });

  it("승인 화면에 뜰 수 없던 반(닫힌 반)은 체크가 없어도 빼지 않는다 — 스태프가 볼 수 없던 것이다", () => {
    const closed = [{ id: 120, order_id: 80, section_id: 999, term_id: SEPT }];
    const plan = planManualApproval({ chosen: [{ id: 98, term_id: SEPT }], existing: closed, selectable });
    expect(plan.remove).toEqual([]);
    expect(plan.insert).toEqual([98]);
  });
});

// 2026-10-06 Alan — 한 학생이 RC단과를 두 개 등록했다 — 10월 650 월수금 10:00 RC(301) 를 첫째 수강증으로 승인받았고,
// 둘째 수강증(화목금 11:10 RC, 304)을 스태프가 승인한다. 첫째 반은 같은 달 기존 배정이라 미리 체크돼 있다
describe("단과 두 장 — 다른 수강증으로 승인된 반은 그 등록에 그대로 둔다", () => {
  const first = { id: 501, order_id: 91, section_id: 301, term_id: OCT, otherReceipt: true };
  const octOpen = new Set([301, 302, 303, 304]);

  it("둘째 수강증을 승인하면 둘째 반만 새로 넣고 첫째 반은 옮기지 않는다 (첫째 등록 · 수강 방식 그대로)", () => {
    const plan = planManualApproval({ chosen: [{ id: 301, term_id: OCT }, { id: 304, term_id: OCT }], existing: [first], selectable: octOpen });
    expect(plan).toEqual({ absorb: [], insert: [304], remove: [] });
  });

  it("같은 수강증을 또 올려 승인하면(체크한 반이 모두 다른 수강증의 반) 예전처럼 옮겨 온다 — 이 승인의 등록이 비면 안 된다", () => {
    const plan = planManualApproval({ chosen: [{ id: 301, term_id: OCT }], existing: [first], selectable: octOpen });
    expect(plan.absorb.map((e) => e.id)).toEqual([501]);
    expect(plan.insert).toEqual([]);
  });

  it("스태프 배정(수강증 없음)은 예전처럼 이 승인으로 옮겨 온다 — 다른 수강증의 반만 제자리에 둔다", () => {
    const staff = { id: 502, order_id: 92, section_id: 302, term_id: OCT };
    const plan = planManualApproval({ chosen: [{ id: 301, term_id: OCT }, { id: 302, term_id: OCT }], existing: [first, staff], selectable: octOpen });
    expect(plan.absorb.map((e) => e.id)).toEqual([502]);
    expect(plan.insert).toEqual([]);
    expect(plan.remove).toEqual([]);
  });

  it("다른 수강증의 반이라도 체크를 빼면 뺀다 — 스태프가 정한 그 달의 최종 배정이다 (반을 바꾼 경우)", () => {
    const plan = planManualApproval({ chosen: [{ id: 304, term_id: OCT }], existing: [first], selectable: octOpen });
    expect(plan).toEqual({ absorb: [], insert: [304], remove: [first] });
  });
});

describe("승인 화면에 미리 체크해 둘 반", () => {
  const sel = [
    { id: 97, term_id: SEPT },
    { id: 105, term_id: SEPT },
    { id: 98, term_id: SEPT },
    { id: 200, term_id: OCT },
  ];
  const mine = [
    { section_id: 97, term_id: SEPT, opens_at: "2026-09-03", closes_at: "2026-10-03" },
    { section_id: 105, term_id: SEPT, opens_at: "2026-09-03", closes_at: "2026-10-03" },
  ];

  it("고른 반이 없으면 지금 수강 중인 달의 기존 배정을 체크해 둔다 — 그대로 누르면 그 배정이 최종이 된다", () => {
    expect(preselectForApproval({ suggested: [], existing: mine, selectable: sel, today: "2026-09-23" })).toEqual([97, 105]);
  });

  it("학생·OCR 이 고른 반에 같은 달 기존 배정을 더한다 (아무것도 안 건드리면 기존 배정이 빠지지 않게)", () => {
    expect(preselectForApproval({ suggested: [98], existing: mine, selectable: sel, today: "2026-09-23" })).toEqual([98, 97, 105]);
  });

  it("고른 반이 다른 달이면 그 달만 — 두 달이 섞이면 승인이 막힌다", () => {
    expect(preselectForApproval({ suggested: [200], existing: mine, selectable: sel, today: "2026-09-23" })).toEqual([200]);
  });

  it("끝난 배정 · 화면에 뜨지 않는 반은 체크하지 않는다", () => {
    const old = [{ section_id: 97, term_id: SEPT, opens_at: "2026-09-03", closes_at: "2026-09-20" }];
    expect(preselectForApproval({ suggested: [], existing: old, selectable: sel, today: "2026-09-23" })).toEqual([]);
    expect(preselectForApproval({ suggested: [555], existing: [], selectable: sel, today: "2026-09-23" })).toEqual([]);
  });

  it("지금 수강 중인 달이 곧 시작할 달보다 먼저다", () => {
    const both = [
      { section_id: 200, term_id: OCT, opens_at: "2026-10-06", closes_at: "2026-11-03" },
      ...mine,
    ];
    expect(preselectForApproval({ suggested: [], existing: both, selectable: sel, today: "2026-09-23" })).toEqual([97, 105]);
  });
});

describe("2026-12-08 다음 달 수강증은 이번 달 배정을 건드리지 않는다 (Alan \"현재달에 영향 … 절대로 안돼\")", () => {
  // 12월 기수(term 12, 지금 수강 중) · 1월 기수(term 1, 개강 전)
  const DEC = 12;
  const JAN = 1;
  const sel = [
    { id: 501, term_id: DEC, month: 12 },
    { id: 502, term_id: DEC, month: 12 },
    { id: 601, term_id: JAN, month: 1 },
  ];
  const mine = [
    { section_id: 501, term_id: DEC, opens_at: "2026-12-02", closes_at: "2026-12-31" },
    { section_id: 502, term_id: DEC, opens_at: "2026-12-02", closes_at: "2026-12-31" },
  ];

  it("1월 수강증을 열면 지금 듣는 12월 반을 체크해 두지 않는다 — 1월 반이 없으면 아무것도 체크하지 않는다", () => {
    expect(preselectForApproval({ suggested: [], existing: mine, selectable: sel, today: "2026-12-10", receiptMonth: 1 })).toEqual([]);
    expect(preselectForApproval({ suggested: [601], existing: mine, selectable: sel, today: "2026-12-10", receiptMonth: 1 })).toEqual([601]);
    expect(preselectForApproval({ suggested: [], existing: mine, selectable: sel.filter((s) => s.month === 12), today: "2026-12-10", receiptMonth: 1 })).toEqual([]);
  });

  it("12월 수강증 · 달을 모르는 수강증은 예전처럼 지금 수강 중인 달의 배정을 체크해 둔다", () => {
    expect(preselectForApproval({ suggested: [], existing: mine, selectable: sel, today: "2026-12-10", receiptMonth: 12 })).toEqual([501, 502]);
    expect(preselectForApproval({ suggested: [], existing: mine, selectable: sel, today: "2026-12-10", receiptMonth: null })).toEqual([501, 502]);
  });

  it("수강증의 달 — 받아 둔 달 · 다시 맞춘 달 · 배지 · 개강일 달 순서", () => {
    expect(receiptMonthOf({ courseMonth: 12 }, { hold: 1 })).toBe(1);
    expect(receiptMonthOf({ courseMonth: 12 }, { heldFor: 1 })).toBe(1);
    expect(receiptMonthOf({ courseMonth: 1, startMonth: 12 }, null)).toBe(1);
    expect(receiptMonthOf({ startMonth: 1 }, {})).toBe(1);
    expect(receiptMonthOf(null, null)).toBeNull();
    expect(receiptMonthOf({ courseMonth: 13 }, { hold: "1" })).toBeNull();
  });

  it("고른 반이 수강증과 다른 달이면 승인을 막는다 — 같은 달 · 달을 모르는 수강증은 막지 않는다", () => {
    expect(receiptMonthMismatch(1, [12, 12])).toContain("1월 수강증이에요");
    expect(receiptMonthMismatch(1, [1, 12])).toContain("고른 반: 12월");
    expect(receiptMonthMismatch(1, [1, 1])).toBeNull();
    expect(receiptMonthMismatch(null, [12])).toBeNull();
  });

  it("승인 액션이 그 검사를 배정보다 먼저 한다 — 반의 달을 못 읽으면 승인하지 않는다", async () => {
    const { readFileSync } = await import("node:fs");
    const src = readFileSync("src/app/admin/verifications/actions.ts", "utf8");
    const fn = src.slice(src.indexOf("export async function approveVerification"), src.indexOf("export async function rejectVerification"));
    expect(fn).toMatch(/const receiptMonth = receiptMonthOf\(ver\.parsed, ver\.candidates\);/);
    expect(fn).toMatch(/if \(months\.some\(\(m\) => m == null\)\) return \{ error:/);
    expect(fn.indexOf("receiptMonthMismatch(")).toBeLessThan(fn.indexOf("approveVerificationWith("));
    const page = readFileSync("src/app/admin/verifications/[id]/page.tsx", "utf8");
    expect(page).toMatch(/receiptMonth: receiptMonthOf\(v\.parsed, v\.candidates\)/);
  });

  it("배정 수정(다른 반으로 옮기기)도 같은 검사를 옮기기 전에 한다 (2026-12-11 1월 등록 점검)", async () => {
    const { readFileSync } = await import("node:fs");
    const src = readFileSync("src/app/admin/verifications/actions.ts", "utf8");
    const fn = src.slice(src.indexOf("export async function updateEnrollment"));
    expect(fn).toMatch(/const receiptMonth = receiptMonthOf\(ver\.parsed, ver\.candidates\);/);
    expect(fn).toContain("if (pickedError || !picked || month == null) return { error:");
    expect(fn.indexOf("receiptMonthMismatch(receiptMonth, [month])")).toBeGreaterThan(-1);
    expect(fn.indexOf("receiptMonthMismatch(")).toBeLessThan(fn.indexOf(".update({ section_id: sectionId, mode, status: \"active\" })"));
  });
});
