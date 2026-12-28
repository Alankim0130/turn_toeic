import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * 다시보기 조회는 **DB 에서 내 반으로 좁힌다** (2026-12-28 운영 — 12월 다시보기가 오후 4시부터 보였다 안 보였다 하다 통째로 사라졌다).
 * 예전에는 녹화본 표 전체를 읽어 화면에서 걸렀다 — 정책이 줄마다 권한 함수를 돌려 녹화본이 쌓일수록 느려졌고, 실패하면 빈 목록이었다.
 * 진짜 `getMyReplays` 를 가짜 Supabase 로 돌린다.
 */

const h = vi.hoisted(() => ({
  calls: [] as { table: string; filters: [string, unknown][] }[],
  ids: [11] as number[] | null,
  sections: [{ id: 11, term_id: 7 }] as Record<string, unknown>[],
  pairs: [] as { recorded_id: number; source_id: number }[],
  includes: [] as { section_id: number; included_id: number }[],
  sessions: [{ id: 101, section_id: 11 }, { id: 102, section_id: 11 }, { id: 201, section_id: 21 }] as { id: number; section_id: number }[],
  replays: [] as Record<string, unknown>[],
  failTable: null as string | null,
}));

function fakeClient() {
  return {
    rpc: async (name: string) => {
      if (name === "my_section_ids") return h.ids ? { data: h.ids, error: null } : { data: null, error: { message: "x" } };
      if (name === "term_recorded_pairs") return { data: h.pairs, error: null };
      if (name === "term_section_includes") return { data: h.includes, error: null };
      return { data: null, error: null };
    },
    from: (table: string) => {
      const call = { table, filters: [] as [string, unknown][] };
      h.calls.push(call);
      const rows = () => {
        if (table === "class_sections") return h.sections;
        if (table === "session_dates") return h.sessions;
        if (table === "replays") return h.replays;
        return [];
      };
      const apply = () => {
        let out = rows();
        for (const [col, vals] of call.filters) out = out.filter((r) => (vals as unknown[]).includes(r[col]));
        return out;
      };
      const result = () =>
        h.failTable === table ? { data: null, error: { message: "canceling statement due to statement timeout" }, count: null } : { data: apply(), error: null, count: apply().length };
      const b = {
        select: () => b,
        in: (col: string, vals: unknown[]) => (call.filters.push([col, vals]), b),
        gte: () => b,
        eq: () => b,
        order: () => b,
        range: async () => result(),
        then: (resolve: (v: unknown) => unknown) => Promise.resolve(result()).then(resolve),
      };
      return b;
    },
  };
}

vi.mock("@/lib/supabase/server", () => ({ createClient: async () => fakeClient() }));
vi.mock("@/lib/auth", () => ({ getSessionUser: async () => ({ id: "u1" }) }));

const { getMyReplays, getMyLiveCards } = await import("@/app/my/_lib/queries");

const replay = (id: number, sessionId: number, sectionId: number, at: string) => ({
  id,
  session_date_id: sessionId,
  video_url: `https://youtu.be/v${id}`,
  published_at: at,
  part: null,
  session: { id: sessionId, seq: 1, date: "2026-12-10", start_time: "10:00", end_time: "11:00", section: { id: sectionId } },
});

beforeEach(() => {
  h.calls = [];
  h.ids = [11];
  h.sections = [{ id: 11, term_id: 7 }];
  h.pairs = [];
  h.includes = [];
  h.failTable = null;
  h.replays = [replay(1, 101, 11, "2026-12-10T03:00:00Z"), replay(2, 102, 11, "2026-12-12T03:00:00Z"), replay(3, 201, 21, "2026-12-12T03:00:00Z")];
});

describe("다시보기 — DB 에서 내 반의 회차로 좁혀 읽는다 (2026-12-28)", () => {
  it("녹화본 표는 내 반 회차 id 로만 묻는다 — 전체를 읽지 않는다", async () => {
    const { rows, failed } = await getMyReplays();
    expect(failed).toBe(false);
    expect(rows.map((r) => r.id)).toEqual([2, 1]); // 최근 것이 먼저
    const replayCalls = h.calls.filter((c) => c.table === "replays");
    expect(replayCalls.length).toBeGreaterThan(0);
    for (const c of replayCalls) expect(c.filters.some(([col]) => col === "session_date_id")).toBe(true);
    const sessionCalls = h.calls.filter((c) => c.table === "session_dates");
    expect(sessionCalls[0].filters).toEqual([["section_id", [11]]]);
  });

  it("저녁 반 학생은 오전 짝 반(과 그 안의 시간 단위 반)의 녹화본도 받는다", async () => {
    h.pairs = [{ recorded_id: 11, source_id: 20 }];
    h.includes = [{ section_id: 20, included_id: 21 }];
    const { rows } = await getMyReplays();
    expect(rows.map((r) => r.id).sort()).toEqual([1, 2, 3]);
  });

  it("읽다 실패하면(시간 초과) 빈 목록이 아니라 실패라고 알린다 — 화면이 '아직 안 올라왔어요' 대신 다시 열어 보게 한다", async () => {
    h.failTable = "replays";
    expect((await getMyReplays()).failed).toBe(true);
    h.failTable = "session_dates";
    expect((await getMyReplays()).failed).toBe(true);
  });

  it("배정이 없으면 빈 목록 · 내 반을 못 정하면 예전처럼 RLS 가 주는 대로", async () => {
    h.ids = [];
    expect(await getMyReplays()).toEqual({ rows: [], failed: false });
    h.ids = null;
    h.calls = [];
    const { rows } = await getMyReplays();
    expect(rows).toHaveLength(3);
    expect(h.calls.find((c) => c.table === "replays")?.filters).toEqual([]);
  });
});

describe("불라방 링크도 DB 에서 내 반으로 좁혀 읽는다 (2026-12-28 — 다시보기와 같은 까닭)", () => {
  it("상시 링크는 내 반 id 로, 회차 링크는 내 반의 오늘부터 회차 id 로만 묻는다", async () => {
    await getMyLiveCards();
    const standing = h.calls.filter((c) => c.table === "section_live_links");
    const perSession = h.calls.filter((c) => c.table === "session_live_links");
    expect(standing).toHaveLength(1);
    expect(standing[0].filters).toEqual([["section_id", [11]]]);
    expect(h.calls.find((c) => c.table === "session_dates")?.filters).toEqual([["section_id", [11]]]);
    expect(perSession.length).toBeGreaterThan(0);
    for (const c of perSession) expect(c.filters.some(([col]) => col === "session_date_id")).toBe(true);
  });

  it("배정이 없으면 링크 표를 읽지 않는다", async () => {
    h.ids = [];
    expect(await getMyLiveCards()).toEqual([]);
    expect(h.calls.some((c) => c.table === "section_live_links" || c.table === "session_live_links")).toBe(false);
  });
});
