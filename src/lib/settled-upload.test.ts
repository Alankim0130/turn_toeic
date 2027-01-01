import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * 이미 그 반에 배정된 학생이 수강증을 **새로 캡처해** 또 올렸다 (수강증만 올리기) — 이름이나 카드 칸이 덜 읽혀 자동 등업이 막혀도
 * 검토 대기에 넣지 않고 바로 닫는다 (2027-01-02 Alan "중복신청 대상자가 이후 이미 자동등업이 되었다면, 신청대기 기록에서 없애달라고").
 * 진짜 `submitVerification` 을 작은 가짜 DB 로 돌린다. 학생 이름 · 사진은 없다 (지어낸 값).
 */

const h = vi.hoisted(() => ({
  parsed: {} as Record<string, unknown>,
  nameOk: true,
  flags: { duplicateImage: false, staleCapture: false, sameCapture: false, alreadyEnrolled: [] as number[], decidedBefore: null as string | null },
  enrolled: null as Map<number, string> | null,
  change: null as Record<string, unknown> | null,
  inserted: [] as Record<string, unknown>[],
  approvals: [] as Record<string, unknown>[],
  staff: [] as { title: string }[],
  replaced: 0,
}));

const JAN = { year: 2027, month: 1 };
const c650 = { id: 1, name: "650+ 왕기초반", program: "score", target_score: 650, course_type: "full" };
const SECTIONS = [
  { id: 11, track: "mwf", time_block: "12:30~14:40", subject: null, term: JAN, course: c650 },
  { id: 13, track: "mwf", time_block: "10:00~12:10", subject: null, term: JAN, course: c650 },
];

vi.mock("@/lib/utils", async (orig) => ({ ...(await orig<typeof import("./utils")>()), todayKST: () => "2027-01-02" }));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("next/server", () => ({ after: (fn: () => unknown) => void fn() }));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => ({ auth: { getUser: async () => ({ data: { user: { id: "u1" } } }) } }) }));
vi.mock("@/app/my/_lib/queries", () => ({ readMyOpenEnrollSections: async () => SECTIONS }));
vi.mock("@/lib/open-sections", () => ({ fetchTwoWeekSlots: async () => [] }));
vi.mock("@/lib/auto-verify", () => ({ readAutoVerify: async () => ({ on: true }) }));
vi.mock("@/lib/ocr", () => ({
  tesseractOcr: { name: "tesseract" },
  readReceiptText: async () => ({ ok: true, result: { engine: "tesseract", text: "수강증", raw: { confidence: 90 } } }),
}));
vi.mock("@/lib/receipt", async (orig) => ({
  ...(await orig<typeof import("./receipt")>()),
  parseReceipt: () => h.parsed,
  receiptHasName: () => h.nameOk,
  receiptStudentName: () => null,
}));
vi.mock("@/lib/verify-flags", () => ({ receiptFlags: async () => h.flags }));
vi.mock("@/lib/approve-verification", () => ({
  approveVerificationWith: async (_a: unknown, input: Record<string, unknown>) => (h.approvals.push(input), { ok: true, status: "active", termId: 2 }),
}));
vi.mock("@/lib/push", () => ({ notifyStaff: async (_k: string, p: { title: string }) => void h.staff.push(p) }));
vi.mock("@/lib/textbook-guide", () => ({ sendTextbookNotice: async () => null }));
vi.mock("@/lib/pending-receipts", () => ({ replacePendingReceipts: async () => void h.replaced++, activeEnrollmentModes: async () => h.enrolled }));
vi.mock("@/lib/class-change-db", () => ({ planClassChangeFor: async () => h.change }));

function fakeAdmin() {
  return {
    storage: {
      from: () => ({
        list: async () => ({ data: [{ name: "r.png" }], error: null }),
        download: async () => ({ data: { type: "image/png", arrayBuffer: async () => new Uint8Array([1, 2, 3]).buffer }, error: null }),
      }),
    },
    from: () => {
      let row: Record<string, unknown> | null = null;
      const b = {
        select: () => b,
        eq: () => b,
        is: () => b,
        maybeSingle: async () => ({ data: { name: "○○○" }, error: null }),
        insert: (r: Record<string, unknown>) => ((row = r), b),
        single: async () => (h.inserted.push(row!), { data: { id: 77 }, error: null }),
        then: (resolve: (v: unknown) => unknown) => Promise.resolve({ data: [], error: null }).then(resolve),
      };
      return b;
    },
  };
}
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => fakeAdmin() }));

/** 1월 650 월수금 12:30~14:40 현장 — 모든 칸을 읽은 수강증 (지어낸 값) */
const JAN_ONSITE = {
  text: "수강증",
  compact: "역전토익수강증".repeat(20),
  gates: { academy: true, brand: true },
  mode: "onsite",
  modeEvidence: "room",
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
  courseMonth: 1,
  startMonth: 1,
  tuition: null,
  warnings: [],
  capturedOn: "2027-01-02",
  capturedAt: "2027-01-02T09:00:00",
};

const { submitVerification } = await import("@/app/my/verify/actions");
const upload = () => submitVerification({ filePath: "u1/r.png" });
const cand = () => h.inserted[0].candidates as Record<string, unknown>;

beforeEach(() => {
  h.parsed = { ...JAN_ONSITE };
  h.nameOk = true;
  h.flags = { duplicateImage: false, staleCapture: false, sameCapture: false, alreadyEnrolled: [11], decidedBefore: null };
  h.enrolled = new Map([[11, "onsite"]]);
  h.change = null;
  h.inserted = [];
  h.approvals = [];
  h.staff = [];
  h.replaced = 0;
});

describe("수강증만 올리기 — 가리키는 반에 이미 배정된 학생의 새 캡처", () => {
  it("이름이 덜 읽혀 자동 등업이 막혔어도 검토 대기에 넣지 않고 바로 닫는다 — 강사에게 알리지 않는다", async () => {
    h.nameOk = false;
    const r = await upload();
    expect(r).toEqual({ ok: true, alreadyApproved: true });
    expect(h.inserted[0]).toMatchObject({ source: "auto", result: "closed", reject_reason: "이미 그 반에 배정돼 있어요" });
    expect(cand().blockers).toEqual(["name", "already_enrolled"]);
    expect(h.approvals).toEqual([]);
    expect(h.staff).toEqual([]);
    expect(h.replaced).toBe(0);
  });

  it("반을 바꾼 것인지 기계가 가리지 못한 때(강사에게 넘기던 것)도 — 가리키는 반에 이미 있으면 닫는다", async () => {
    h.change = { kind: "review", reason: "지금 배정을 읽지 못했어요" };
    expect(await upload()).toEqual({ ok: true, alreadyApproved: true });
    expect(h.inserted[0].result).toBe("closed");
  });

  it("다른 막힘이 없으면 예전처럼 새 수강증으로 옮겨 등업한다 (닫지 않는다)", async () => {
    h.change = { kind: "replace", absorb: [], remove: [], insert: [], orders: [], receipts: [] };
    const r = await upload();
    expect(r).toMatchObject({ ok: true, approved: true });
    expect(h.inserted[0].result).toBeNull();
    expect(h.approvals).toHaveLength(1);
  });

  it("닫지 않는 것 — 수강 방식이 다르다 · 가리키는 반에 배정이 없다 · 지금 배정을 못 읽었다 · 다른 계정과 같은 파일", async () => {
    h.nameOk = false;
    h.enrolled = new Map([[11, "live"]]);
    await upload();
    expect(h.inserted[0].result).toBeNull();

    // 그 달 다른 반(10:00)에만 있다 — 이 수강증의 반(12:30)은 새 반이다
    h.flags = { ...h.flags, alreadyEnrolled: [13] };
    h.enrolled = new Map([[13, "onsite"]]);
    h.inserted = [];
    await upload();
    expect(h.inserted[0].result).toBeNull();

    h.flags = { ...h.flags, alreadyEnrolled: [11] };
    h.enrolled = null;
    h.inserted = [];
    await upload();
    expect(h.inserted[0].result).toBeNull();

    h.enrolled = new Map([[11, "onsite"]]);
    h.flags = { ...h.flags, duplicateImage: true };
    h.inserted = [];
    await upload();
    expect(h.inserted[0].result).toBeNull();
    expect(h.staff).toHaveLength(4);
    expect(h.replaced).toBe(4);
  });
});
