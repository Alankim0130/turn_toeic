import type { Metadata } from "next";
import { createClient } from "@/lib/supabase/server";
import { formatDate } from "@/lib/utils";
import { PageHeader } from "@/components/ui/PageHeader";
import { EmptyState } from "@/components/ui/EmptyState";
import { Alert } from "@/components/ui/Alert";
import { FilterTabs } from "@/components/admin/FilterTabs";
import { requireStaff } from "@/lib/auth";
import { plainAnswer, splitScheduleToken } from "@/lib/chat-bot";
import { ASKER_LABEL, CHAT_LOG_DAYS, OUTCOME_LABEL, groupChatLogs, type ChatAsker, type ChatOutcome } from "@/lib/chat-log";

export const metadata: Metadata = { title: "수업 도우미 대화", robots: { index: false } };

const PERIODS = [
  { value: "1", label: "오늘" },
  { value: "7", label: "7일" },
  { value: "30", label: "30일" },
  { value: String(CHAT_LOG_DAYS), label: `${CHAT_LOG_DAYS}일` },
];
/** 한 번에 그리는 질문 수 — 넘으면 기간을 줄이거나 검색하라고 알린다 */
const SHOW_LIMIT = 500;
const ASKERS: ChatAsker[] = ["student", "member", "visitor", "staff"];

const when = (iso: string) => formatDate(iso, { month: "long", day: "numeric", weekday: "short", hour: "2-digit", minute: "2-digit" });

/** 답 — 일정표 그림 표시(`[[일정표:YYYY-MM]]`)는 말로 바꿔 적는다 (학생 화면에는 그 자리에 그 달 일정표 · 시간표 그림이 섰다) */
function AnswerView({ answer }: { answer: string }) {
  const { month, text } = splitScheduleToken(answer);
  return (
    <>
      {month && <span className="mb-1 block text-[11px] font-black text-brand-700">[{month.month}월 일정표 · 시간표 그림을 보여 줌]</span>}
      {plainAnswer(text)}
    </>
  );
}

/** 오늘(한국 시각) 0시 또는 N일 전 — "오늘" 은 자정부터, 나머지는 지금부터 거꾸로 */
function sinceOf(days: number, now = new Date()): string {
  if (days === 1) {
    const kst = new Date(now.getTime() + 9 * 3600_000);
    return new Date(Date.UTC(kst.getUTCFullYear(), kst.getUTCMonth(), kst.getUTCDate()) - 9 * 3600_000).toISOString();
  }
  return new Date(now.getTime() - days * 24 * 3600_000).toISOString();
}

/**
 * **수업 도우미 대화** (2026-12-09 Alan — "대화내용은 강사가 직접확인할 수 있으면 좋겠어. 주로 어떤것들을 물어봤고 어떻게 답변했는지 알아야지 수정이 가능해서").
 * 강사 · 관리자만 (조교 화면이 아니다 — DB 정책 `chat_logs: 강사·관리자 조회`). 누가 물었는지는 없고 묻는 사람의 갈래만 있다. 90일이 지나면 지워진다.
 * 같은 창에서 이어 물은 질문은 한 카드로 묶는다. 답이 틀렸으면 고칠 곳은 학원 · 사이트 안내(`src/lib/chat-guide.ts`)다 — 화면에서 고치지 않는다.
 */
export default async function ChatLogsPage({ searchParams }: { searchParams: Promise<{ days?: string; q?: string }> }) {
  // 조교는 이 화면을 쓸 수 없다 — 레이아웃이 조교를 통과시키므로 화면마다 막는다
  await requireStaff();
  const { days: daysParam, q: qParam } = await searchParams;
  const period = PERIODS.some((p) => p.value === daysParam) ? (daysParam as string) : "7";
  const q = (qParam ?? "").trim().slice(0, 40);
  const since = sinceOf(Number(period));
  const supabase = await createClient();

  let list = supabase
    .from("chat_logs")
    .select("id, created_at, conversation, turn, asker, question, answer, outcome")
    .gte("created_at", since)
    .order("created_at", { ascending: false })
    .limit(SHOW_LIMIT);
  if (q) list = list.ilike("question", `%${q.replace(/[%_\\]/g, (c) => `\\${c}`)}%`);

  const count = (f?: { asker?: ChatAsker; notOk?: true }) => {
    let c = supabase.from("chat_logs").select("id", { count: "exact", head: true }).gte("created_at", since);
    if (f?.asker) c = c.eq("asker", f.asker);
    if (f?.notOk) c = c.neq("outcome", "ok");
    return c;
  };
  const [rowsRes, totalRes, notOkRes, ...askerRes] = await Promise.all([list, count(), count({ notOk: true }), ...ASKERS.map((a) => count({ asker: a }))]);

  const readError = rowsRes.error || totalRes.error;
  const rows = rowsRes.data ?? [];
  const groups = groupChatLogs(rows);
  const total = totalRes.count ?? 0;

  return (
    <>
      <PageHeader
        icon="chatbot"
        title="수업 도우미 대화"
        description={`학생과 방문자가 AI 수업 도우미에게 물은 것과 답이에요. 누가 물었는지는 남기지 않고 묻는 사람의 갈래만 보여요. ${CHAT_LOG_DAYS}일이 지나면 저절로 지워져요.`}
      />

      <FilterTabs basePath="/admin/chat-logs" paramKey="days" current={period} keep={q ? { q } : {}} tabs={PERIODS} />

      <form method="get" action="/admin/chat-logs" role="search" className="mb-4 flex max-w-md gap-2">
        <input type="hidden" name="days" value={period} />
        {/* key — 검색을 지우거나 바꿔 화면만 옮겨 가도 칸이 지금 검색어로 다시 선다 (물음표 뒤만 바뀌는 이동) */}
        <input
          key={q}
          type="search"
          name="q"
          defaultValue={q}
          maxLength={40}
          placeholder="질문에 든 말로 찾기 (예: 환불)"
          aria-label="질문 검색"
          enterKeyHint="search"
          className="input min-w-0 flex-1 !py-2"
        />
        <button type="submit" className="btn-secondary shrink-0 !py-2">
          검색
        </button>
      </form>

      {readError ? (
        <Alert kind="warning" className="mb-4">
          대화 기록을 읽지 못했어요. 잠시 뒤 새로고침해 주세요.
        </Alert>
      ) : (
        <div className="card mb-4 flex flex-wrap items-center gap-x-4 gap-y-1.5 p-4 text-sm">
          <p className="font-black text-ink">질문 {total.toLocaleString("ko-KR")}개</p>
          {ASKERS.map((a, i) => (
            <p key={a} className="text-slate">
              {ASKER_LABEL[a]} <b className="text-ink">{(askerRes[i].count ?? 0).toLocaleString("ko-KR")}</b>
            </p>
          ))}
          {(notOkRes.count ?? 0) > 0 && (
            <p className="text-amber-700">
              답하지 못함 · 끊김 <b>{(notOkRes.count ?? 0).toLocaleString("ko-KR")}</b>
            </p>
          )}
        </div>
      )}

      {!readError && rows.length >= SHOW_LIMIT && (
        <Alert kind="info" className="mb-4">
          최근 질문 {SHOW_LIMIT}개만 보여요. 기간을 줄이거나 검색해 주세요.
        </Alert>
      )}

      {!readError && groups.length === 0 ? (
        <EmptyState icon="chatbot" title={q ? `"${q}" 가 든 질문이 없어요` : "이 기간에 물은 질문이 없어요"} />
      ) : (
        <ul className="space-y-4">
          {groups.map((g) => (
            <li key={g.key} className="card p-4 sm:p-5">
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <span className="rounded-full bg-brand-50 px-2 py-0.5 font-black text-brand-700">{ASKER_LABEL[g.asker as ChatAsker] ?? g.asker}</span>
                <span className="text-slate">{when(g.items[0].created_at)}</span>
                {g.items.length > 1 && <span className="text-mist">· 질문 {g.items.length}개</span>}
              </div>
              <ol className="mt-3 space-y-3">
                {g.items.map((m) => (
                  <li key={m.id} className="space-y-1.5">
                    <p className="text-sm font-black whitespace-pre-wrap text-ink">
                      <span className="mr-1.5 text-brand-600">Q.</span>
                      {m.question}
                    </p>
                    <div className="rounded-xl bg-surface p-3 text-sm leading-relaxed whitespace-pre-wrap text-ink-soft">
                      {m.outcome !== "ok" && (
                        <span className="mb-1 inline-block rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-black text-amber-800">
                          {OUTCOME_LABEL[m.outcome as ChatOutcome] ?? m.outcome}
                        </span>
                      )}
                      {m.answer ? <AnswerView answer={m.answer} /> : <span className="text-mist">(답 없음)</span>}
                      {g.items.length > 1 && <span className="mt-1 block text-[11px] text-mist">{when(m.created_at)}</span>}
                    </div>
                  </li>
                ))}
              </ol>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
