import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { receiptAlreadySettled } from "./auto-approve";
import { clearModeOf, isHeldReceipt, settledPendingIds } from "./receipt-seat";

/**
 * 2027-01-02 Alan — "이거 예전에 말한거 같은데? 중복신청 대상자가 이후 이미 자동등업이 되었다면, 신청대기 기록에서 없애달라고".
 *
 * 그전에 닫던 것은 둘이었다 — 실패해 남은 수강증을 **다시 올려 승인됐을 때**(`closedByApproval`) · 승인된 **같은 캡처**를 또 냈을 때
 * (`alreadyApproved` · `manualNothingToFix`). 그 사이로 빠지던 것:
 *  1. 등업된 학생이 수강증을 **새로 캡처해** 같은 반으로 또 냈다 (수동 신청 · 이름이나 카드 칸이 덜 읽힌 수강증만 올리기)
 *  2. 강사가 수강증을 승인하지 않고 **학생 관리에서 직접 배정**했다
 *  3. 「반이 달라요」 정정 요청을 강사가 **기존 승인의 배정 수정**으로 고쳐 줬다
 * 셋 다 학생은 이미 그 반에 있는데 신청이 검토 대기에 서 있었다.
 */
const enrolled = (...pairs: [number, string][]) => new Map<number, string>(pairs);

describe("올릴 때 — 수강증이 가리키는 반에 이미 전부 배정돼 있으면 바로 닫는다 (receiptAlreadySettled)", () => {
  const base = { matchedIds: [643], enrolled: enrolled([643, "live"]), receiptMode: "live", suspicious: false };

  it("새로 캡처한 수강증 — 같은 반 · 같은 수강 방식이면 닫는다 (주5일 두 반도)", () => {
    expect(receiptAlreadySettled(base)).toBe(true);
    expect(receiptAlreadySettled({ ...base, matchedIds: [632, 620], enrolled: enrolled([632, "onsite"], [620, "onsite"], [700, "live"]), receiptMode: "onsite" })).toBe(true);
  });

  it("수동 신청 — 고른 반이 수강증이 가리키는 반과 같을 때만 닫는다 (고른 반만 믿지 않는다)", () => {
    expect(receiptAlreadySettled({ ...base, chosenIds: [643] })).toBe(true);
    // 이미 있는 643 을 골랐지만 수강증은 612 를 가리킨다 — 다른 반의 수강증일 수 있다, 강사가 본다
    expect(receiptAlreadySettled({ ...base, matchedIds: [612], chosenIds: [643], enrolled: enrolled([643, "live"]) })).toBe(false);
    expect(receiptAlreadySettled({ ...base, matchedIds: [643, 612], chosenIds: [643], enrolled: enrolled([643, "live"], [612, "live"]) })).toBe(false);
  });

  it("하나라도 배정이 없으면 새 반이다 — 닫지 않는다 (단과 둘째 · 주5일 중 한 트랙만 있는 학생)", () => {
    expect(receiptAlreadySettled({ ...base, matchedIds: [612] })).toBe(false);
    expect(receiptAlreadySettled({ ...base, matchedIds: [632, 620], enrolled: enrolled([632, "onsite"]), receiptMode: "onsite" })).toBe(false);
  });

  it("수강 방식이 다르면 닫지 않는다 — 현장 → 불라방으로 바꾼 수강증은 강사가 본다", () => {
    expect(receiptAlreadySettled({ ...base, enrolled: enrolled([643, "onsite"]) })).toBe(false);
    expect(receiptAlreadySettled({ ...base, matchedIds: [632, 620], enrolled: enrolled([632, "live"], [620, "onsite"]) })).toBe(false);
  });

  it("근거가 없으면 닫지 않는다 — 강의실 칸을 못 읽음 · 지금 배정을 못 읽음 · 반을 못 찾음 · 돌려쓰기 신호", () => {
    expect(receiptAlreadySettled({ ...base, receiptMode: null })).toBe(false);
    expect(receiptAlreadySettled({ ...base, enrolled: null })).toBe(false);
    expect(receiptAlreadySettled({ ...base, matchedIds: null })).toBe(false);
    expect(receiptAlreadySettled({ ...base, matchedIds: [] })).toBe(false);
    expect(receiptAlreadySettled({ ...base, suspicious: true })).toBe(false);
  });
});

describe("강의실 칸에서 또렷이 읽은 수강 방식 (clearModeOf)", () => {
  it("온라인 강의 · 호실 · 별도공지로 읽혔을 때만 — 칸을 못 읽어 둔 기본값 · 칸 밖 글자로 짐작한 것은 모르는 것이다", () => {
    expect(clearModeOf({ mode: "live", modeEvidence: "online" })).toBe("live");
    expect(clearModeOf({ mode: "onsite", modeEvidence: "room" })).toBe("onsite");
    expect(clearModeOf({ mode: "onsite", modeEvidence: "tba" })).toBe("onsite");
    expect(clearModeOf({ mode: "onsite", modeEvidence: null })).toBeNull();
    expect(clearModeOf({ mode: "live", modeEvidence: "live" })).toBeNull();
    expect(clearModeOf(null)).toBeNull();
    expect(clearModeOf("live")).toBeNull();
  });
});

describe("배정이 바뀐 뒤 — 확인 중인 신청 중 이미 배정된 것 (settledPendingIds)", () => {
  const row = (id: number, sectionIds: number[], over: Partial<{ held: boolean; mode: string | null }> = {}) => ({ id, sectionIds, held: false, mode: null, ...over });

  it("가리키는 반에 전부 배정돼 있으면 닫는다 — 하나라도 없으면 남긴다", () => {
    const mine = enrolled([643, "live"], [612, "live"]);
    expect(settledPendingIds([row(1, [643]), row(2, [612, 643]), row(3, [600]), row(4, [643, 600])], mine)).toEqual([1, 2]);
  });

  it("받아 둔 다음 달 수강증 · 가리키는 반을 모르는 신청은 닫지 않는다", () => {
    const mine = enrolled([643, "live"]);
    expect(settledPendingIds([row(1, [643], { held: true }), row(2, [])], mine)).toEqual([]);
  });

  it("수강증에서 또렷이 읽은 방식이 지금 배정과 다르면 남긴다 — 못 읽었으면 반만 본다", () => {
    const mine = enrolled([643, "onsite"]);
    expect(settledPendingIds([row(1, [643], { mode: "live" }), row(2, [643], { mode: "onsite" }), row(3, [643], { mode: null })], mine)).toEqual([2, 3]);
  });

  it("배정이 하나도 없으면 아무것도 닫지 않는다", () => {
    expect(settledPendingIds([row(1, [643])], new Map())).toEqual([]);
  });

  it("받아 둔 수강증 표식 (candidates.hold)", () => {
    expect(isHeldReceipt({ hold: 2 })).toBe(true);
    expect(isHeldReceipt({ correctionOf: 692 })).toBe(false);
    expect(isHeldReceipt(null)).toBe(false);
  });
});

describe("배정이 바뀌는 길마다 닫는다 · 올릴 때는 두 길이 같은 판정을 쓴다", () => {
  const read = (p: string) => readFileSync(join(process.cwd(), p), "utf8");
  const fn = (src: string, name: string) => {
    const start = src.indexOf(`export async function ${name}`);
    const next = src.indexOf("\nexport async function ", start + 1);
    return src.slice(start, next < 0 ? undefined : next);
  };

  it("수강증 승인 (자동 · 강사 · 다시 맞추기가 모두 이 함수를 쓴다) — 배정과 옛 배정 빼기가 끝난 뒤", () => {
    const body = fn(read("src/lib/approve-verification.ts"), "approveVerificationWith");
    expect(body).toContain("await closeSettledPendingReceipts(admin, input.userId);");
    expect(body.indexOf("plan.remove.length > 0")).toBeLessThan(body.indexOf("await closeSettledPendingReceipts("));
  });

  it("학생 관리의 반 배정 — 넣은 뒤에 닫고 등업 로그 화면을 다시 그린다", () => {
    const body = fn(read("src/app/admin/students/actions.ts"), "assignSections");
    expect(body).toContain("await closeSettledPendingReceipts(admin, id);");
    expect(body.indexOf('from("enrollments").insert(rows)')).toBeLessThan(body.indexOf("await closeSettledPendingReceipts("));
    expect(body).toContain('revalidatePath("/admin/verifications");');
  });

  it("승인된 수강증의 배정 수정 — 반을 옮겼을 때도 · 수강 방식만 고쳤을 때도", () => {
    const body = fn(read("src/app/admin/verifications/actions.ts"), "updateEnrollment");
    expect(body.split("if (enr.student_id) await closeSettledPendingReceipts(admin, enr.student_id);").length - 1).toBe(2);
    // redirect 는 던진다 — 그 앞에서 닫는다
    expect(body.lastIndexOf("await closeSettledPendingReceipts(")).toBeLessThan(body.lastIndexOf("redirect("));
  });

  it("DB 쪽 — 확인 중(result null)인 것만 닫고, 지금 배정을 읽지 못하면 닫지 않는다", () => {
    const src = read("src/lib/pending-receipts.ts");
    const body = src.slice(src.indexOf("export async function closeSettledPendingReceipts"));
    expect(body).toContain("if (!enrolled) return;");
    expect(body).toContain('.update({ result: "closed", reject_reason: "이미 그 반에 배정돼 있어요" })');
    expect(body).toContain('.is("result", null)');
    const modes = src.slice(src.indexOf("export async function activeEnrollmentModes"), src.indexOf("export async function closeSettledPendingReceipts"));
    expect(modes).toContain('.eq("status", "active")');
    expect(modes).toContain("return null;");
  });

  it("수강증만 올리기 — 자동 등업이 안 될 때만, 받아 둘 수강증이 아닐 때만 본다", () => {
    const body = fn(read("src/app/my/verify/actions.ts"), "submitVerification");
    expect(body).toContain("!rejected && !alreadyApproved && held == null && !autoApprove && !!read && !!matched && !!flags && matched.sectionIds.every((id) => flags.alreadyEnrolled.includes(id))");
    expect(body).toContain("suspicious: flags.duplicateImage || flags.sameCapture || flags.decidedBefore === \"rejected\",");
    // 바로 닫는 것은 강사에게 알리지 않는다
    expect(body.indexOf("if (closeNow) {")).toBeLessThan(body.indexOf("notifyNew(admin, user.id, false);"));
  });

  it("수동 등업신청 — 고른 반을 함께 넘긴다 (수강증이 가리키는 반과 같아야 닫는다)", () => {
    const body = fn(read("src/app/my/verify/actions.ts"), "submitManualVerification");
    expect(body).toContain("!nothingToFix && !autoApprove && !!read && !!matched && resolved.sectionIds.every((id) => flags.alreadyEnrolled.includes(id))");
    expect(body).toContain("chosenIds: resolved.sectionIds,");
  });
});
