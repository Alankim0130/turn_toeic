"use client";

import { useEffect, useState } from "react";
import { MonthCalendar, type CalendarMark } from "@/components/my/MonthCalendar";
import { shortDate, slotParts, type ChatSlot, type ChatTerm } from "@/lib/chat-bot";
import { todayKST } from "@/lib/utils";

/** 한 번 받은 달은 다시 받지 않는다 (같은 창에서 두 번 물어도) */
const loaded = new Map<string, Promise<ChatTerm | null>>();
function loadMonth(key: string): Promise<ChatTerm | null> {
  let p = loaded.get(key);
  if (!p) {
    p = fetch(`/api/chat/schedule?month=${key}`)
      .then(async (r) => (r.ok ? ((await r.json()) as { term?: ChatTerm }).term ?? null : null))
      .catch(() => null);
    loaded.set(key, p);
    // 실패는 기억하지 않는다 — 다음에 다시 물으면 다시 받는다
    void p.then((t) => {
      if (!t) loaded.delete(key);
    });
  }
  return p;
}

/** 같은 강좌의 시간 줄을 한 묶음으로 (자료는 레벨 · 과정 · 시작 시각 순으로 온다) */
function byCourse(slots: readonly ChatSlot[]): { course: string; slots: ChatSlot[] }[] {
  const out: { course: string; slots: ChatSlot[] }[] = [];
  for (const s of slots) {
    const last = out[out.length - 1];
    if (last && last.course === s.course) last.slots.push(s);
    else out.push({ course: s.course, slots: [s] });
  }
  return out;
}

/**
 * **수업 도우미의 일정표 그림** (2026-12-10 Alan — "다음달 시간표 질문에 대한 답변이 너무 길게 이상하게 나와. 이렇게 말고 강사가 설정한 일정표
 * 그걸 이미지형태 그대로 보여주는건 안될까?"). 챗봇이 답 첫 줄에 `[[일정표:YYYY-MM]]` 을 쓰면 이 그림이 그 자리에 선다.
 * 강사가 반 편성 달력에서 정한 수업일(월수금 분홍 · 화목금 잉크 · 특강 보라 — 학생 '내 시간표' 와 같은 달력)과 그 달 시간표(강좌별 시간 · 과정 · 요일별 과목).
 * 자료는 `/api/chat/schedule`(챗봇과 같은 자료). 못 받으면 그림 없이 안내 한 줄.
 */
export function ChatSchedule({ year, month }: { year: number; month: number }) {
  const key = `${year}-${String(month).padStart(2, "0")}`;
  const [state, setState] = useState<{ key: string; term: ChatTerm | null } | null>(null);

  useEffect(() => {
    let alive = true;
    void loadMonth(key).then((term) => {
      if (alive) setState({ key, term });
    });
    return () => {
      alive = false;
    };
  }, [key]);

  if (!state || state.key !== key) return <p className="px-1 text-xs text-slate">{month}월 일정표를 불러오는 중…</p>;
  const term = state.term;
  if (!term) return <p className="px-1 text-xs text-slate">{month}월 일정표를 불러오지 못했어요. 홈페이지의 수업시간표를 봐 주세요.</p>;

  const marks: CalendarMark[] = [
    ...term.mwf.map((date) => ({ date, label: "월수금", track: "mwf" })),
    ...term.ttf.map((date) => ({ date, label: "화목금", track: "ttf" })),
    ...term.lectures.map((l) => ({ date: l.date, label: l.title, track: "lecture" })),
  ];
  const groups = byCourse(term.slots);

  return (
    <div className="space-y-3" aria-label={`${term.year}년 ${term.month}월 일정표와 시간표`}>
      <MonthCalendar year={term.year} month={term.month} marks={marks} today={todayKST()} showLabels={false} />

      <div className="rounded-2xl border border-line bg-paper p-3 text-xs leading-relaxed text-ink-soft">
        {term.opens && term.closes && (
          <p className="font-black text-ink">
            개강 {shortDate(term.opens)} · 종강 {shortDate(term.closes)}
          </p>
        )}
        <p className="mt-0.5">
          <span className="font-bold text-brand-600">월수금 {term.mwf.length}회</span> · <span className="font-bold text-ink">화목금 {term.ttf.length}회</span>
        </p>
        {term.lectures.length > 0 && (
          <ul className="mt-1.5 space-y-0.5">
            {term.lectures.map((l) => (
              <li key={`${l.date}-${l.title}`}>
                <span className="font-bold text-violet-700">{shortDate(l.date)}</span> {l.title}
              </li>
            ))}
          </ul>
        )}
      </div>

      {groups.length > 0 && (
        <div className="space-y-2">
          <p className="px-1 text-xs font-black text-ink">{term.month}월 시간표</p>
          {groups.map((g) => (
            <div key={g.course} className="rounded-2xl border border-line bg-paper p-3">
              <p className="text-sm font-black text-ink">{g.course}</p>
              <ul className="mt-1.5 space-y-1">
                {g.slots.map((s) => {
                  const parts = slotParts(s);
                  return (
                    <li key={`${s.label}-${s.kind}`} className="flex flex-wrap items-baseline gap-x-2 text-xs">
                      <span className="tabular-nums font-black text-brand-600">{s.label}</span>
                      {parts.length > 0 && <span className="text-slate">{parts.join(" · ")}</span>}
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
