import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { CHAT_LOG_DAYS, askerOf, conversationOf, groupChatLogs, saveChatLog, type ChatLogView } from "./chat-log";
import { NAV_ADMIN, canEnterAdminPath } from "./site";

/**
 * 수업 도우미 대화 기록 (2026-12-09 Alan — "대화내용은 강사가 직접확인할 수 있으면 좋겠어. 주로 어떤것들을 물어봤고 어떻게 답변했는지 알아야지 수정이 가능해서").
 * 누가 물었는지 없이 질문 · 답 · 갈래만, 90일, 강사 · 관리자만 본다.
 */

const read = (f: string) => readFileSync(f, "utf8");

describe("묻는 사람 갈래 · 대화 묶음 값", () => {
  it("로그인 안 함 = 방문자, 직원(조교 포함) = 강사 · 관리자, 반이 있으면 수강생, 그 밖 = 회원", () => {
    expect(askerOf({ signedIn: false, role: null, hasClass: false })).toBe("visitor");
    for (const role of ["admin", "instructor", "assistant"]) expect(askerOf({ signedIn: true, role, hasClass: true })).toBe("staff");
    expect(askerOf({ signedIn: true, role: "student", hasClass: true })).toBe("student");
    expect(askerOf({ signedIn: true, role: "member", hasClass: false })).toBe("member");
    expect(askerOf({ signedIn: true, role: null, hasClass: false })).toBe("member");
  });

  it("묶음 값은 무작위 uuid 만 — 그 밖은 묶지 않는다", () => {
    expect(conversationOf({ conversation: "3F2B6C1E-8A4D-4C2B-9E1F-0A1B2C3D4E5F" })).toBe("3f2b6c1e-8a4d-4c2b-9e1f-0a1b2c3d4e5f");
    for (const v of ["", "u-1", "x".repeat(36), 123, null]) expect(conversationOf({ conversation: v })).toBeNull();
    expect(conversationOf(null)).toBeNull();
  });
});

describe("적기 — 한 줄 넣고 90일 지난 줄을 지운다", () => {
  it("넣는 값은 잘라 넣고, 지우는 기준은 90일 전", async () => {
    const calls: unknown[] = [];
    const admin = {
      from: () => ({
        insert: async (row: unknown) => {
          calls.push(["insert", row]);
          return { error: null };
        },
        delete: () => ({
          lt: async (col: string, v: string) => {
            calls.push(["delete", col, v]);
            return { error: null };
          },
        }),
      }),
    };
    const now = new Date("2027-01-10T00:00:00Z");
    const ok = await saveChatLog(admin as never, { conversation: null, turn: 99, asker: "visitor", question: "가".repeat(600), answer: "답", outcome: "ok" }, now);
    expect(ok).toBe(true);
    const [, row] = calls[0] as [string, { question: string; turn: number }];
    expect(row.question).toHaveLength(500);
    expect(row.turn).toBe(40);
    expect(calls[1]).toEqual(["delete", "created_at", new Date(now.getTime() - CHAT_LOG_DAYS * 86400_000).toISOString()]);
  });

  it("적지 못하면 false — 지우지도 않는다 (답은 이미 갔다)", async () => {
    let deleted = false;
    const admin = {
      from: () => ({
        insert: async () => ({ error: { code: "42501", message: "denied" } }),
        delete: () => ({
          lt: async () => {
            deleted = true;
            return { error: null };
          },
        }),
      }),
    };
    expect(await saveChatLog(admin as never, { conversation: null, turn: 1, asker: "visitor", question: "q", answer: "a", outcome: "ok" })).toBe(false);
    expect(deleted).toBe(false);
  });
});

describe("관리자 화면 묶음", () => {
  const row = (id: number, created_at: string, conversation: string | null, question = `q${id}`): ChatLogView => ({
    id,
    created_at,
    conversation,
    turn: 1,
    asker: "visitor",
    question,
    answer: "a",
    outcome: "ok",
  });

  it("같은 창의 질문은 한 카드(물은 순서), 카드는 마지막 질문이 새로운 순, 묶음 값 없는 줄은 저마다", () => {
    const groups = groupChatLogs([
      row(4, "2026-12-09T05:00:00Z", "a"),
      row(3, "2026-12-09T04:00:00Z", null),
      row(2, "2026-12-09T03:00:00Z", "b"),
      row(1, "2026-12-09T02:00:00Z", "a"),
    ]);
    expect(groups.map((g) => g.items.map((i) => i.id))).toEqual([[1, 4], [3], [2]]);
  });
});

describe("DB · 화면 · 방침", () => {
  it("표 — RLS · 강사 · 관리자만 조회 · 학생 화면에서 쓰기 없음 · 누가 물었는지 칸이 없다", () => {
    const sql = read("supabase/migrations/20261209120000_chat_logs.sql");
    expect(sql).toContain("alter table public.chat_logs enable row level security;");
    expect(sql).toContain("revoke all on public.chat_logs from public, anon, authenticated;");
    expect(sql).toContain("grant select on public.chat_logs to authenticated;");
    expect(sql).toMatch(/for select to authenticated using \(\(select private\.is_staff\(\)\)\)/);
    expect(sql).not.toMatch(/grant (insert|update|delete|all)[^;]*to authenticated/);
    expect(sql).not.toMatch(/user_id|ip\b|phone|email|name text/);
  });

  it("화면 — 강사 · 관리자만 (조교 메뉴 · 입구에 없다), requireStaff", () => {
    const item = NAV_ADMIN.find((n) => n.href === "/admin/chat-logs");
    expect(item?.crew).toBeUndefined();
    expect(canEnterAdminPath("assistant", "/admin/chat-logs")).toBe(false);
    expect(canEnterAdminPath("instructor", "/admin/chat-logs")).toBe(true);
    expect(read("src/app/admin/chat-logs/page.tsx")).toMatch(/await requireStaff\(\);/);
  });

  it("챗봇 창 · 개인정보처리방침이 90일 보관을 알린다 (저장하지 않는다는 말은 없다)", () => {
    const w = read("src/components/chat/ChatWidget.tsx");
    expect(w).toContain(`${CHAT_LOG_DAYS}일 동안`);
    expect(w).not.toContain("저장하지 않아요");
    const p = read("src/app/(public)/privacy/page.tsx");
    expect(p).toContain("수업 도우미(챗봇)에 물은 것");
    expect(p).toContain(`<b className="text-ink">${CHAT_LOG_DAYS}일</b>이 지나면 자동으로 지웁니다`);
    expect(p).not.toContain("대화는 이 사이트에 저장하지 않습니다");
  });
});
