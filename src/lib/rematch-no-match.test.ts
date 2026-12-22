import { beforeEach, describe, expect, it, vi } from "vitest";
import { retryableNoMatch } from "./held-receipt";

/**
 * 맞는 반이 없어서만 검토로 간 자동 접수를 반이 열릴 때 다시 맞춘다 (2026-12-22 Alan "이거 자동으로 되도록 설정해줘" —
 * 1월 650 월수금 12:30~14:40 불라방 수강증이 그 반이 열리기 전에 올라와 검토로 갔고, 반이 열려도 다시 맞추지 않았다).
 * 진짜 `rematchHeldVerifications` 를 작은 가짜 DB 로 돌린다. 학생 이름 · 사진은 없다 (지어낸 값).
 */

const h = vi.hoisted(() => ({
  rows: [] as Record<string, unknown>[],
  updates: [] as { id: unknown; candidates: unknown }[],
  approvals: [] as Record<string, unknown>[],
  messages: [] as Record<string, unknown>[],
  textbook: [] as unknown[],
  autoOn: true,
}));

const JAN = { year: 2027, month: 1 };
const DEC = { year: 2026, month: 12 };
const c650 = { id: 1, name: "650+ 왕기초반", program: "score", target_score: 650 };
const SECTIONS = [
  { id: 11, track: "mwf", time_block: "12:30~14:40", term: JAN, course: c650 },
  { id: 12, track: "ttf", time_block: "12:30~14:40", term: JAN, course: c650 },
  { id: 21, track: "mwf", time_block: "12:30~14:40", term: DEC, course: c650 },
];

vi.mock("@/lib/open-sections", () => ({ fetchOpenEnrollSections: async () => SECTIONS, fetchTwoWeekSlots: async () => [] }));
vi.mock("@/lib/auto-verify", () => ({ readAutoVerify: async () => (h.autoOn ? { on: true } : { on: false, reason: "꺼 둠" }) }));
vi.mock("@/lib/verify-flags", () => ({
  receiptFlags: async () => ({ duplicateImage: false, staleCapture: false, sameCapture: false, alreadyEnrolled: [], decidedBefore: null }),
}));
vi.mock("@/lib/approve-verification", () => ({
  approveVerificationWith: async (_a: unknown, input: Record<string, unknown>) => (h.approvals.push(input), { ok: true, status: "preliminary", termId: 2 }),
}));
vi.mock("@/lib/push", () => ({ notifyStaff: async () => {} }));
vi.mock("@/lib/textbook-guide", () => ({ sendTextbookNotice: async (_a: unknown, user: unknown) => void h.textbook.push(user) }));
vi.mock("@/lib/class-change-db", () => ({ planClassChangeFor: async () => null }));

/** 이 함수가 쓰는 것만 — 검토 대기 읽기(select · is · not · eq · order · range) · 기록 고치기(update · eq · is) · 알림함 넣기 */
function fakeAdmin() {
  return {
    from: (table: string) => {
      if (table === "student_messages") return { insert: async (row: Record<string, unknown>) => (h.messages.push(row), { error: null }) };
      const filters: ((r: Record<string, unknown>) => boolean)[] = [];
      let patch: unknown = null;
      const pick = (c: string, r: Record<string, unknown>) => (c === "candidates->hold" ? (r.candidates as Record<string, unknown> | null)?.hold ?? null : r[c] ?? null);
      const b = {
        select: () => b,
        is: (c: string, v: unknown) => (filters.push((r) => pick(c, r) === v), b),
        not: (c: string, _op: string, v: unknown) => (filters.push((r) => pick(c, r) !== v), b),
        eq: (c: string, v: unknown) => (filters.push((r) => r[c] === v), b),
        order: () => b,
        range: async () => ({ data: h.rows.filter((r) => filters.every((f) => f(r))), error: null, count: null }),
        update: (p: { candidates: unknown }) => ((patch = p.candidates), b),
        then: (resolve: (v: { error: null }) => unknown) => {
          const hit = h.rows.filter((r) => filters.every((f) => f(r)));
          for (const r of hit) h.updates.push({ id: r.id, candidates: patch });
          return Promise.resolve({ error: null }).then(resolve);
        },
      };
      return b;
    },
  };
}

const { rematchHeldVerifications } = await import("./rematch-held");

/** 1월 650 월수금 12:30~14:40 불라방 — 모든 칸을 읽은 수강증 (지어낸 값) */
const parsed = {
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
  program: "score",
  weeks: 4,
  time: { start: "12:30", end: "14:40", minutes: 130, timeBlock: "12:30~14:40" },
  courseMonth: null,
  startMonth: 1,
  capturedOn: "2026-12-17",
  capturedAt: "2026-12-17T13:38:11",
};
const row = (id: number, over: Record<string, unknown> = {}, cand: Record<string, unknown> = {}) => ({
  id,
  user_id: `u${id}`,
  source: "auto",
  result: null,
  file_hash: `h${id}`,
  parsed,
  candidates: { rule: "key-match", nameMatches: true, blockers: ["no_match"], result: { kind: "none", reason: "1월 12:30~14:40 반이 아직 없어요" }, ...cand },
  ...over,
});

beforeEach(() => {
  h.updates = [];
  h.approvals = [];
  h.messages = [];
  h.textbook = [];
  h.autoOn = true;
});

describe("맞는 반이 없어서만 검토로 간 수강증 — 반이 열리면 다시 맞춰 자동 등업 (2026-12-22)", () => {
  it("이제 1월 반이 있으면 그 반(12월 같은 시각 반이 아니라)에 불라방으로 배정하고 학생 · 교재 안내까지", async () => {
    h.rows = [row(1)];
    const r = await rematchHeldVerifications(fakeAdmin() as never);
    expect(r.approved).toBe(1);
    expect(h.approvals).toHaveLength(1);
    expect(h.approvals[0]).toMatchObject({ verificationId: 1, userId: "u1", sectionIds: [11], mode: "live" });
    expect((h.approvals[0].candidates as Record<string, unknown>).retriedFor).toBe(1);
    expect(h.messages[0]).toMatchObject({ user_id: "u1", title: "1월 예비등록이 완료됐어요" });
    expect(String(h.messages[0].body)).toContain("올려 주신 1월 수강증의 반이 열려 배정했어요");
    expect(h.textbook).toEqual(["u1"]);
  });

  it("다른 조건(이름 등)에도 걸렸던 것 · 수동 등업신청 · 받아 둔 것 · 이미 판정된 것은 건드리지 않는다", async () => {
    h.rows = [
      row(2, {}, { blockers: ["no_match", "name"] }),
      row(3, { source: "manual" }),
      row(4, {}, { hold: 1 }),
      row(5, { result: "rejected" }),
    ];
    await rematchHeldVerifications(fakeAdmin() as never);
    expect(h.approvals.map((a) => a.verificationId)).not.toContain(2);
    expect(h.approvals.map((a) => a.verificationId)).not.toContain(3);
    expect(h.approvals.map((a) => a.verificationId)).not.toContain(5);
    expect(h.updates.map((u) => u.id)).not.toContain(2);
    expect(h.updates.map((u) => u.id)).not.toContain(3);
  });

  it("아직도 맞는 반이 없으면 기록도 다시 쓰지 않는다", async () => {
    h.rows = [row(6, { parsed: { ...parsed, time: { start: "15:00", end: "16:00", minutes: 60, timeBlock: "15:00~16:00" } } })];
    const r = await rematchHeldVerifications(fakeAdmin() as never);
    expect(r.approved).toBe(0);
    expect(h.approvals).toHaveLength(0);
    expect(h.updates).toHaveLength(0);
  });

  it("긴급 스위치가 꺼져 있으면 배정하지 않고 찾은 반만 남긴다 — 스태프가 승인 화면에서 바로 고른다", async () => {
    h.autoOn = false;
    h.rows = [row(7)];
    await rematchHeldVerifications(fakeAdmin() as never);
    expect(h.approvals).toHaveLength(0);
    expect(h.updates).toHaveLength(1);
    expect(h.updates[0].candidates).toMatchObject({ result: { kind: "match", sectionIds: [11] }, blockers: [], autoOff: "꺼 둠" });
  });

  it("다시 맞출 것 고르기 — 자동 접수 · 받아 두지 않음 · 까닭이 '맞는 반 없음' 하나뿐", () => {
    expect(retryableNoMatch({ source: "auto", candidates: { blockers: ["no_match"] } })).toBe(true);
    expect(retryableNoMatch({ source: "auto", candidates: { blockers: ["no_match"], hold: 1 } })).toBe(false);
    expect(retryableNoMatch({ source: "auto", candidates: { blockers: ["no_match", "name"] } })).toBe(false);
    expect(retryableNoMatch({ source: "auto", candidates: { blockers: [] } })).toBe(false);
    expect(retryableNoMatch({ source: "manual", candidates: { blockers: ["no_match"] } })).toBe(false);
    expect(retryableNoMatch({ source: "auto", candidates: null })).toBe(false);
  });
});
