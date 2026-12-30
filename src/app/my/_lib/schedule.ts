import { type CalendarMark } from "@/components/my/MonthCalendar";
import { type DayRow, type LectureRow } from "@/components/my/MonthSchedule";
import { formatTime, formatTimeRange, todayKST, TRACK_LABEL } from "@/lib/utils";
import { lectureAfterMyTerm, lectureListed, lectureTitle } from "@/lib/lecture";
import { classHours, toClassHours, type ClassHour } from "@/lib/class-hours";
import { initialDay } from "@/lib/class-day";
import { studentTrackLabel, week5SectionIds } from "@/lib/week5";
import { sectionCourseName } from "@/lib/timetable";
import { isContainerProgram } from "@/lib/two-week";
import { getMyLectures, getMyLectureSignupIds, getMyOrders, getMySectionIncludes, getMySessions, getMyStudyEligibility, liveTermIds, myDirectSectionIds, termLabel } from "./queries";

/** 달력 한 달치 — 화면이 그대로 `MonthSchedule` 에 넘길 수 있는 모양 */
export type ScheduleMonth = {
  year: number;
  month: number;
  marks: CalendarMark[];
  days: DayRow[];
  lectures: LectureRow[];
  initial: string | null;
};

/**
 * 내 시간표 한 벌. **`/my/class`(전체)와 `/my` 대시보드(이번 달 한 칸)가 함께 쓴다** —
 * 주5일 합치기 · 직접 배정된 반만 남기기 · 함께 듣는 시간 계산이 섬세해서 두 곳에 베껴 두면 반드시 갈라진다.
 *
 * 줄은 **여기서 다 만들어** 넘긴다 — 클라이언트로는 Map·중첩 객체가 못 넘어가고,
 * 넘길 수 있더라도 반·기수 전체를 실어 보낼 이유가 없다.
 */
export async function getMySchedule() {
  /**
   * 함께 듣는 반(포함 관계 — 아래 `includes`)은 **내 등록의 기수**로 미리 묻는다 (2026-10-09 화면 전환 속도 — 예전에는 수업일을 다 받은 뒤에야 물었다).
   * 수업일은 내 등록(수강 중 · 예비등록)의 반과 그 반이 품은 반에서만 오므로 기수가 같다 — 그래도 다른 기수가 섞이면 그 기수만 아래에서 더 묻는다.
   */
  const ordersP = getMyOrders();
  const earlyTermsP = ordersP.then(liveTermIds);
  const earlyIncludesP = earlyTermsP.then((terms) => getMySectionIncludes(terms));
  const [sessionRows, lectures, mySignups, orders, earlyTerms, earlyIncludes] = await Promise.all([
    // 개강 전(예비등록) 반의 수업일도 세운다 — 일정만이고 불라방 · 다시보기는 개강일부터다 (2026-10-02 Alan)
    getMySessions({ upcoming: true }),
    // 개강 전 배정의 특강 날짜도 미리 보여 준다 (2026-10-02 Alan). 신청 안내(signupLectures)는 아래에서 수강 중인 기수만 남긴다
    getMyLectures({ upcoming: true }),
    getMyLectureSignupIds(),
    ordersP,
    earlyTermsP,
    earlyIncludesP,
  ]);
  const { signupTerms, untilByTerm } = await getMyStudyEligibility(orders);

  // 학생에게는 월수금·화목금 대신 "주5일" 로 보여 준다 (2026-09-16 Alan) — 판정은 lib/week5.ts.
  // **내가 등록한 반**으로 본다 — 스태프는 RLS 가 모든 반을 내려 줘서 남의 반까지 짝으로 잡힌다
  const week5 = week5SectionIds(orders.flatMap((o) => o.enrollments.filter((e) => e.section).map((e) => e.section!)));

  /**
   * 묶음 반(120분) · 스파르타반 학생은 함께 열리는 반(60분 시간 단위, 650·850 …)의 수업일이 같은 날 함께 내려온다.
   * 시간표에는 **내가 등록한 반**(직접 배정된 반) 줄만 두고, 함께 열리는 반은 그 줄의 설명으로 붙인다 —
   * 120분 주5일 학생이 하루에 60분 줄 두 개를 보면 회차 수가 두 배로 보인다.
   */
  const direct = myDirectSectionIds(orders);
  const rows = sessionRows.filter((s) => s.section);
  const byDay = new Map<string, typeof rows>();
  for (const s of rows) {
    const k = `${s.date}|${s.section!.track}`;
    byDay.set(k, [...(byDay.get(k) ?? []), s]);
  }

  /**
   * 함께 듣는 시간은 **시간대 × 과목**으로 보여 준다 (2026-09-16 Alan 요청 —
   * "10:00-11:00 LC / 11:10-12:10 RC 이거 시간대별로 자동매칭해서 표시해주는게 더 좋을 것 같아").
   *
   * **내 반이 실제로 여는 시간만** 붙인다 — 그 날 내려온 반을 다 붙였더니 등록하지도 않은
   * 750·850·저녁반까지 줄줄이 나왔다 (2026-09-16 Alan 지적). 포함 관계는 DB 가 정한다
   * (`term_section_includes` → `private.section_includes`). 판정은 `lib/class-hours.ts`.
   */
  const missingTerms = [...new Set(rows.map((s) => s.section!.term_id))].filter((t) => !earlyTerms.includes(t));
  const includes = missingTerms.length ? new Map([...earlyIncludes, ...(await getMySectionIncludes(missingTerms))]) : earlyIncludes;

  const partsOf = new Map<number, ClassHour[]>();
  const sessions: typeof rows = [];
  for (const list of byDay.values()) {
    const own = direct.size ? list.filter((s) => direct.has(s.section!.id)) : [];
    if (own.length === 0) {
      // 내 반 회차가 없는 날 = 품은 반만 수업이 있는 날 (2주완성의 뒤 절반) — 내 수업이 아니다 (2026-10-05)
      if (direct.size) continue;
      // 등록 정보를 못 읽은 경우: 같은 날 실제 수업(점수보장반)이 있으면 그릇 반(속성반 · 2주완성) 줄만 뺀다
      const hasReal = list.some((s) => !isContainerProgram(s.section!.course?.program));
      sessions.push(...list.filter((s) => !(hasReal && isContainerProgram(s.section!.course?.program))));
      continue;
    }
    const sameDay = list.map((s) => s.section!);
    for (const o of own) {
      const hours = toClassHours(classHours(o.section!.id, sameDay, includes));
      if (hours.length) partsOf.set(o.id, hours);
      sessions.push(o);
    }
  }
  sessions.sort((a, b) => a.date.localeCompare(b.date) || (a.section!.time_block ?? "").localeCompare(b.section!.time_block ?? ""));

  const today = todayKST();
  const nextId = sessions.find((s) => s.date >= today)?.id ?? null;

  // 신청을 받는 특강은 위로 따로 모아 보여 준다 — 강사가 '신청 받기' 를 누른 특강만(2026-10-16) · 내가 신청한 특강.
  // 개강 전 기수의 특강은 날짜만 보이고 여기엔 안 든다 — 신청은 개강일부터
  // 내 수업이 끝난 뒤의 특강(2주완성의 뒤 절반)은 신청할 수 없어 세지 않는다 (2026-10-22, `lectureAfterMyTerm`)
  const signupLectures = lectures
    .filter(
      (l) =>
        signupTerms.has(l.term_id) &&
        (mySignups.has(l.id) || (lectureListed(l, today) && !lectureAfterMyTerm(l.date, untilByTerm.get(l.term_id)))),
    )
    .sort((a, b) => a.date.localeCompare(b.date));

  // 월별 그룹 — 수업일과 특강을 같은 달력에 함께 보여 준다
  type Group = { year: number; month: number; list: typeof sessions; lectures: typeof lectures };
  const groups = new Map<string, Group>();
  const groupOf = (date: string) => {
    const y = Number(date.slice(0, 4));
    const m = Number(date.slice(5, 7));
    const key = `${y}-${String(m).padStart(2, "0")}`;
    const g = groups.get(key) ?? { year: y, month: m, list: [], lectures: [] };
    groups.set(key, g);
    return g;
  };
  for (const s of sessions) groupOf(s.date).list.push(s);
  for (const l of lectures) groupOf(l.date).lectures.push(l);

  const months: ScheduleMonth[] = [...groups.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([, g]) => ({
      year: g.year,
      month: g.month,
      marks: [
        ...g.list.map((s) => ({
          date: s.date,
          // 달력은 주5일이어도 **트랙 색을 나눈다** (2026-09-17 Alan — 2026-09-16 의 "한 색" 을 뒤집었다).
          // 줄의 배지는 그대로 `주5일` 이다 — 색은 "무슨 요일에 가나", 배지는 "무엇을 등록했나"
          track: s.section!.track,
          label: [sectionCourseName(s.section, "수업"), formatTime(s.start_time) || s.section!.time_block].filter(Boolean).join(" "),
        })),
        ...g.lectures.map((l) => ({ date: l.date, track: "lecture", label: lectureTitle(l) })),
      ],
      days: g.list.map((s) => ({
        id: s.id,
        seq: s.seq,
        date: s.date,
        time: s.start_time && s.end_time ? formatTimeRange(s.start_time, s.end_time) : s.section!.time_block,
        track: studentTrackLabel(s.section!, week5, TRACK_LABEL),
        mwf: s.section!.track === "mwf",
        course: sectionCourseName(s.section, termLabel(s.section!.term)),
        recorded: !!s.section!.recorded,
        next: s.id === nextId,
        hours: partsOf.get(s.id) ?? [],
      })),
      lectures: g.lectures.map((l) => ({
        id: l.id,
        date: l.date,
        title: lectureTitle(l),
        lecturer: l.lecturer?.name ?? null,
        signed: mySignups.has(l.id),
      })),
      // 처음 고르는 날짜는 특강만 있는 날도 센다 (달력에서 누를 수 있는 날과 같은 집합)
      initial: initialDay([...g.list.map((s) => s.date), ...g.lectures.map((l) => l.date)], today),
    }));

  return {
    months,
    today,
    // 대시보드가 "내 등록 현황" 에 그대로 쓴다 — 같은 요청에서 두 번 조회하지 않게 함께 돌려준다.
    // (주5일 판정은 넘기지 않는다: 여기 `week5` 는 **등록한 반**으로만 잡은 것이고,
    //  화면이 쓰는 `getMyWeek5()` 는 **접근 가능한 반 전체**로 잡아 서로 다른 집합이다)
    orders,
    // 마이페이지의 이번 달 숙제 제출률(2026-10-30)이 그대로 쓴다 — 내 반 수업일과 품는 관계를 다시 묻지 않게
    sessionRows: rows,
    includes,
    signupLectures,
    mySignups,
    total: sessions.length,
    done: sessions.filter((s) => s.date < today).length,
    hasAny: sessions.length > 0 || lectures.length > 0,
  };
}
