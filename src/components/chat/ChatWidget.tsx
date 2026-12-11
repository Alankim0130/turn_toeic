"use client";

import { Fragment, useEffect, useEffectEvent, useRef, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Icon } from "@/components/ui/Icon";
import { CHAT_MAX_INPUT, CHAT_MAX_TURNS, CHAT_PAGE, chatLinkParts, plainAnswer, splitScheduleToken, type ChatTurn } from "@/lib/chat-bot";
import { ChatSchedule } from "./ChatSchedule";
import { site } from "@/lib/site";
import { cn } from "@/lib/utils";

type Line = ChatTurn & { notice?: boolean };

const hostOf = (u: string) => {
  try {
    return new URL(u).host;
  } catch {
    return null;
  }
};
const SITE_HOST = hostOf(site.url);
/** 답 안에서 누를 수 있는 주소 — 이 사이트 · 카카오톡 상담 · YBM 만 (그 밖의 주소는 글자 그대로) */
const LINK_HOSTS = [site.url, site.academy.kakaoChatUrl, site.academy.ybmUrl, site.academy.ybmHomeUrl].map(hostOf).filter((h): h is string => !!h);

/** 답 글 — 글자 그대로 그리고, 정해 둔 https 주소만 링크로 (HTML 로 그리지 않는다) */
function AnswerText({ text }: { text: string }) {
  return (
    <>
      {chatLinkParts(plainAnswer(text), LINK_HOSTS).map((p, i) =>
        p.href ? (
          <a
            key={i}
            href={p.href}
            {...(hostOf(p.href) === SITE_HOST ? {} : { target: "_blank", rel: "noopener noreferrer" })}
            className="font-bold break-all text-brand-700 underline underline-offset-2"
          >
            {p.text}
          </a>
        ) : (
          <Fragment key={i}>{p.text}</Fragment>
        ),
      )}
    </>
  );
}

/**
 * 답 한 칸 — 첫 줄이 `[[일정표:YYYY-MM]]` 이면 그 줄을 지우고 글 아래에 그 달 일정표 · 시간표 그림(`ChatSchedule`)을 그린다
 * (2026-12-10 Alan "강사가 설정한 일정표 그걸 이미지형태 그대로 보여주는건 안될까?")
 */
function AnswerLine({ content, notice }: { content: string; notice: boolean }) {
  const { month, text } = notice ? { month: null, text: content } : splitScheduleToken(content);
  return (
    <>
      {(text || !month) && (
        <p
          className={cn(
            "max-w-[85%] rounded-2xl rounded-tl-md px-3.5 py-2.5 text-sm leading-relaxed whitespace-pre-wrap",
            notice ? "bg-amber-50 font-semibold text-amber-800" : "bg-surface text-ink",
          )}
        >
          {text ? <AnswerText text={text} /> : <span className="text-slate">답을 만들고 있어요…</span>}
        </p>
      )}
      {month && (
        <div className="max-w-[92%]">
          <ChatSchedule year={month.year} month={month.month} />
        </div>
      )}
    </>
  );
}

const SUGGEST_VISITOR = ["이번 달 개강일과 종강일이 언제예요?", "다음 달 시간표 알려 주세요", "이번 달 특강 일정이 궁금해요"];
const SUGGEST_MEMBER = ["내 다음 수업은 언제예요?", "이번 달 내 수업이 몇 번 남았어요?", "다음 달 시간표 알려 주세요"];

/**
 * **수업 도우미 챗봇** 창 (2026-12-09 Alan — "홈페이지에 간단한 챗봇 … 해당월 반편성과 일정표에 기반해서", 방문자도 함께).
 * 오른쪽 아래 둥근 단추 → 휴대폰은 화면 전체(`follow-screen`), PC 는 오른쪽 아래 창. 관리자 화면 · 숙제제출 화면(제출 막대 자리)에는 없다.
 * 답은 `/api/chat` 이 글자로 흘려 보낸다 — **글자 그대로 그린다**(HTML 없음). 대화는 이 화면에만 있고 저장하지 않는다.
 *
 * **바로가기 주소 `/chat`**(`CHAT_PAGE`, 2026-12-10 Alan "카카오채널에서 바로가기") — 그 주소에서는 처음부터 열려 있고(서버가 그린 첫 화면부터) PC 도 화면 전체에
 * 가운데 한 줄로 선다. 닫기 단추 대신 `홈`(누르면 사이트로 — 대화는 그대로 남아 오른쪽 아래 단추로 다시 연다)과, 로그인 전이면 `로그인`(돌아오면 다시 이 주소).
 */
export function ChatWidget({ signedIn }: { signedIn: boolean }) {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  // 바로가기 주소(`/chat`)에서는 늘 열려 있다 — 상태가 아니라 주소로 정해서, 사이트 안에서 오가도 맞는다
  const pageMode = pathname === CHAT_PAGE;
  const shown = open || pageMode;
  const [lines, setLines] = useState<Line[]>([]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const abortRef = useRef<AbortController | null>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  // 이 창의 대화 묶음 값 — 무작위라 사람과 잇지 않는다. 강사가 대화 기록에서 이어 물은 질문을 한데 본다 (`chat_logs.conversation`)
  const conversationRef = useRef<string | null>(null);

  const panelRef = useRef<HTMLDivElement>(null);

  const close = useEffectEvent(() => setOpen(false));
  // 열려 있을 때만 — Esc 로 닫고, 마우스로 쓰는 PC 에서만 입력 칸에 커서를 둔다.
  // 휴대폰은 열자마자 키보드가 올라오면 아이폰이 화면을 밀어 올려 창 머리 · 첫 말 · 질문 예시가 가려졌다 (2026-12-09 Alan 아이폰 캡처) — 누를 때 올라오게 둔다
  useEffect(() => {
    if (!shown) return;
    if (window.matchMedia?.("(hover: hover) and (pointer: fine)").matches) inputRef.current?.focus();
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && close();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [shown]);
  // 휴대폰(화면 전체 창)은 **지금 보이는 화면(키보드 위)** 에 창을 맞춘다 — 아이폰은 키보드가 올라와도 고정 요소의 칸을 줄이지 않고
  // 보이는 화면만 밀어 올려서, 창 아래쪽 입력 칸을 보이려고 머리줄이 위로 사라지고 창 밑으로 뒤 페이지가 비쳤다.
  // 보이는 화면의 위치 · 높이(visualViewport)를 그대로 창에 쓴다. 이때는 `follow-screen` 옮김을 끈다(두 번 옮기지 않게). PC 창(md)은 손대지 않는다
  useEffect(() => {
    const el = panelRef.current;
    const vv = window.visualViewport;
    if (!shown || !el || !vv) return;
    const wide = window.matchMedia?.("(min-width: 768px)");
    const fit = () => {
      if (wide?.matches) {
        el.style.removeProperty("top");
        el.style.removeProperty("bottom");
        el.style.removeProperty("height");
        el.style.removeProperty("translate");
        return;
      }
      el.style.top = `${Math.max(0, vv.offsetTop)}px`;
      el.style.bottom = "auto";
      el.style.height = `${vv.height}px`;
      el.style.translate = "0 0";
    };
    // 키보드가 오르내리면 창 높이가 바뀐다 — 마지막 글이 보이게 맨 아래로
    const resize = () => {
      fit();
      listRef.current?.scrollTo({ top: listRef.current.scrollHeight });
    };
    fit();
    vv.addEventListener("resize", resize);
    vv.addEventListener("scroll", fit);
    wide?.addEventListener?.("change", fit);
    return () => {
      vv.removeEventListener("resize", resize);
      vv.removeEventListener("scroll", fit);
      wide?.removeEventListener?.("change", fit);
    };
  }, [shown]);
  // 새 글이 오면 맨 아래로
  useEffect(() => {
    listRef.current?.scrollTo({ top: listRef.current.scrollHeight });
  }, [lines]);
  // 화면을 떠나면 받던 답을 끊는다
  useEffect(() => () => abortRef.current?.abort(), []);

  // 관리자 화면에는 없다. 숙제제출 화면은 같은 자리에 제출 막대(bar-above-nav)가 붙어 단추가 그것을 가린다
  if (pathname.startsWith("/admin") || pathname.startsWith("/my/homework")) return null;

  function conversationId(): string | null {
    if (!conversationRef.current) {
      try {
        conversationRef.current = crypto.randomUUID();
      } catch {
        return null;
      }
    }
    return conversationRef.current;
  }

  async function ask(question: string) {
    const q = question.trim();
    if (!q || busy || q.length > CHAT_MAX_INPUT) return;
    // 앞 대화는 서버가 쓰는 만큼만 보낸다 — 다 보내면 20번째 질문 뒤로 서버의 받는 줄 수(40)를 넘어 "500자 안으로" 로 거절됐다 (2026-12-11 점검)
    const history = lines
      .filter((l) => !l.notice)
      .map(({ role, content }) => ({ role, content }))
      .slice(-CHAT_MAX_TURNS * 2);
    setLines((ls) => [...ls, { role: "user", content: q }, { role: "assistant", content: "" }]);
    setInput("");
    setBusy(true);
    const abort = new AbortController();
    abortRef.current = abort;
    const write = (text: string, notice = false) =>
      setLines((ls) => [...ls.slice(0, -1), { role: "assistant", content: text, ...(notice ? { notice: true } : {}) }]);
    try {
      const res = await fetch("/api/chat", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ messages: [...history, { role: "user", content: q }], conversation: conversationId() }),
        signal: abort.signal,
      });
      if (!res.ok || !res.body) {
        const data = (await res.json().catch(() => null)) as { error?: string } | null;
        write(data?.error ?? "지금은 답할 수 없어요. 잠시 뒤 다시 물어봐 주세요.", true);
        return;
      }
      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let text = "";
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        text += decoder.decode(value, { stream: true });
        write(text);
      }
      if (!text.trim()) write("답을 받지 못했어요. 다시 물어봐 주세요.", true);
    } catch {
      if (!abort.signal.aborted) write("연결이 끊겼어요. 다시 물어봐 주세요.", true);
    } finally {
      setBusy(false);
    }
  }

  const suggestions = signedIn ? SUGGEST_MEMBER : SUGGEST_VISITOR;

  return (
    <>
      {!shown && (
        <button
          type="button"
          onClick={() => setOpen(true)}
          aria-label="수업 도우미 열기"
          className="fixed right-4 bottom-[calc(4.75rem+var(--safe-bottom)-var(--vv-shift,0px))] z-40 flex items-center gap-2 rounded-full bg-brand-500 py-1.5 pr-4 pl-1.5 text-sm font-black text-white shadow-pink transition hover:bg-brand-600 md:right-6 md:bottom-6"
        >
          {/* AI 챗봇 아이콘(말풍선 속 로봇)은 색 그대로 — 흰 동그라미 위에 둔다 (2026-12-09 Alan "AI챗봇이라는 느낌이 조금 없어") */}
          <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-white">
            <Icon name="chatbot" size={24} />
          </span>
          AI 수업 도우미
        </button>
      )}

      {shown && (
        <div
          ref={panelRef}
          role="dialog"
          aria-modal="true"
          aria-label="수업 도우미"
          className={
            pageMode
              ? // 바로가기 주소 — PC 도 화면 전체, 가운데 42rem 한 줄
                "follow-screen fixed inset-0 z-[60] flex flex-col bg-paper md:px-[max(1.5rem,calc((100vw-42rem)/2))]"
              : "follow-screen fixed inset-0 z-[60] flex flex-col bg-paper md:inset-auto md:right-6 md:bottom-6 md:h-[34rem] md:max-h-[calc(100dvh-3rem)] md:w-[24rem] md:overflow-hidden md:rounded-2xl md:border md:border-line md:shadow-soft"
          }
        >
          <div className="flex items-center gap-3 border-b border-line px-4 pt-[max(0.75rem,env(safe-area-inset-top))] pb-3">
            <Icon name="chatbot" size={32} />
            <div className="min-w-0 flex-1">
              <p className="font-black text-ink">AI 수업 도우미</p>
              <p className="text-xs text-slate">이번 달 · 다음 달 반 편성과 학원 안내로 답해요</p>
            </div>
            {pageMode ? (
              <div className="flex shrink-0 items-center gap-1.5">
                {!signedIn && (
                  <Link href={`/login?next=${encodeURIComponent(CHAT_PAGE)}`} className="rounded-full border border-brand-200 px-3 py-1.5 text-xs font-black text-brand-700 transition hover:bg-brand-50">
                    로그인
                  </Link>
                )}
                <Link href="/" className="rounded-full bg-surface px-3 py-1.5 text-xs font-black text-ink-soft transition hover:bg-brand-50 hover:text-ink">
                  홈
                </Link>
              </div>
            ) : (
              <button type="button" onClick={() => setOpen(false)} aria-label="수업 도우미 닫기" className="rounded-full p-2 text-slate transition hover:bg-brand-50 hover:text-ink">
                <svg viewBox="0 0 16 16" width="18" height="18" aria-hidden="true">
                  <path d="M4 4l8 8M12 4l-8 8" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
                </svg>
              </button>
            )}
          </div>

          <div ref={listRef} className="flex-1 space-y-3 overflow-y-auto px-4 py-4" aria-live="polite">
            <p className="max-w-[85%] rounded-2xl rounded-tl-md bg-brand-50 px-3.5 py-2.5 text-sm leading-relaxed text-ink">
              안녕하세요! 역전토익 AI 수업 도우미예요. 개강일 · 시간표 · 특강 일정, 숙제 · 출석 · 등업 방법, 학원 위치 · 환불 규정을 물어보세요.
              {signedIn ? " 로그인하셔서 내 반 기준으로도 답해 드려요." : " 로그인하면 내 반 기준으로도 답해 드려요."}
            </p>
            {lines.length === 0 && (
              <div className="flex flex-wrap gap-1.5">
                {suggestions.map((s) => (
                  <button key={s} type="button" onClick={() => ask(s)} className="rounded-full border border-brand-200 bg-paper px-3 py-1.5 text-xs font-bold text-brand-700 transition hover:bg-brand-50">
                    {s}
                  </button>
                ))}
              </div>
            )}
            {lines.map((l, i) =>
              l.role === "user" ? (
                <p key={i} className="ml-auto max-w-[85%] rounded-2xl rounded-tr-md bg-brand-500 px-3.5 py-2.5 text-sm leading-relaxed whitespace-pre-wrap text-white">
                  {l.content}
                </p>
              ) : (
                <AnswerLine key={i} content={l.content} notice={!!l.notice} />
              ),
            )}
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              void ask(input);
            }}
            className="border-t border-line px-3 pt-2.5 pb-[max(0.75rem,env(safe-area-inset-bottom))]"
          >
            <div className="flex items-end gap-2">
              <label htmlFor="chat-input" className="sr-only">
                질문
              </label>
              <textarea
                id="chat-input"
                ref={inputRef}
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                    e.preventDefault();
                    void ask(input);
                  }
                }}
                rows={1}
                maxLength={CHAT_MAX_INPUT}
                placeholder="수업 일정을 물어보세요"
                className="input max-h-28 min-h-[2.75rem] min-w-0 flex-1 resize-none !py-2.5 text-base"
              />
              <button type="submit" disabled={busy || !input.trim()} aria-label="보내기" className="btn-primary shrink-0 !px-3.5 !py-2.5 disabled:opacity-50">
                <svg viewBox="0 0 16 16" width="18" height="18" aria-hidden="true">
                  <path d="M2.5 8h10M8.5 3.5 13 8l-4.5 4.5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
              </button>
            </div>
            <p className="mt-1.5 text-[11px] leading-snug text-slate">
              AI 답이라 틀릴 수 있어요. 질문은 답을 만들려고 Anthropic(미국)의 AI 로 보내져요. 답을 고치려고 질문과 답을 누가 물었는지 없이 90일 동안
              보관해요. 이름 · 전화번호는 적지 마세요.
            </p>
          </form>
        </div>
      )}
    </>
  );
}
