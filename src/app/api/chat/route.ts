import { createHash } from "node:crypto";
import Anthropic from "@anthropic-ai/sdk";
import { NextResponse, after, type NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { todayKST } from "@/lib/utils";
import { site, CONTACT_OPTIONS } from "@/lib/site";
import { HOMEWORK_DUE_TIME } from "@/lib/homework-missing";
import { loadChatTerms, loadMyClass } from "@/lib/chat-context";
import {
  CHAT_LIMIT_ALL,
  CHAT_LIMIT_MEMBER,
  CHAT_LIMIT_VISITOR,
  CHAT_MODEL,
  CHAT_REFUSAL_TEXT,
  CHAT_STREAM_ERROR_TEXT,
  chatSystem,
  chatVolatile,
  parseChatTurns,
  type ChatMyClass,
} from "@/lib/chat-bot";
import { CHAT_GUIDE } from "@/lib/chat-guide";
import { askerOf, conversationOf, saveChatLog, type ChatOutcome } from "@/lib/chat-log";

export const dynamic = "force-dynamic";

/**
 * **수업 도우미 챗봇** (2026-12-09 Alan — 방문자도 함께, Claude Haiku 5.5, 첫토익과 키 · 사용량을 따로). 규칙은 `docs/rules/chatbot.md`.
 * - 키(`ANTHROPIC_API_KEY`)가 없으면 **거절한다**(503) — 화면은 "준비 중" 을 보인다 (fail-closed).
 * - 같은 사이트에서 부른 것만 받는다(Origin). 질문 수는 하루 한도(`take_chat_quota` — 로그인한 계정 · 방문자 IP 를 가린 값 · 사이트 전체), 세지 못하면 거절.
 * - 자료는 그 달 반 편성 · 일정표(공통)와, 로그인했으면 **본인의** 반 · 수업일뿐이다 — 이름 · 연락처는 보내지 않는다.
 * - 질문과 답은 답을 다 보낸 뒤 **누가 물었는지 없이** 적는다(`chat_logs` — 강사 · 관리자가 `/admin/chat-logs` 에서 본다, 90일, 2026-12-09 Alan).
 * - 답은 글자로 흘려 보낸다(text/plain). 화면은 HTML 로 그리지 않는다.
 */
/** Origin 머리의 호스트 — 주소가 아니면 null */
function originHost(origin: string): string | null {
  try {
    return new URL(origin).host;
  } catch {
    return null;
  }
}

export async function POST(request: NextRequest) {
  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) return NextResponse.json({ error: "수업 도우미가 아직 준비 중이에요." }, { status: 503 });

  const origin = request.headers.get("origin");
  // `Origin: null`(샌드박스 · 파일에서 연 화면) 같은 주소가 아닌 값은 거절 — 그대로 URL 로 읽으면 던져서 500 이 났다 (2026-12-11 점검)
  if (origin && originHost(origin) !== request.headers.get("host")) return NextResponse.json({ error: "잘못된 요청이에요." }, { status: 403 });

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "잘못된 요청이에요." }, { status: 400 });
  }
  const turns = parseChatTurns(body);
  if (!turns) return NextResponse.json({ error: "질문을 500자 안으로 적어 주세요." }, { status: 400 });

  const today = todayKST();
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  // 하루 한도 — 로그인한 사람은 계정, 방문자는 IP 를 가린 값(그날만 쓰는 열쇠). 세지 못하면 거절한다 (비용이 걸린 일이라)
  const admin = createAdminClient();
  const ip = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || request.headers.get("x-real-ip") || "unknown";
  const key = user
    ? `u:${user.id}`
    : `ip:${createHash("sha256").update(`${today}|${ip}|${process.env.SUPABASE_SERVICE_ROLE_KEY ?? ""}`).digest("hex").slice(0, 32)}`;
  const { data: allowed, error: quotaError } = await admin.rpc("take_chat_quota", {
    p_key: key,
    p_limit: user ? CHAT_LIMIT_MEMBER : CHAT_LIMIT_VISITOR,
    p_global_limit: CHAT_LIMIT_ALL,
  });
  if (quotaError) {
    console.error(`[chat] 한도를 세지 못했어요: ${quotaError.message}`);
    return NextResponse.json({ error: "지금은 답할 수 없어요. 잠시 뒤 다시 물어봐 주세요." }, { status: 503 });
  }
  if (!allowed) return NextResponse.json({ error: "오늘 물어볼 수 있는 횟수를 다 썼어요. 내일 다시 물어봐 주세요. 급하면 카카오톡 상담으로 물어봐 주세요." }, { status: 429 });

  // 자료 — 공통(그 달 반 편성 · 일정표)은 못 읽으면 답하지 않는다(빈 자료로 "일정이 없다" 고 답하지 않게). 내 반은 못 읽으면 빼고 답한다
  let terms;
  try {
    terms = await loadChatTerms(admin, today);
  } catch (e) {
    console.error(`[chat] ${e instanceof Error ? e.message : e}`);
    return NextResponse.json({ error: "지금은 수업 정보를 읽지 못했어요. 잠시 뒤 다시 물어봐 주세요." }, { status: 503 });
  }
  let mine: ChatMyClass | null = null;
  let role: string | null = null;
  if (user) {
    try {
      mine = await loadMyClass();
    } catch (e) {
      console.error(`[chat] 내 반을 읽지 못했어요: ${e instanceof Error ? e.message : e}`);
    }
    // 대화 기록의 '묻는 사람 갈래' 만을 위해 — 강사 · 관리자가 시험해 본 질문을 가려 보게. 못 읽으면 회원 · 수강생으로 둔다
    const { data: profile } = await admin.from("profiles").select("role").eq("id", user.id).maybeSingle();
    role = (profile as { role?: string } | null)?.role ?? null;
  }

  // 대화 기록 한 줄 — 답을 다 보낸 뒤 적는다 (누가 물었는지는 남기지 않는다)
  const log = {
    conversation: conversationOf(body),
    turn: turns.filter((t) => t.role === "user").length,
    asker: askerOf({ signedIn: !!user, role, hasClass: (mine?.summary.length ?? 0) > 0 }),
    question: turns[turns.length - 1].content,
  };
  let settle: (r: { answer: string; outcome: ChatOutcome }) => void = () => {};
  const finished = new Promise<{ answer: string; outcome: ChatOutcome }>((resolve) => {
    settle = resolve;
  });
  after(async () => {
    const r = await finished;
    await saveChatLog(admin, { ...log, ...r });
  });

  // 문의하기는 이 사이트 주소까지 붙여 준다 — 화면이 누를 수 있는 링크로 그린다 (`chatLinkParts`)
  const inquiry = new URL(CONTACT_OPTIONS.find((o) => o.key === "email")?.href ?? "/contact", `${site.url}/`).href;
  const client = new Anthropic({ apiKey, timeout: 60_000 });
  const stream = client.messages.stream({
    model: CHAT_MODEL,
    max_tokens: 2000,
    output_config: { effort: "low" },
    system: [
      {
        type: "text",
        text: chatSystem({
          academy: `${site.academy.name} ${site.name}`,
          teachers: site.instructors.map((i) => `${i.name} ${i.part}`).join(" · "),
          ybmUrl: site.academy.ybmUrl,
          kakaoUrl: site.academy.kakaoChatUrl,
          inquiryUrl: inquiry,
          homeworkDue: `오후 ${Number(HOMEWORK_DUE_TIME.slice(0, 2)) - 12}시`,
          terms,
          guide: CHAT_GUIDE,
        }),
        cache_control: { type: "ephemeral" },
      },
      { type: "text", text: chatVolatile({ today, signedIn: !!user, mine }) },
    ],
    messages: turns,
  });

  const encoder = new TextEncoder();
  const out = new ReadableStream<Uint8Array>({
    async start(controller) {
      let answer = "";
      let outcome: ChatOutcome = "ok";
      // 화면이 창을 닫아 끊었으면 더 보낼 곳이 없다 — 보내기 실패로 기록을 놓치지 않게 삼킨다
      const send = (text: string) => {
        answer += text;
        try {
          controller.enqueue(encoder.encode(text));
        } catch {
          /* 받는 쪽이 끊었다 */
        }
      };
      try {
        for await (const event of stream) {
          if (event.type === "content_block_delta" && event.delta.type === "text_delta") send(event.delta.text);
        }
        const final = await stream.finalMessage();
        if (final.stop_reason === "refusal") {
          outcome = "refusal";
          send(CHAT_REFUSAL_TEXT);
        }
      } catch (e) {
        if (e instanceof Anthropic.APIError) console.error(`[chat] Claude API ${e.status}: ${e.message}`);
        else console.error(`[chat] 답을 만들지 못했어요: ${e instanceof Error ? e.message : e}`);
        outcome = "error";
        send(CHAT_STREAM_ERROR_TEXT);
      } finally {
        settle({ answer, outcome });
        try {
          controller.close();
        } catch {
          /* 이미 닫혔다 */
        }
      }
    },
    cancel() {
      stream.abort();
    },
  });
  return new Response(out, { headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" } });
}
