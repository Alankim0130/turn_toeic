import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

/** `GET /api/chat/schedule` — 수업 도우미 일정표 그림의 자료 (2026-12-10 Alan "강사가 설정한 일정표 그걸 이미지형태 그대로 보여주는건 안될까?") */

const h = vi.hoisted(() => ({ fail: false, calls: 0 }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({}) }));
vi.mock("@/lib/chat-context", () => ({
  loadChatTerms: async () => {
    h.calls += 1;
    if (h.fail) throw new Error("boom");
    return [
      { year: 2026, month: 12, opens: "2026-12-01", closes: "2026-12-31", mwf: ["2026-12-02"], ttf: [], lectures: [], slots: [] },
      { year: 2027, month: 1, opens: "2027-01-04", closes: "2027-01-31", mwf: ["2027-01-04"], ttf: ["2027-01-05"], lectures: [], slots: [] },
    ];
  },
}));

const { GET } = await import("@/app/api/chat/schedule/route");
const get = (q: string) => GET(new NextRequest(`http://winner.test/api/chat/schedule${q}`));

beforeEach(() => {
  h.fail = false;
  h.calls = 0;
});

describe("/api/chat/schedule", () => {
  it("챗봇과 같은 두 달만 — 그 달 자료를 5분 캐시로", async () => {
    const res = await get("?month=2027-01");
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toContain("s-maxage=300");
    const { term } = await res.json();
    expect(term).toMatchObject({ year: 2027, month: 1, opens: "2027-01-04", ttf: ["2027-01-05"] });
  });

  it("다른 달은 404 · 이상한 달은 400(읽지도 않는다) · 못 읽으면 503", async () => {
    expect((await get("?month=2027-03")).status).toBe(404);
    expect((await get("?month=2027-1")).status).toBe(400);
    expect((await get("")).status).toBe(400);
    expect(h.calls).toBe(1);
    h.fail = true;
    expect((await get("?month=2027-01")).status).toBe(503);
  });
});
