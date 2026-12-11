import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/supabase/database.types";

/**
 * **수업 도우미 대화 기록** (2026-12-09 Alan — "대화내용은 강사가 직접확인할 수 있으면 좋겠어. 주로 어떤것들을 물어봤고 어떻게 답변했는지
 * 알아야지 수정이 가능해서"). 표는 `public.chat_logs`(마이그레이션 20261209120000), 보는 곳은 `/admin/chat-logs`(강사 · 관리자).
 *
 * - **누가 물었는지는 남기지 않는다** — 묻는 사람의 갈래만(방문자 · 회원 · 수강생 · 강사). 같은 창의 질문은 화면이 만든 무작위 값으로 묶는다.
 * - 쓰기는 서버(service_role)만, `/api/chat` 이 답을 다 보낸 뒤(`after`) 적는다 — 답이 늦어지지 않게. 적지 못해도 답은 이미 갔다.
 * - **90일이 지난 줄은 적을 때마다 지운다** — 개인정보처리방침 · 챗봇 창 안내와 같은 기간 (바꾸면 셋 다).
 */

export const CHAT_LOG_DAYS = 90;

export type ChatAsker = "visitor" | "member" | "student" | "staff";
export type ChatOutcome = "ok" | "refusal" | "error";

export const ASKER_LABEL: Record<ChatAsker, string> = { visitor: "방문자", member: "회원", student: "수강생", staff: "강사 · 관리자" };
export const OUTCOME_LABEL: Record<ChatOutcome, string> = { ok: "답함", refusal: "답하지 않음", error: "끊김" };

const STAFF_ROLES = new Set(["admin", "instructor", "assistant"]);

/** 묻는 사람의 갈래 — 로그인 안 함 · 직원 · 반이 있는 학생 · 그 밖의 회원 */
export function askerOf(opts: { signedIn: boolean; role: string | null; hasClass: boolean }): ChatAsker {
  if (!opts.signedIn) return "visitor";
  if (opts.role && STAFF_ROLES.has(opts.role)) return "staff";
  return opts.hasClass ? "student" : "member";
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** 화면이 보낸 대화 묶음 값 — 무작위 uuid 만 받는다 (그 밖은 묶지 않는다) */
export function conversationOf(body: unknown): string | null {
  const v = body && typeof body === "object" ? (body as { conversation?: unknown }).conversation : null;
  return typeof v === "string" && UUID.test(v) ? v.toLowerCase() : null;
}

export type ChatLogRow = {
  conversation: string | null;
  turn: number;
  asker: ChatAsker;
  question: string;
  answer: string;
  outcome: ChatOutcome;
};

/** 한 줄 적고 90일 지난 줄을 지운다. 실패해도 던지지 않는다 — 글 내용은 로그에 남기지 않고 오류의 종류만 */
export async function saveChatLog(admin: SupabaseClient<Database>, row: ChatLogRow, now = new Date()): Promise<boolean> {
  const { error } = await admin.from("chat_logs").insert({
    conversation: row.conversation,
    turn: Math.min(40, Math.max(1, Math.round(row.turn))),
    asker: row.asker,
    question: row.question.slice(0, 500),
    answer: row.answer.slice(0, 12000),
    outcome: row.outcome,
  });
  if (error) {
    console.error(`[chat] 대화 기록을 적지 못했어요: ${error.code ?? ""} ${error.message}`);
    return false;
  }
  await pruneChatLogs(admin, now);
  return true;
}

/**
 * 90일 지난 대화 기록을 지운다. 적을 때마다 부르고, **매일 새벽 크론도 부른다**(`/api/cron/purge-student-files`, 2026-12-11 점검 —
 * 적을 때만 지우면 챗봇이 쉬는 동안 · 키를 뺀 동안 90일 지난 줄이 남아 개인정보처리방침의 "90일" 과 어긋난다). 실패해도 던지지 않는다
 */
export async function pruneChatLogs(admin: SupabaseClient<Database>, now = new Date()): Promise<boolean> {
  const cutoff = new Date(now.getTime() - CHAT_LOG_DAYS * 24 * 60 * 60 * 1000).toISOString();
  try {
    const { error } = await admin.from("chat_logs").delete().lt("created_at", cutoff);
    if (error) {
      console.error(`[chat] 지난 대화 기록을 지우지 못했어요: ${error.code ?? ""}`);
      return false;
    }
    return true;
  } catch {
    console.error("[chat] 지난 대화 기록을 지우지 못했어요");
    return false;
  }
}

export type ChatLogView = {
  id: number;
  created_at: string;
  conversation: string | null;
  turn: number;
  asker: string;
  question: string;
  answer: string;
  outcome: string;
};

/**
 * 관리자 화면 묶음 — 같은 창에서 이어 물은 질문을 한 카드로. 카드는 마지막 질문이 새로운 순, 카드 안은 물은 순서대로.
 * 묶음 값이 없는 줄은 저마다 한 카드다.
 */
export function groupChatLogs(rows: readonly ChatLogView[]): { key: string; last: string; asker: string; items: ChatLogView[] }[] {
  const groups = new Map<string, ChatLogView[]>();
  for (const r of rows) {
    const key = r.conversation ? `c:${r.conversation}` : `r:${r.id}`;
    const list = groups.get(key);
    if (list) list.push(r);
    else groups.set(key, [r]);
  }
  return [...groups.entries()]
    .map(([key, items]) => {
      const sorted = [...items].sort((a, b) => a.created_at.localeCompare(b.created_at) || a.id - b.id);
      const lastItem = sorted[sorted.length - 1];
      return { key, last: lastItem.created_at, asker: lastItem.asker, items: sorted };
    })
    .sort((a, b) => b.last.localeCompare(a.last));
}
