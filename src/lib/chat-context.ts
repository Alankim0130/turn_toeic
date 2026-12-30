import "server-only";
import type { createAdminClient } from "./supabase/admin";
import { pickCurrentTerm } from "./term-window";
import { slotKinds, slotLabelOf } from "./timetable-month";
import { PROGRAMS, sectionCourseName } from "./timetable";
import { lectureTitle } from "./lecture";
import { TRACK_LABEL } from "./utils";
import { collapseWeek5, studentTrackLabel, week5SectionIds } from "./week5";
import { shortDate, type ChatMyClass, type ChatSlot, type ChatTerm } from "./chat-bot";
import { getMySchedule } from "@/app/my/_lib/schedule";
import { termLabel } from "@/app/my/_lib/queries";

type Admin = ReturnType<typeof createAdminClient>;
const ym = (t: { year: number; month: number }) => t.year * 12 + t.month;

/**
 * 챗봇의 **공통 자료** — 지금 기수(개강일~종강일, `pickCurrentTerm`)와 그다음 달 (2026-12-09 Alan "해당월 반편성과 일정표에 기반해서").
 * 반 편성 달력(개강일 · 종강일 · 트랙별 수업일 · 특강)과 그 달 시간표(강좌 · 시간 · 과정 · 요일별 과목). **학생 정보는 읽지 않는다** —
 * 공개해도 되는 일정이라 서버 전용 클라이언트로 읽는다(방문자도 같은 답을 받는다). 못 읽으면 던진다 — 빈 자료로 "일정이 없다" 고 답하지 않게.
 */
export async function loadChatTerms(admin: Admin, today: string): Promise<ChatTerm[]> {
  const { data: terms, error } = await admin.from("terms").select("id, year, month, enrollment_opens_at, closes_at");
  if (error || !terms) throw new Error(`기수를 읽지 못했어요: ${error?.message}`);
  const current = pickCurrentTerm(terms, today, { datedOnly: true }) ?? pickCurrentTerm(terms, today);
  if (!current) return [];
  const next = terms.find((t) => ym(t) === ym(current) + 1);
  const picked = [current, ...(next ? [next] : [])];
  const ids = picked.map((t) => t.id);

  const [dates, lectures, lecturers, slots, courses] = await Promise.all([
    admin.from("term_class_dates").select("term_id, date, track").in("term_id", ids).order("date"),
    admin.from("special_lectures").select("term_id, date, kinds, content, lecturer_id").in("term_id", ids).order("date"),
    admin.from("lecturers").select("id, name"),
    admin
      .from("timetable_slots")
      .select("id, year, month, level, program, start_time, end_time, ttf_recorded, book_set, subject_mwf, subject_ttf")
      .in("year", [...new Set(picked.map((t) => t.year))])
      .in("month", [...new Set(picked.map((t) => t.month))]),
    admin.from("courses").select("name, program, target_score").eq("is_active", true),
  ]);
  for (const r of [dates, lectures, lecturers, slots, courses]) if (r.error) throw new Error(`수업 정보를 읽지 못했어요: ${r.error.message}`);

  const lecturerName = new Map((lecturers.data ?? []).map((l) => [l.id, l.name]));
  const courseName = (program: string, level: number) =>
    (courses.data ?? []).find((c) => c.program === program && c.target_score === level)?.name ?? `${level}`;

  return picked.map((t) => {
    const rows = (slots.data ?? []).filter((s) => s.year === t.year && s.month === t.month);
    const kinds = slotKinds(rows);
    const order = (p: string) => (PROGRAMS as readonly string[]).indexOf(p);
    const chatSlots: ChatSlot[] = [...rows]
      .sort((a, b) => a.level - b.level || order(a.program) - order(b.program) || a.start_time.localeCompare(b.start_time) || a.end_time.localeCompare(b.end_time))
      .map((s) => ({
        level: s.level,
        program: s.program,
        course: courseName(s.program, s.level),
        label: slotLabelOf(s),
        kind: kinds.get(s.id) ?? "hour",
        bookSet: s.book_set,
        subjectMwf: s.subject_mwf,
        subjectTtf: s.subject_ttf,
        recorded: s.ttf_recorded,
      }));
    const termDates = (dates.data ?? []).filter((d) => d.term_id === t.id);
    return {
      year: t.year,
      month: t.month,
      opens: t.enrollment_opens_at,
      closes: t.closes_at,
      mwf: termDates.filter((d) => d.track === "mwf").map((d) => d.date),
      ttf: termDates.filter((d) => d.track === "ttf").map((d) => d.date),
      lectures: (lectures.data ?? [])
        .filter((l) => l.term_id === t.id)
        .map((l) => ({ date: l.date, title: lectureTitle(l), lecturer: lecturerName.get(l.lecturer_id) ?? null })),
      slots: chatSlots,
    };
  });
}

/**
 * 로그인한 사람 **본인의** 반과 수업일 — 학생 화면 시간표와 같은 함수(`getMySchedule` — 내 등록 · `my_section_ids` 로 좁힌다, 등급 체계 10).
 * 이름 · 연락처는 넣지 않는다. 수강 중 · 예비등록(개강 전) 등록만.
 */
export async function loadMyClass(): Promise<ChatMyClass> {
  const s = await getMySchedule();
  const live = s.orders.filter((o) => o.status === "active" || o.status === "preliminary");
  const sections = live.flatMap((o) => o.enrollments.filter((e) => e.status === "active" && e.section).map((e) => ({ e, o, section: e.section! })));
  const week5 = week5SectionIds(sections.map((x) => x.section));
  const rows = collapseWeek5(sections, (x) => x.section, week5);
  const summary = rows.map(({ e, o, section }) =>
    [
      termLabel(section.term),
      o.status === "preliminary" ? "예비등록(개강 전)" : "수강 중",
      "—",
      sectionCourseName(section),
      studentTrackLabel(section, week5, TRACK_LABEL),
      section.time_block,
      e.mode === "live" ? "(불라방)" : "(현장)",
    ]
      .filter(Boolean)
      .join(" "),
  );
  const days = s.months
    .flatMap((m) => m.days)
    .sort((a, b) => a.date.localeCompare(b.date))
    .map((d) => {
      const hours = d.hours.map((h) => [h.subject ? h.subject.toUpperCase() : null, h.block].filter(Boolean).join(" ")).join(" · ");
      return { date: d.date, text: `${shortDate(d.date)} ${[d.time, d.course].filter(Boolean).join(" ")}${hours ? ` [${hours}]` : ""}${d.recorded ? " 인강" : ""}` };
    });
  return { summary, days };
}
