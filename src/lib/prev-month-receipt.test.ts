import { beforeEach, describe, expect, it, vi } from "vitest";
import { hasMonth, prevMonthToAsk } from "./prev-month-receipt";

/**
 * 동시등록 학생이 2월 수강증만 올리면 2월 것은 받아 두고 "1월 수강증을 올려 주세요" (2026-12-29 Alan).
 * 진짜 `submitVerification` 을 작은 가짜 DB 로 돌린다. 학생 이름 · 사진은 없다 (지어낸 값).
 */

const h = vi.hoisted(() => ({
  enrollments: [] as Record<string, unknown>[],
  pending: [] as Record<string, unknown>[],
  readFails: false,
  inserted: [] as Record<string, unknown>[],
}));

const DEC = { year: 2026, month: 12 };
const JAN = { year: 2027, month: 1 };
const c650 = { id: 1, name: "650+ 왕기초반", program: "score", target_score: 650, course_type: "full" };
const SECTIONS = [
  { id: 11, track: "mwf", time_block: "12:30~14:40", subject: null, term: JAN, course: c650 },
  { id: 21, track: "mwf", time_block: "12:30~14:40", subject: null, term: DEC, course: c650 },
];

vi.mock("@/lib/utils", async (orig) => ({ ...(await orig<typeof import("./utils")>()), todayKST: () => "2026-12-29" }));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("next/server", () => ({ after: () => {} }));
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
  parseReceipt: () => FEB_RECEIPT,
  receiptHasName: () => true,
  receiptStudentName: () => null,
}));
vi.mock("@/lib/verify-flags", () => ({
  receiptFlags: async () => ({ duplicateImage: false, staleCapture: false, sameCapture: false, alreadyEnrolled: [], decidedBefore: null }),
}));
vi.mock("@/lib/approve-verification", () => ({ approveVerificationWith: async () => ({ ok: false, error: "부르면 안 된다" }) }));
vi.mock("@/lib/push", () => ({ notifyStaff: async () => {} }));
vi.mock("@/lib/textbook-guide", () => ({ sendTextbookNotice: async () => null }));
vi.mock("@/lib/pending-receipts", () => ({ replacePendingReceipts: async () => {}, activeEnrollmentModes: async () => null }));
vi.mock("@/lib/class-change-db", () => ({ planClassChangeFor: async () => null }));

function fakeAdmin() {
  return {
    storage: {
      from: () => ({
        list: async () => ({ data: [{ name: "r.png" }], error: null }),
        download: async () => ({ data: { type: "image/png", arrayBuffer: async () => new Uint8Array([1, 2, 3]).buffer }, error: null }),
      }),
    },
    from: (table: string) => {
      const fail = { data: null, error: { message: "timeout" } };
      let row: Record<string, unknown> | null = null;
      const b = {
        select: () => b,
        eq: () => b,
        is: () => b,
        maybeSingle: async () => ({ data: { name: "○○○" }, error: null }),
        insert: (r: Record<string, unknown>) => ((row = r), b),
        single: async () => (h.inserted.push(row!), { data: { id: 77 }, error: null }),
        then: (resolve: (v: unknown) => unknown) => {
          if (table === "enrollments") return Promise.resolve(h.readFails ? fail : { data: h.enrollments, error: null }).then(resolve);
          if (table === "enrollment_verifications") return Promise.resolve(h.readFails ? fail : { data: h.pending, error: null }).then(resolve);
          return Promise.resolve({ data: [], error: null }).then(resolve);
        },
      };
      return b;
    },
  };
}
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => fakeAdmin() }));

/** 2월 650 월수금 12:30~14:40 — 다 읽은 수강증 (지어낸 값) */
const FEB_RECEIPT = {
  text: "수강증",
  compact: "역전토익수강증".repeat(20),
  gates: { academy: true, brand: true },
  mode: "onsite",
  modeEvidence: "tba",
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
  courseMonth: 2,
  startMonth: 2,
  tuition: null,
  warnings: [],
  capturedOn: "2026-12-28",
  capturedAt: "2026-12-28T21:00:00",
};

const { submitVerification } = await import("@/app/my/verify/actions");

beforeEach(() => {
  h.enrollments = [];
  h.pending = [];
  h.readFails = false;
  h.inserted = [];
});

describe("동시등록 — 2월 수강증만 올리면 받아 두고 1월 수강증을 올려 달라고 한다 (2026-12-29 Alan)", () => {
  it("1월 반도 1월 수강증도 없으면 askMonth 1 — 2월 것은 그대로 받아 둔다", async () => {
    const r = await submitVerification({ filePath: "u1/r.png" });
    expect(r).toMatchObject({ ok: true, held: { month: 2, askMonth: 1 } });
    expect((h.inserted[0].candidates as Record<string, unknown>).hold).toBe(2);
  });

  it("1월 반에 이미 배정됐거나(예비 포함) · 확인 중인 1월 수강증이 있으면 묻지 않는다", async () => {
    h.enrollments = [{ section: { term: { month: 1 } }, order: { status: "preliminary" } }];
    expect((await submitVerification({ filePath: "u1/r.png" })) as { held?: { askMonth?: number } }).toMatchObject({ held: { month: 2 } });
    expect(((await submitVerification({ filePath: "u1/r.png" })) as { held?: { askMonth?: number } }).held?.askMonth).toBeUndefined();
    h.enrollments = [];
    h.pending = [{ parsed: { courseMonth: 1 }, candidates: {} }];
    expect(((await submitVerification({ filePath: "u1/r.png" })) as { held?: { askMonth?: number } }).held?.askMonth).toBeUndefined();
  });

  it("배정 · 수강증을 읽지 못하면 묻지 않는다 (안내만 빠진다 — 접수는 그대로)", async () => {
    h.readFails = true;
    const r = (await submitVerification({ filePath: "u1/r.png" })) as { held?: { month: number; askMonth?: number } };
    expect(r.held?.month).toBe(2);
    expect(r.held?.askMonth).toBeUndefined();
  });
});

describe("묻는 달 · 있는지 보기 (순수 함수)", () => {
  it("그다음 달 수강증일 때만 앞 달을 묻는다 — 다음 달 수강증이면 앞 달은 이번 달이다", () => {
    expect(prevMonthToAsk(2, "2026-12-29")).toBe(1);
    expect(prevMonthToAsk(1, "2026-12-29")).toBeNull();
    expect(prevMonthToAsk(3, "2027-01-20")).toBe(2);
    expect(prevMonthToAsk(1, "2026-11-20")).toBe(12);
    expect(prevMonthToAsk(12, "2026-12-01")).toBeNull();
  });

  it("그 달 배정은 예비 · 수강 중만, 끝난 등록은 없는 것", () => {
    const at = (month: number, status: string) => ({ section: { term: { month } }, order: { status } });
    expect(hasMonth(1, [at(1, "active")], [])).toBe(true);
    expect(hasMonth(1, [at(1, "expired"), at(12, "active")], [])).toBe(false);
    expect(hasMonth(1, [], [{ parsed: null, candidates: { hold: 1 } }])).toBe(true);
    expect(hasMonth(1, [], [{ parsed: { startMonth: 2 }, candidates: {} }])).toBe(false);
  });
});
