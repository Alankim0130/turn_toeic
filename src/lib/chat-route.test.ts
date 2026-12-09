import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

/**
 * `/api/chat` — 수업 도우미 챗봇 (2026-12-09). 진짜 라우트를 돌린다 — Supabase · 자료 읽기 · Claude SDK 만 가짜다.
 * 키가 없으면 거절 · 다른 사이트에서 부르면 거절 · 하루 한도 · 자료를 못 읽으면 답하지 않음 · 답은 글자로 흘려 보냄 · 학생 이름은 보내지 않음.
 */

type Params = { model: string; system: { text: string; cache_control?: unknown }[]; messages: unknown[]; output_config?: unknown };
const h = vi.hoisted(() => ({
  user: null as { id: string } | null,
  quota: { data: true, error: null } as { data: boolean | null; error: { message: string } | null },
  rpcArgs: [] as Record<string, unknown>[],
  termsError: false,
  mine: null as unknown,
  params: null as unknown,
  chunks: ["1월 개강은 ", "1/4(월)이에요."],
  stop: "end_turn",
  fail: false,
}));

vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({ auth: { getUser: async () => ({ data: { user: h.user } }) } }),
}));
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    rpc: async (_name: string, args: Record<string, unknown>) => {
      h.rpcArgs.push(args);
      return h.quota;
    },
  }),
}));
vi.mock("@/lib/chat-context", () => ({
  loadChatTerms: async () => {
    if (h.termsError) throw new Error("boom");
    return [{ year: 2027, month: 1, opens: "2027-01-04", closes: "2027-01-31", mwf: ["2027-01-04"], ttf: [], lectures: [], slots: [] }];
  },
  loadMyClass: async () => h.mine,
}));
vi.mock("@anthropic-ai/sdk", () => {
  class APIError extends Error {
    status = 500;
  }
  class Anthropic {
    static APIError = APIError;
    messages = {
      stream: (params: unknown) => {
        h.params = params;
        return {
          async *[Symbol.asyncIterator]() {
            for (const text of h.chunks) yield { type: "content_block_delta", delta: { type: "text_delta", text } };
            if (h.fail) throw new APIError("overloaded");
          },
          finalMessage: async () => ({ stop_reason: h.stop }),
          abort: () => {},
        };
      },
    };
  }
  return { default: Anthropic };
});

const { POST } = await import("@/app/api/chat/route");

const ask = (body: unknown, headers: Record<string, string> = {}) =>
  POST(
    new NextRequest("http://winner.test/api/chat", {
      method: "POST",
      headers: { "content-type": "application/json", host: "winner.test", "x-forwarded-for": "1.2.3.4", ...headers },
      body: typeof body === "string" ? body : JSON.stringify(body),
    }),
  );
const one = { messages: [{ role: "user", content: "1월 개강일이 언제예요?" }] };

beforeEach(() => {
  vi.stubEnv("ANTHROPIC_API_KEY", "test-key");
  h.user = null;
  h.quota = { data: true, error: null };
  h.rpcArgs = [];
  h.termsError = false;
  h.mine = null;
  h.params = null;
  h.chunks = ["1월 개강은 ", "1/4(월)이에요."];
  h.stop = "end_turn";
  h.fail = false;
});
afterEach(() => vi.unstubAllEnvs());

describe("/api/chat — 수업 도우미", () => {
  it("방문자 질문 → 그 달 자료로 Claude Haiku 5.5 에 묻고 답을 글자로 흘려 보낸다", async () => {
    const res = await ask(one);
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toContain("text/plain");
    expect(await res.text()).toBe("1월 개강은 1/4(월)이에요.");
    const p = h.params as Params;
    expect(p.model).toBe("claude-haiku-5-5");
    expect(p.output_config).toEqual({ effort: "low" });
    expect(p.system[0].text).toContain("## 2027년 1월 (개강 1/4(월) · 종강 1/31(일))");
    expect(p.system[0].cache_control).toEqual({ type: "ephemeral" });
    expect(p.system[1].text).toContain("로그인하지 않은 방문자");
    expect(p.messages).toEqual([{ role: "user", content: "1월 개강일이 언제예요?" }]);
    // 방문자 한도 — IP 를 가린 열쇠(원래 IP 는 보내지 않는다)
    expect(h.rpcArgs[0]).toMatchObject({ p_limit: 60, p_global_limit: 3000 });
    expect(String(h.rpcArgs[0].p_key)).toMatch(/^ip:[0-9a-f]{32}$/);
    expect(String(h.rpcArgs[0].p_key)).not.toContain("1.2.3.4");
  });

  it("로그인한 학생 — 계정 한도 · 본인의 반을 자료에 붙인다 (이름은 없다)", async () => {
    h.user = { id: "u-1" };
    h.mine = { summary: ["2027년 1월 예비등록(개강 전) — 850+ 문제마스터 주5일 15:40~17:00 (불라방)"], days: [] };
    await (await ask(one)).text();
    expect(h.rpcArgs[0]).toMatchObject({ p_key: "u:u-1", p_limit: 40 });
    const p = h.params as Params;
    expect(p.system[1].text).toContain("850+ 문제마스터 주5일 15:40~17:00 (불라방)");
  });

  it("키가 없으면 거절(503) — 한도도 세지 않는다", async () => {
    vi.stubEnv("ANTHROPIC_API_KEY", "");
    const res = await ask(one);
    expect(res.status).toBe(503);
    expect((await res.json()).error).toContain("준비 중");
    expect(h.rpcArgs).toHaveLength(0);
  });

  it("다른 사이트에서 부르면 거절 · 잘못된 몸 · 너무 긴 질문은 400", async () => {
    expect((await ask(one, { origin: "https://evil.example" })).status).toBe(403);
    expect((await ask("not json")).status).toBe(400);
    expect((await ask({ messages: [{ role: "user", content: "가".repeat(501) }] })).status).toBe(400);
    expect(h.params).toBeNull();
  });

  it("하루 한도를 넘으면 429 · 한도를 세지 못하면 거절(503) — 둘 다 Claude 를 부르지 않는다", async () => {
    h.quota = { data: false, error: null };
    expect((await ask(one)).status).toBe(429);
    h.quota = { data: null, error: { message: "db down" } };
    expect((await ask(one)).status).toBe(503);
    expect(h.params).toBeNull();
  });

  it("그 달 자료를 못 읽으면 답하지 않는다 — 빈 자료로 '일정이 없다' 고 답하지 않게", async () => {
    h.termsError = true;
    const res = await ask(one);
    expect(res.status).toBe(503);
    expect(h.params).toBeNull();
  });

  it("답하기를 거절하면 · 도중에 끊기면 안내를 이어 붙인다", async () => {
    h.chunks = [];
    h.stop = "refusal";
    expect(await (await ask(one)).text()).toContain("카카오톡 상담");
    h.chunks = ["1월 개강은 "];
    h.stop = "end_turn";
    h.fail = true;
    expect(await (await ask(one)).text()).toBe("1월 개강은 \n(답을 끝까지 만들지 못했어요. 잠시 뒤 다시 물어봐 주세요.)");
  });
});
