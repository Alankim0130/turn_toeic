import { beforeEach, describe, expect, it, vi } from "vitest";
import { manualAutoApproveBlockers, BLOCKER_LABEL, blockerLines } from "./auto-approve";

/**
 * 수동 등업신청도 수강증이 고른 반을 가리키면 바로 등업한다 (2026-12-22 Alan "수동도 자동으로 되게 바꿔줘" —
 * 1월 650 월수금 12:30~14:40 불라방 수강증이 반도 이름도 맞는데 수동으로 냈다는 이유만으로 검토에 남았다).
 * 진짜 `submitManualVerification` 을 작은 가짜 DB 로 돌린다. 학생 이름 · 사진은 없다 (지어낸 값).
 */

const h = vi.hoisted(() => ({
  parsed: {} as Record<string, unknown>,
  nameOk: true,
  ocrOk: true,
  autoOn: true,
  flags: { duplicateImage: false, staleCapture: false, sameCapture: false, alreadyEnrolled: [] as number[], decidedBefore: null as string | null },
  approvedRows: [] as Record<string, unknown>[],
  inserted: [] as Record<string, unknown>[],
  approvals: [] as Record<string, unknown>[],
  approveOk: true,
  staff: [] as { title: string }[],
  textbook: [] as unknown[],
  /** 이 학생의 지금 배정 (반 id → 수강 방식) — null 이면 읽지 못한 것 */
  enrolled: null as Map<number, string> | null,
  replaced: 0,
}));

const JAN = { year: 2027, month: 1 };
const DEC = { year: 2026, month: 12 };
const c650 = { id: 1, name: "650+ 왕기초반", program: "score", target_score: 650, course_type: "full" };
const SECTIONS = [
  { id: 11, track: "mwf", time_block: "12:30~14:40", subject: null, term: JAN, course: c650 },
  { id: 12, track: "ttf", time_block: "12:30~14:40", subject: null, term: JAN, course: c650 },
  { id: 13, track: "mwf", time_block: "10:00~12:10", subject: null, term: JAN, course: c650 },
  { id: 21, track: "mwf", time_block: "12:30~14:40", subject: null, term: DEC, course: c650 },
];

vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("next/server", () => ({ after: (fn: () => unknown) => void fn() }));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => ({ auth: { getUser: async () => ({ data: { user: { id: "u1" } } }) } }) }));
vi.mock("@/app/my/_lib/queries", () => ({ readMyOpenEnrollSections: async () => SECTIONS }));
vi.mock("@/lib/open-sections", () => ({ fetchTwoWeekSlots: async () => [] }));
vi.mock("@/lib/auto-verify", () => ({ readAutoVerify: async () => (h.autoOn ? { on: true } : { on: false, reason: "off" }) }));
vi.mock("@/lib/ocr", () => ({
  tesseractOcr: { name: "tesseract" },
  readReceiptText: async () =>
    h.ocrOk ? { ok: true, result: { engine: "tesseract", text: "수강증", raw: { confidence: 90 } } } : { ok: false, reason: "ocr_failed" },
}));
vi.mock("@/lib/receipt", async (orig) => ({
  ...(await orig<typeof import("./receipt")>()),
  parseReceipt: () => h.parsed,
  receiptHasName: () => h.nameOk,
  receiptStudentName: () => null,
}));
vi.mock("@/lib/verify-flags", () => ({ receiptFlags: async () => h.flags }));
vi.mock("@/lib/approve-verification", () => ({
  approveVerificationWith: async (_a: unknown, input: Record<string, unknown>) => {
    h.approvals.push(input);
    return h.approveOk ? { ok: true, status: "preliminary", termId: 2 } : { ok: false, error: "막힘" };
  },
}));
vi.mock("@/lib/push", () => ({ notifyStaff: async (_k: string, p: { title: string }) => void h.staff.push(p) }));
vi.mock("@/lib/textbook-guide", () => ({ sendTextbookNotice: async (_a: unknown, user: unknown) => (h.textbook.push(user), null) }));
vi.mock("@/lib/pending-receipts", () => ({ replacePendingReceipts: async () => void h.replaced++, activeEnrollmentModes: async () => h.enrolled }));
vi.mock("@/lib/class-change-db", () => ({ planClassChangeFor: async () => null }));

/** 이 함수가 쓰는 것만 — 파일 확인 · 내려받기, 실명, 같은 그림 승인 찾기, 접수 넣기 */
function fakeAdmin() {
  return {
    storage: {
      from: () => ({
        list: async () => ({ data: [{ name: "r.png" }], error: null }),
        download: async () => ({ data: { type: "image/png", arrayBuffer: async () => new Uint8Array([1, 2, 3]).buffer }, error: null }),
      }),
    },
    from: (table: string) => {
      if (table === "profiles") {
        const p = { select: () => p, eq: () => p, maybeSingle: async () => ({ data: { name: "○○○" }, error: null }) };
        return p;
      }
      // enrollment_verifications — 같은 그림 승인 찾기(select … limit) · 접수 넣기(insert … single)
      let row: Record<string, unknown> | null = null;
      const b = {
        select: () => b,
        eq: () => b,
        in: () => b,
        order: () => b,
        limit: async () => ({ data: h.approvedRows, error: null }),
        insert: (r: Record<string, unknown>) => ((row = r), b),
        single: async () => (h.inserted.push(row!), { data: { id: 77 }, error: null }),
      };
      return b;
    },
  };
}
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => fakeAdmin() }));

const { submitManualVerification } = await import("@/app/my/verify/actions");

/** 1월 650 월수금 12:30~14:40 불라방 — 모든 칸을 읽은 수강증 (지어낸 값) */
const JAN_LIVE = {
  text: "수강증",
  compact: "역전토익수강증".repeat(20),
  gates: { academy: true, brand: true },
  mode: "live",
  modeEvidence: "online",
  card: true,
  brandExact: true,
  weekly: 3,
  tracks: ["mwf"],
  levels: [650],
  level: 650,
  courseLevel: null,
  comboChain: false,
  program: "score",
  weeks: 4,
  times: [{ start: "12:30", end: "14:40", minutes: 130, timeBlock: "12:30~14:40" }],
  time: { start: "12:30", end: "14:40", minutes: 130, timeBlock: "12:30~14:40" },
  months: [],
  courseMonth: null,
  startMonth: 1,
  tuition: null,
  warnings: [],
  capturedOn: "2026-12-17",
  capturedAt: "2026-12-17T13:38:11",
};
const choose = (over: Record<string, unknown> = {}) =>
  submitManualVerification({ filePath: "u1/r.png", term: "2027-01", courseId: 1, kind: "", track: "mwf", timeBlock: "12:30~14:40", ...over } as never);
const cand = () => h.inserted[0].candidates as Record<string, unknown>;

beforeEach(() => {
  h.parsed = { ...JAN_LIVE };
  h.nameOk = true;
  h.ocrOk = true;
  h.autoOn = true;
  h.flags = { duplicateImage: false, staleCapture: false, sameCapture: false, alreadyEnrolled: [], decidedBefore: null };
  h.approvedRows = [];
  h.inserted = [];
  h.approvals = [];
  h.approveOk = true;
  h.staff = [];
  h.textbook = [];
  h.enrolled = null;
  h.replaced = 0;
});

describe("수동 등업신청 — 수강증이 고른 반을 가리키면 바로 등업 (2026-12-22)", () => {
  it("고른 반 = 수강증의 반 · 이름 맞음 → 그 반에 불라방으로 등업하고 교재비 안내 · 스태프에게는 '자동 등업 완료'", async () => {
    const r = await choose();
    expect(r).toMatchObject({ ok: true, approved: true, preliminary: true });
    expect(h.approvals).toEqual([expect.objectContaining({ verificationId: 77, userId: "u1", sectionIds: [11], mode: "live", confidence: 100 })]);
    expect(h.inserted[0]).toMatchObject({ source: "manual", requested_section_ids: [11], result: null });
    expect(cand().blockers).toEqual([]);
    expect(h.textbook).toEqual(["u1"]);
    expect(h.staff.map((s) => s.title)).toEqual(["자동 등업 완료"]);
  });

  it("다른 시간 반을 고르면 등업하지 않고, 승인 화면에 '고른 반과 수강증의 반이 다름'", async () => {
    const r = await choose({ timeBlock: "10:00~12:10" });
    expect(r).toMatchObject({ ok: true });
    expect((r as { approved?: boolean }).approved).toBeUndefined();
    expect(h.approvals).toEqual([]);
    expect(h.inserted[0].requested_section_ids).toEqual([13]);
    expect(cand().blockers).toEqual(["choice_differs"]);
    expect(blockerLines(cand().blockers as string[])).toEqual([BLOCKER_LABEL.choice_differs]);
    expect(h.staff.map((s) => s.title)).toEqual(["새 등업신청 (수동)"]);
  });

  it("주3일 수강증으로 주5일을 고르면 등업하지 않는다 — 반 묶음이 같아야 한다", async () => {
    await choose({ track: "week5" });
    expect(h.approvals).toEqual([]);
    expect(cand().blockers).toEqual(["choice_differs"]);
  });

  it("자동 등업과 같은 검사 — 이름이 다르면 · 이미 그 달 반이 있으면 · 다른 계정과 같은 캡처면 강사에게", async () => {
    h.nameOk = false;
    await choose();
    expect(cand().blockers).toEqual(["name"]);
    h.nameOk = true;
    // 그 달 반이 이미 있다 — 불라방 수강증인데 지금 배정은 현장이다 (수강 방식을 바꾼 수강증은 강사가 본다)
    h.flags = { ...h.flags, alreadyEnrolled: [11] };
    h.enrolled = new Map([[11, "onsite"]]);
    h.inserted = [];
    await choose();
    expect(h.inserted[0].result).toBeNull();
    expect(cand().blockers).toEqual(["already_enrolled"]);
    h.flags = { ...h.flags, alreadyEnrolled: [], sameCapture: true };
    h.inserted = [];
    await choose();
    expect(cand().blockers).toEqual(["same_capture"]);
    expect(h.approvals).toEqual([]);
  });

  // 2027-01-02 Alan — "중복신청 대상자가 이후 이미 자동등업이 되었다면, 신청대기 기록에서 없애달라고"
  it("이미 배정된 그 반을 새로 캡처한 수강증으로 또 신청하면 검토 대기에 넣지 않고 바로 닫는다 — 강사에게 알리지 않는다", async () => {
    h.flags = { ...h.flags, alreadyEnrolled: [11] };
    h.enrolled = new Map([[11, "live"]]);
    const r = await choose();
    expect(r).toEqual({ ok: true, alreadyApproved: true });
    expect(h.inserted[0]).toMatchObject({ source: "manual", requested_section_ids: [11], result: "closed", reject_reason: "이미 그 반에 배정돼 있어요" });
    expect(h.approvals).toEqual([]);
    expect(h.staff).toEqual([]);
    // 접수된 것이 아니다 — 확인 중이던 다른 신청을 대신하지 않는다
    expect(h.replaced).toBe(0);
  });

  it("닫지 않는 것 — 고른 반이 수강증과 다르다 · 지금 배정을 못 읽었다 · 다른 계정과 같은 캡처 · 강의실 칸을 못 읽었다", async () => {
    // 이미 있는 10:00 반을 골랐지만 수강증은 12:30 반을 가리킨다 — 다른 반의 수강증일 수 있다
    h.flags = { ...h.flags, alreadyEnrolled: [13] };
    h.enrolled = new Map([[13, "live"]]);
    await choose({ timeBlock: "10:00~12:10" });
    expect(h.inserted[0].result).toBeNull();
    expect(cand().blockers).toEqual(["choice_differs", "already_enrolled"]);

    h.flags = { ...h.flags, alreadyEnrolled: [11] };
    h.enrolled = null;
    h.inserted = [];
    await choose();
    expect(h.inserted[0].result).toBeNull();

    h.enrolled = new Map([[11, "live"]]);
    h.flags = { ...h.flags, sameCapture: true };
    h.inserted = [];
    await choose();
    expect(h.inserted[0].result).toBeNull();

    h.flags = { ...h.flags, sameCapture: false };
    h.parsed = { ...JAN_LIVE, modeEvidence: null };
    h.inserted = [];
    await choose();
    expect(h.inserted[0].result).toBeNull();
    expect(h.staff.map((s) => s.title)).toEqual(Array(4).fill("새 등업신청 (수동)"));
  });

  it("수강증이 반을 못 가리키면(1월 반이 없는 시각) 까닭 문장을 남기고 강사에게", async () => {
    h.parsed = { ...JAN_LIVE, time: { start: "15:00", end: "17:10", minutes: 130, timeBlock: "15:00~17:10" } };
    await choose();
    expect(h.approvals).toEqual([]);
    expect(cand().blockers).toEqual(["no_match"]);
    expect(blockerLines(cand().blockers as string[], (cand().result as { reason: string }).reason)).toEqual(["650 15:00~17:10 에 열린 반이 없어요"]);
  });

  it("몇 월 과정인지 못 읽은 수강증은 고른 반이 같아도 강사에게 — 다음 달 수강증일 수 있다", async () => {
    h.parsed = { ...JAN_LIVE, startMonth: null };
    await choose({ term: "2027-01" });
    expect(h.approvals).toEqual([]);
  });

  it("긴급 스위치가 꺼져 있으면 · 정정 요청(같은 그림이 이미 승인)이면 · 판독을 못 했으면 등업하지 않는다", async () => {
    h.autoOn = false;
    await choose();
    expect(cand().autoOff).toBe("off");
    h.autoOn = true;
    h.approvedRows = [{ id: 5, file_path: "u1/r.png", file_hash: null, parsed: null }];
    h.inserted = [];
    await choose();
    expect(cand().correctionOf).toBe(5);
    h.approvedRows = [];
    h.ocrOk = false;
    h.inserted = [];
    await choose();
    expect(h.inserted[0].parsed).toBeNull();
    expect(h.approvals).toEqual([]);
  });

  it("승인 단계에서 막히면 검토 대기로 남고 스태프에게 새 신청으로 알린다", async () => {
    h.approveOk = false;
    const r = await choose();
    expect((r as { approved?: boolean }).approved).toBeUndefined();
    expect(h.approvals).toHaveLength(1);
    expect(h.staff.map((s) => s.title)).toEqual(["새 등업신청 (수동)"]);
  });
});

describe("수동 등업신청의 자동 승인 조건 (순수 함수)", () => {
  const quiet = { duplicateImage: false, staleCapture: false, sameCapture: false, alreadyEnrolled: [], decidedBefore: null } as const;
  const base = {
    parsed: { gates: { academy: true, brand: true }, brandExact: true, card: true, modeEvidence: "online" as const },
    nameMatches: true,
    flags: quiet,
  };

  it("고른 반과 찾은 반이 같은 묶음이면(순서 무관) 막는 것이 없다", () => {
    expect(manualAutoApproveBlockers({ ...base, matchedIds: [11], chosenIds: [11] })).toEqual([]);
    expect(manualAutoApproveBlockers({ ...base, matchedIds: [11, 12], chosenIds: [12, 11] })).toEqual([]);
  });

  it("못 찾았으면 no_match, 다르면 choice_differs — 다른 까닭은 자동 등업과 같다", () => {
    expect(manualAutoApproveBlockers({ ...base, matchedIds: null, chosenIds: [11] })).toEqual(["no_match"]);
    expect(manualAutoApproveBlockers({ ...base, matchedIds: [], chosenIds: [11] })).toEqual(["no_match"]);
    expect(manualAutoApproveBlockers({ ...base, matchedIds: [11], chosenIds: [11, 12] })).toEqual(["choice_differs"]);
    expect(manualAutoApproveBlockers({ ...base, matchedIds: [11], chosenIds: [13], nameMatches: false })).toEqual(["choice_differs", "name"]);
    expect(manualAutoApproveBlockers({ ...base, matchedIds: [11], chosenIds: [11], monthUnclear: true })).toEqual(["month_unclear"]);
  });
});
