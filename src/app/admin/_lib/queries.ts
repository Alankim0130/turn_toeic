import type { SupabaseClient } from "@supabase/supabase-js";
import { readAll } from "@/lib/read-all";
import type { Database } from "@/lib/supabase/database.types";
import type { HeadcountBlock, HeadcountRow } from "@/lib/course-headcount";
import { pickCurrentTerm } from "@/lib/term-window";
import { orderPhase } from "@/lib/enrollment-window";
import { formatTime, TRACK_LABEL, MODE_LABEL } from "@/lib/utils";
import { groupWeek5, week5SectionIds, WEEK5_LABEL, type Week5Section } from "@/lib/week5";
import { SINGLE_SUBJECT_LABEL, singleSubjectOf } from "@/lib/section-type";
import { vacationSpartaName } from "@/lib/timetable";

export type DB = SupabaseClient<Database>;

/** 기수. 개강일·종강일을 함께 읽어야 "지금 기수" 를 날짜로 고른다 (없으면 달력의 월로 대신한다 — `term-window.ts`) */
export type TermLite = { id: number; year: number; month: number; enrollment_opens_at?: string | null; closes_at?: string | null };

/** 기수를 읽을 때 쓰는 열 — 기본 기수 고르기에 개강일·종강일이 필요하다 */
export const TERM_COLUMNS = "id, year, month, enrollment_opens_at, closes_at";

export function termLabel(t?: { year: number; month: number } | null, short = false) {
  if (!t) return "미정";
  return short ? `${t.month}월` : `${t.year}년 ${t.month}월`;
}

type SummarySection = {
  track?: string | null;
  start_time?: string | null;
  end_time?: string | null;
  time_block?: string | null;
  term?: { year: number; month: number } | null;
  course?: { name: string; program?: string | null; target_score?: number | null } | null;
};

/**
 * "9월 · 강좌명 · 월수금 · 10:00 · 현장". 시간 컬럼이 없는 반(일괄 개설)은 시간대 라벨 "10:00~12:10" 을 쓴다.
 * `week5` 면 트랙 자리에 `주5일` 을 적는다 (주5일 짝을 한 줄로 그릴 때 — `enrollmentLines`).
 * 수강 방식을 여럿 주면 겹치지 않게 다 적는다 — 주5일 두 트랙의 방식이 다르면 한쪽만 적어서는 없는 말이 된다.
 */
export function sectionSummary(
  s: SummarySection | null | undefined,
  mode?: string | readonly (string | null)[] | null,
  opts: { withEnd?: boolean; week5?: boolean } = {},
) {
  if (!s) return "반 미배정";
  const modes = [...new Set(mode == null ? [] : typeof mode === "string" ? [mode] : mode.filter((m): m is string => !!m))];
  const parts = [
    termLabel(s.term, true),
    // 방학달 속성반은 쌤들이 부르는 이름으로 (`750 스파르타` — 2026-12-30). 강좌의 과정 · 레벨을 함께 읽어 온 곳만 바뀐다
    vacationSpartaName(s.course, s.term?.month) ?? s.course?.name ?? "강좌",
    opts.week5 ? WEEK5_LABEL : s.track ? (TRACK_LABEL[s.track] ?? s.track) : null,
    // 같은 강좌·트랙의 오전반·저녁반을 반 배정에서 구분할 수 있어야 한다
    s.start_time ? (opts.withEnd && s.end_time ? `${formatTime(s.start_time)}–${formatTime(s.end_time)}` : formatTime(s.start_time)) : (s.time_block ?? null),
    modes.length > 0 ? modes.map((m) => MODE_LABEL[m] ?? m).join(" · ") : null,
  ].filter(Boolean);
  return parts.join(" · ");
}

/** 학생 관리의 반 배정 한 줄 — 주5일 짝이면 배정 둘을 함께 가진다 */
export type EnrollmentLine = {
  /** React key — 묶인 배정 id 들 */
  key: string;
  /** 이 줄의 배정(enrollments.id). 주5일이면 [월수금, 화목금] — 배정 해제는 이 둘을 함께 지운다 */
  ids: number[];
  week5: boolean;
  /** "10월 · 650+ 왕기초반 · 주5일 · 10:00~12:10 · 현장" */
  label: string;
  /** 두 반의 개강일 중 이른 쪽 (등록 기간의 시작과 같은 규칙) — 개강 전이면 `예비등록` 으로 적는다 (2026-10-13) */
  opensAt: string | null;
  /** 두 반의 종강일 중 늦은 쪽 (시청 만료일과 같은 규칙) */
  closesAt: string | null;
  /** 배정 상태 — 보통 하나. 두 트랙이 다르면 둘 다 */
  statuses: string[];
};

/**
 * 배정 줄의 단계 — **반의 개강일 · 종강일로** 정한다 (2026-10-13 Alan 월 넘김 점검 — 10월 수강생이 미리 올린 11월 수강증으로 배정된 11월 반이
 * 개강 전인데도 `수강 중` 으로 보였다). 배정 행의 `active` 는 "살아 있는 배정" 이라는 뜻이지 수강 중이라는 뜻이 아니다 —
 * 개강 전이면 `preliminary`(예비등록), 종강 뒤면 `expired`(만료), 그 사이면 `active`(수강 중). 등록 상태와 같은 규칙(`orderPhase`)이다.
 * 날짜를 모르는 줄(반이 지워짐)과 `active` 가 아닌 배정(예전 2개월 등록의 반 대기 · 완료)은 그대로 둔다.
 */
export function enrollmentPhases(line: Pick<EnrollmentLine, "opensAt" | "closesAt" | "statuses">, today: string): string[] {
  const opens = line.opensAt;
  const closes = line.closesAt;
  return [
    ...new Set(
      line.statuses.map((st) => (st === "active" && opens && closes ? orderPhase({ activates_on: opens, access_until: closes }, today) : st)),
    ),
  ];
}

/**
 * 학생 한 명의 반 배정을 줄로 (2026-10-02 Alan — "반배정에서 주5일반을 고르면 저렇게 2개반으로 표시가 되고 있어. 주5일반으로 하나로").
 * **주5일 짝(같은 기수·강좌·시간대의 월수금 + 화목금)은 한 줄**이고 트랙 자리에 `주5일` 을 적는다 (`groupWeek5`).
 * 짝은 **넘겨준 배정 안에서만** 찾는다 — 학생 관리는 그 학생의 배정, 올린 수강증은 그 수강증으로 만든 등록의 배정.
 * 반 편성처럼 트랙 단위로 편성하는 화면에는 쓰지 않는다 (도메인 규칙 1 — 관리자 화면은 트랙 그대로, 학생 한 명을 훑는 곳만 합친다).
 */
export function enrollmentLines(
  rows: readonly {
    id: number;
    mode: string | null;
    status?: string | null;
    section: (SummarySection & Week5Section & { enrollment_opens_at?: string | null; closes_at?: string | null }) | null;
  }[],
  opts: { withEnd?: boolean } = {},
): EnrollmentLine[] {
  const week5 = week5SectionIds(rows.flatMap((e) => (e.section ? [e.section] : [])));
  return groupWeek5([...rows], (e) => e.section, week5).map((group) => {
    const pair = group.length > 1;
    const opens = group.map((e) => e.section?.enrollment_opens_at).filter((d): d is string => !!d).sort();
    const closes = group.map((e) => e.section?.closes_at).filter((d): d is string => !!d).sort();
    return {
      key: group.map((e) => e.id).join("-"),
      ids: group.map((e) => e.id),
      week5: pair,
      label: sectionSummary(group[0].section, group.map((e) => e.mode), { withEnd: opts.withEnd, week5: pair }),
      opensAt: opens[0] ?? null,
      closesAt: closes.at(-1) ?? null,
      statuses: [...new Set(group.map((e) => e.status ?? "active"))],
    };
  });
}

/**
 * 교재주문 한 건의 반 — 주문할 때 적어 둔 그 달 그 학생의 불라방 반 전부(`textbook_orders.section_ids`, 2026-10-27)를 줄로.
 * 학생명단 카드와 같은 이름이다 — 주5일 짝은 한 줄(`주5일`), 단과면 `RC단과` · `LC단과` (`sectionChip` · `singleSubjectOf`).
 * 그전에는 대표 반(월수금 먼저) 하나만 적어서 주5일 학생 주문이 '월수금 10:00~11:00' 으로 보였다 (Alan — "750 주5일 60분이야. 근데 교재신청에는 월수금으로").
 * 짝은 **넘겨준 반 안에서만** 찾는다 (그 주문의 반).
 */
export type OrderClassSection = Week5Section & {
  start_time?: string | null;
  subject?: string | null;
  term?: { year: number; month: number } | null;
  course?: { name: string; target_score?: number | null; program?: string | null; course_type?: string | null } | null;
};
export function orderClassLines(sections: readonly OrderClassSection[]): { key: string; label: string; single: string | null }[] {
  const week5 = week5SectionIds(sections);
  return groupWeek5([...sections], (s) => s, week5).map((group) => {
    const single = singleSubjectOf(group);
    return { key: group.map((s) => s.id).join("-"), label: sectionChip(group[0], week5), single: single ? SINGLE_SUBJECT_LABEL[single] : null };
  });
}

/**
 * 명단 카드용 짧은 반 이름 — "9월 · 650+ · 월수금 · 10:00~12:10".
 * `sectionSummary` 의 강좌 전체 이름("650+ 왕기초반")은 카드 배지에 넣기엔 길어서 **레벨 숫자로 줄인다.**
 * 레벨을 못 읽으면(강좌에 target_score 가 없으면) 강좌 이름을 그대로 쓴다 — 짐작해서 적지 않는다.
 *
 * `withTerm: false` 는 **화면 전체가 이미 한 기수인 곳**에서 쓴다 (스터디 신청자처럼) — 줄마다 `9월` 이
 * 되풀이되면 정작 봐야 할 레벨·시간이 뒤로 밀린다. 그 밖에는 달을 적는다 (학생명단은 여러 달이 섞인다).
 */
export function sectionChip(
  s: {
    id?: number;
    track?: string | null;
    start_time?: string | null;
    time_block?: string | null;
    term?: { year: number; month: number } | null;
    course?: { name: string; target_score?: number | null; program?: string | null } | null;
  } | null | undefined,
  /** 그 학생의 주5일 반 id 들 (`week5SectionIds`) — 있으면 트랙 대신 `주5일` 로 적는다 */
  week5?: Set<number>,
  /** `month` — 달을 적지 않는 화면(`withTerm: false`)이 반에 기수를 싣지 않았을 때 그 화면의 달. 방학달 속성반 이름에 쓴다 */
  opts: { withTerm?: boolean; month?: number | null } = {},
) {
  if (!s) return "반 미배정";
  // 방학달 속성반은 쌤들이 부르는 이름 — `650 스파르타`(650+750) · `750 스파르타`(650+850) · `850 스파르타`(750+850) (2026-12-30 Alan, `vacationSpartaName`)
  // 2주완성은 같은 850 이라 레벨만 적으면 한 달짜리 850 과 구별되지 않는다 (2026-10-05) — `850+ 2주완성`
  // 평달 스파르타는 예전처럼 `스파르타 650+`
  const level =
    vacationSpartaName(s.course, s.term?.month ?? opts.month) ??
    (s.course?.program === "combo" && s.course.name
      ? s.course.name
      : s.course?.target_score
        ? `${s.course.program === "sparta" ? "스파르타 " : ""}${s.course.target_score}+${s.course.program === "twoweek" ? " 2주완성" : ""}`
        : (s.course?.name ?? "강좌"));
  const track = s.id != null && week5?.has(s.id) ? WEEK5_LABEL : s.track ? (TRACK_LABEL[s.track] ?? s.track) : null;
  // 트랙과 시간은 한 덩어리로 붙여 쓴다 — 가운뎃점을 넷 찍으면 배지가 휴대폰에서 두 줄로 접힌다
  const when = [track, s.start_time ? formatTime(s.start_time) : (s.time_block ?? null)].filter(Boolean).join(" ");
  const term = opts.withTerm === false ? null : termLabel(s.term, true);
  return [term, level, when || null].filter(Boolean).join(" · ");
}

/**
 * 지금 기수 — **개강일~종강일로** 고른다 (2026-09-22 — 그전에는 달력의 월로 골라서 9월 기수가 10/3 까지 이어지는데도
 * 10/1 부터 10월 기수를 보여 줬다). 오늘이 든 기수 → 가장 가까운 다음 기수 → 가장 최근 기수 (`pickCurrentTerm`)
 */
export async function getCurrentOrUpcomingTerm(supabase: DB, today: string): Promise<TermLite | null> {
  const { data: all } = await supabase.from("terms").select(TERM_COLUMNS);
  return pickCurrentTerm(all ?? [], today);
}

/**
 * 목록 화면의 기수 선택: ?term=YYYY-MM 이 있으면 그 기수, 없으면 지금 기수(개강일~종강일) → 가장 가까운 다음 기수 → 가장 최근 순.
 * terms 는 후보 기수 목록 (예: 스터디가 있는 기수) — 개강일·종강일(`TERM_COLUMNS`)을 함께 읽어 와야 날짜로 고른다
 */
export function pickTerm<T extends TermLite>(terms: T[], param: string | undefined, today: string): T | null {
  const match = param?.match(/^(\d{4})-(\d{2})$/);
  if (match) {
    const hit = terms.find((t) => t.year === Number(match[1]) && t.month === Number(match[2]));
    if (hit) return hit;
  }
  return pickCurrentTerm(terms, today);
}

export type RosterSets = {
  activeIds: string[];
  preliminaryIds: string[];
  /** user_id → 주문들 */
  ordersByUser: Map<string, { status: string; activates_on: string; access_until: string }[]>;
};

/**
 * 등록생 / 예비등록생 집합 (오늘 기준). **날짜로 가른다** — 등록생 = 개강일 ≤ 오늘 ≤ 종강일, 예비등록생 = 오늘 < 개강일.
 * (상태 열은 DB 트리거가 날짜로 맞추지만, 여기서도 날짜를 직접 보아 DB 권한 판정과 같은 기준을 쓴다)
 */
export async function getRosterSets(supabase: DB, today: string): Promise<RosterSets> {
  // 1,000줄씩 나눠 읽는다 (2026-10-29) — 방학에 600명이 이번 달 · 다음 달 등록을 함께 가지면 1,000줄(PostgREST 상한)을 넘어,
  // 넘친 학생이 등록생 · 예비등록생 탭과 숫자에서 조용히 빠졌다
  const { rows: data } = await readAll((from, to, count) =>
    supabase
      .from("enrollment_orders")
      .select("id, user_id, status, activates_on, access_until, profile:profiles!enrollment_orders_user_id_fkey(role)", count ? { count: "exact" } : undefined)
      .gte("access_until", today)
      .order("id")
      .range(from, to),
  );
  const active = new Set<string>();
  const prelim = new Set<string>();
  const ordersByUser = new Map<string, { status: string; activates_on: string; access_until: string }[]>();
  for (const o of data ?? []) {
    // 테스터(강사·관리자 계정)의 테스트용 반 배정은 등록생 · 예비등록생 수에 세지 않는다
    if (o.profile?.role === "instructor" || o.profile?.role === "admin") continue;
    ordersByUser.set(o.user_id, [...(ordersByUser.get(o.user_id) ?? []), o]);
    if (o.activates_on <= today && today <= o.access_until) active.add(o.user_id);
    if (today < o.activates_on) prelim.add(o.user_id);
  }
  return { activeIds: [...active], preliminaryIds: [...prelim], ordersByUser };
}

/**
 * 지금 수강 중인(개강일~종강일) 등록의 반 배정 — 대시보드 등록생 위젯이 강좌마다 사람 수와 그중 불라방 인원(`mode`)을 센다 (`courseHeadcounts`).
 * 등록 기간은 `getRosterSets` 의 등록생과 같은 판정이다. 방학에는 600명 × 주5일 두 반이라 한 번에 1,000줄(PostgREST 상한)을 넘는다 —
 * **나눠 읽지 않으면 넘친 줄이 조용히 빠져 숫자가 적게 나온다.** 읽지 못하면 null (위젯이 "불러오지 못했어요" 를 띄운다)
 */
export async function getActiveCourseRows(supabase: DB, today: string): Promise<HeadcountRow[] | null> {
  const PAGE = 1000;
  const out: HeadcountRow[] = [];
  for (let from = 0; from < PAGE * 50; from += PAGE) {
    const { data, error } = await supabase
      .from("enrollments")
      .select(
        "id, student_id, mode, order:enrollment_orders!inner(activates_on, access_until), student:profiles!enrollments_student_id_fkey(role), section:class_sections!enrollments_section_id_fkey(course_id, term_id, time_block)",
      )
      .eq("status", "active")
      .lte("order.activates_on", today)
      .gte("order.access_until", today)
      .order("id")
      .range(from, from + PAGE - 1);
    if (error) return null;
    for (const r of data ?? [])
      out.push({
        student_id: r.student_id,
        role: r.student?.role ?? null,
        course_id: r.section?.course_id ?? null,
        term_id: r.section?.term_id ?? null,
        time_block: r.section?.time_block ?? null,
        mode: r.mode,
      });
    if ((data ?? []).length < PAGE) break;
  }
  return out;
}

/**
 * 등록생 위젯의 60분 · 120분 가르기 재료 (2026-10-13) — **지금 수강 중인 기수의 반 전체**(개강일~종강일 안)의 (기수 · 강좌 · 시간대).
 * 배정만으로 트리를 만들면 아무도 안 듣는 70분 반이 빠져 140분 묶음의 합을 못 낸다 (`blockMinutesIndex`). 못 읽으면 빈 목록 — 큰 숫자는 그대로 서고 분량 줄만 빠진다.
 */
export async function getActiveSectionBlocks(supabase: DB, today: string): Promise<HeadcountBlock[]> {
  const { data } = await supabase
    .from("class_sections")
    .select("course_id, term_id, time_block")
    .lte("enrollment_opens_at", today)
    .gte("closes_at", today)
    .neq("status", "draft")
    .limit(1000);
  return data ?? [];
}

export const GENDER_LABEL: Record<string, string> = {
  male: "남성",
  female: "여성",
  other: "기타",
  undisclosed: "미응답",
};

export function countBy<T>(rows: T[], key: (r: T) => string | null | undefined, nullLabel = "미입력") {
  const m = new Map<string, number>();
  for (const r of rows) {
    const k = (key(r) ?? "").trim() || nullLabel;
    m.set(k, (m.get(k) ?? 0) + 1);
  }
  return [...m.entries()].map(([label, value]) => ({ label, value })).sort((a, b) => b.value - a.value);
}
