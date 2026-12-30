import { cache } from "react";
import { readAll, readAllIn } from "@/lib/read-all";
import { createClient } from "@/lib/supabase/server";
import { getSessionUser } from "@/lib/auth";
import { sortByWay, todayKST } from "@/lib/utils";
import { week5SectionIds } from "@/lib/week5";
import { materialVisibleTo } from "@/lib/study";
import type { EnrollSection } from "@/lib/enroll-options";
import { fetchOpenEnrollSections, readOpenEnrollSections } from "@/lib/open-sections";
import { isMaterialSubject, materialAccess, materialLinks, sortMaterialFiles, type MaterialFile, type MaterialLink, type MaterialSubject } from "@/lib/class-materials";
import { cellKey, cellLevels, cellsOfSection, isRoundOpen, isRoundSet, roundCells, roundDates, roundKey, type RoundSet } from "@/lib/class-rounds";
import { splitRoundDates, termCellKey, termRoundKey } from "@/lib/teacher-board";
import { clipToOwnRange } from "@/lib/two-week";
import { noticeAttachLabel, noticeVisible, scopeOf } from "@/lib/class-notices";
import { sectionSubjects, type LectureWayRow } from "@/lib/lecture";
import { groupLectureMaterials, type LectureMaterial } from "@/lib/lecture-materials";
import type { Subject } from "@/lib/instructor-subject";
import { nowKst, sessionStarted, sessionState } from "@/lib/live-links";
import { partLabel, partTimeBlock, toPart, type Part } from "@/lib/class-parts";

/**
 * 수강생 영역에서 쓰는 조회 함수. 전부 사용자 세션 클라이언트라 RLS 가 접근 범위를 정한다.
 *
 * **단 "내 것" 은 RLS 에만 맡기지 않는다** (2026-09-23 Alan — 숙제제출 달력에 "750, 850반이 전부 다 나와").
 * 학생 화면의 RLS 정책들은 대부분 `… or private.is_staff()` 라 **강사·관리자에게는 모든 반·모든 학생이 열린다** —
 * 관리자 화면에는 맞지만 `/my` 에서 그대로 쓰면 남의 반 수업일과 **남의 등록 현황**이 내 화면에 선다.
 * 그래서 여기서는 **내 반**(`public.my_section_ids()`)과 **내 user_id** 로 한 번 더 좁힌다.
 * 다시보기는 저녁 반이 오전 짝 반의 녹화본을 보므로 짝(`public.term_recorded_pairs`)까지 더해서 좁힌다 — `getMyReplays` 머리말.
 * 학생에게는 달라지는 것이 없다 — `private.has_section_access` 와 `my_section_ids()` 는 같은 조건이고
 * (본인 배정 · 등록 active · 종강 전), 등록도 본인 것만 보였다.
 */

const SECTION_COLS = `
  id, course_id, term_id, track, start_time, end_time, time_block, enrollment_opens_at, closes_at, status, book_set, subject, first_subject, second_start, recorded, live_to_replay,
  course:courses(name, course_type, target_score, program, includes_levels),
  term:terms(year, month)
` as const;

/**
 * 지금 접근할 수 있는 반 — 직접 배정된 반 + 스파르타반이 함께 여는 점수보장반(예: 650 10:00 + 850 12:30).
 * 어떤 반이 열리는지는 DB 의 my_section_ids() (private.section_includes) 가 정한다. 화면에서 따로 계산하지 말 것.
 */
export const getMyAccessibleSections = cache(async () => {
  const supabase = await createClient();
  const { data: ids } = await supabase.rpc("my_section_ids");
  if (!ids || ids.length === 0) return [];
  const { data } = await supabase.from("class_sections").select(SECTION_COLS).in("id", ids);
  return data ?? [];
});
export type MyAccessibleSection = Awaited<ReturnType<typeof getMyAccessibleSections>>[number];

/**
 * 부모 반 → **함께 열리는 반** (묶음 반 → 시간 단위 반, 스파르타 반 → 겹치는 레벨의 시간 단위 반).
 * 판정은 DB 한곳(`private.section_includes`)이다 — 화면에서 다시 계산하지 말 것 (도메인 규칙 1 "반 권한").
 */
export async function getMySectionIncludes(termIds: (number | null)[]) {
  const ids = [...new Set(termIds.filter((t): t is number => typeof t === "number"))];
  if (ids.length === 0) return new Map<number, Set<number>>();
  const supabase = await createClient();
  const out = new Map<number, Set<number>>();
  const rows = await Promise.all(ids.map((t) => supabase.rpc("term_section_includes", { p_term_id: t })));
  for (const { data } of rows) {
    for (const r of data ?? []) out.set(r.section_id, (out.get(r.section_id) ?? new Set<number>()).add(r.included_id));
  }
  return out;
}

/**
 * 내 반 중 **주5일인 반의 id** (2026-09-16 Alan: 학생에게는 월수금·화목금 대신 "주5일" 로 보여 준다).
 * 접근 가능한 반 전체로 판정한다 — 다시보기처럼 일부만 나오는 화면에서도 같은 이름이 나와야 한다.
 */
export async function getMyWeek5(sections?: MyAccessibleSection[]) {
  return week5SectionIds(sections ?? (await getMyAccessibleSections()));
}

/** 내 등록. **`user_id` 로 좁힌다** — 정책 `orders: 본인·스태프·조교 조회` 는 스태프에게 전부 열려 있다 (머리말) */
export const getMyOrders = cache(async () => {
  const user = await getSessionUser();
  if (!user) return [];
  const supabase = await createClient();
  const { data } = await supabase
    .from("enrollment_orders")
    .select(
      `id, status, activates_on, access_until, created_at,
       enrollments:enrollments!enrollments_order_id_fkey(
         id, status, mode, created_at,
         section:class_sections!enrollments_section_id_fkey(${SECTION_COLS})
       )`,
    )
    .eq("user_id", user.id)
    .order("created_at", { ascending: false });
  return data ?? [];
});
export type MyOrder = Awaited<ReturnType<typeof getMyOrders>>[number];

/** 내가 직접 배정된 반 — 수강 중 · 예비등록 등록의 배정. 묶음 반 · 속성반 · 2주완성이 품는 반은 들지 않는다 */
export function myDirectSectionIds(orders: readonly MyOrder[]): Set<number> {
  return new Set(
    orders.flatMap((o) =>
      o.status === "active" || o.status === "preliminary" ? o.enrollments.filter((e) => e.status === "active" && e.section).map((e) => e.section!.id) : [],
    ),
  );
}

/** 내 등록(수강 중 · 예비등록)의 반이 속한 기수 — 함께 듣는 반(포함 관계)을 수업일보다 먼저 물을 때 쓴다 (getMySchedule, 2026-10-09) */
export function liveTermIds(orders: readonly MyOrder[]): number[] {
  const ids = orders.flatMap((o) =>
    o.status === "active" || o.status === "preliminary" ? o.enrollments.flatMap((e) => (e.status === "active" && e.section ? [e.section.term_id] : [])) : [],
  );
  return [...new Set(ids.filter((t): t is number => typeof t === "number"))];
}

/**
 * 기수마다 내 반(직접 배정)의 가장 늦은 종강일. 2주완성 반은 앞 절반 마지막 수업일에 끝나는데 품은 850 반은 그 달 끝까지라,
 * 그 뒤 날짜의 불라방 링크 · 다음 수업을 내 것으로 보여 주지 않게 쓴다 (2026-10-05). 다른 반은 품은 반과 종강일이 같다.
 */
export function myTermEnds(orders: readonly MyOrder[]): Map<number, string> {
  const out = new Map<number, string>();
  for (const o of orders) {
    if (o.status !== "active" && o.status !== "preliminary") continue;
    for (const e of o.enrollments) {
      const sec = e.section;
      if (e.status !== "active" || !sec?.closes_at) continue;
      const prev = out.get(sec.term_id);
      if (!prev || sec.closes_at > prev) out.set(sec.term_id, sec.closes_at);
    }
  }
  return out;
}

/**
 * 지금 등업신청을 받는 반 — 아직 종강하지 않은 공개 반 (조건은 `fetchOpenEnrollSections` 한곳).
 * 수동 등업신청의 레벨·요일·시간대 선택지가 여기서 나온다 (작업 원칙 4 — 코드에 시간대를 적지 않는다).
 */
export async function getOpenEnrollSections(): Promise<EnrollSection[]> {
  return fetchOpenEnrollSections(await createClient());
}

/** 같은 목록 — 읽지 못하면 null (등업신청 판정이 쓴다 — 빈 목록을 '열린 반 없음' 으로 읽지 않게, `readOpenEnrollSections`) */
export async function readMyOpenEnrollSections(): Promise<EnrollSection[] | null> {
  return readOpenEnrollSections(await createClient());
}

export async function getMyVerifications() {
  const user = await getSessionUser();
  if (!user) return [];
  const supabase = await createClient();
  const { data } = await supabase
    .from("enrollment_verifications")
    // hold = 받아 둔 다음 달 수강증의 달 (2026-09-22). 위조 신호가 든 candidates 는 2026-10-09 부터 학생이 아예 못 읽는다 (칸 단위 grant — 마이그레이션 20261009110000).
    // 학생에게 보이는 판정 값은 생성 칸 hold_month 하나다
    .select("id, created_at, result, reject_reason, parsed, matched_section, hold:hold_month")
    .eq("user_id", user.id)
    .order("created_at", { ascending: false })
    .limit(10);
  return data ?? [];
}
export type MyVerification = Awaited<ReturnType<typeof getMyVerifications>>[number];

/**
 * 내 수업일. **`my_section_ids()` 로 내 반만** 남긴다 — 정책 `session_dates: 수강생·스태프 조회` 에
 * `or private.is_staff()` 가 있어 강사·관리자에게는 그 달 모든 반의 회차가 내려온다 (머리말).
 * 인강 학생에게 열리는 **오전 짝 반의 회차도 빠진다** — 그건 다시보기용이지 내 시간표가 아니다.
 *
 * **배정이 없으면 빈 목록이다** (스태프가 반에 배정되지 않은 채 학생 화면을 볼 때) — 화면이
 * "반에 배정되면 여기에 내 수업 달력이 나와요" 로 안내한다. 단 **조회 자체가 실패하면 예전처럼**
 * RLS 가 주는 대로 둔다 — 근거가 없을 때 화면을 비우면 진짜 학생의 시간표가 사라진다.
 */
export async function getMySessions(opts: { upcoming?: boolean } = {}) {
  const supabase = await createClient();
  // 내 시간표(upcoming)는 개강 전(예비등록) 반도 세운다 — my_schedule_section_ids() (2026-10-02 Alan "10월 일정표가 학생화면에 제대로 안나오고 있어").
  // 숙제 · LC 음원 달력은 그대로 수강 중인 반만 — my_section_ids(). 새 함수가 아직 없으면(배포 틈) 예전 함수로 돌아간다
  let { data: ids, error } = opts.upcoming ? await supabase.rpc("my_schedule_section_ids") : await supabase.rpc("my_section_ids");
  if (opts.upcoming && error) ({ data: ids, error } = await supabase.rpc("my_section_ids"));
  if (!error && (ids ?? []).length === 0) return [];
  let q = supabase
    .from("session_dates")
    .select(`id, seq, date, start_time, end_time, section:class_sections(${SECTION_COLS})`);
  if (!error && ids) q = q.in("section_id", ids);
  const [{ data }, orders] = await Promise.all([q.order("date", { ascending: true }).order("start_time", { ascending: true }), getMyOrders()]);
  // 2주완성(2026-10-05): 품은 850 반의 뒤 절반 수업일은 내 것이 아니다 — 내 반 회차 범위로 자른다 (다른 반은 그대로)
  return clipToOwnRange(data ?? [], myDirectSectionIds(orders));
}
export type MySession = Awaited<ReturnType<typeof getMySessions>>[number];

/**
 * 내가 듣는 기수의 특강. 수업일(session_dates)과 함께 내 시간표에 표시하고, 특강 신청 화면이 쓴다.
 *
 * **RLS 에만 맡기지 않는다** (2026-09-24 전수조사 — 등급 체계 10). 학생에게는 `private.is_term_enrollee` 가
 * 그 달 반에 배정된 기수만 내려 주지만 정책 "special_lectures: 스태프 조회" 가 강사·관리자에게 **모든 기수**를 연다 —
 * 9월 반으로 테스트하는 관리자의 내 시간표·특강 신청에 10월 특강까지 섰다.
 * 그래서 **내 등록에서 뽑은 기수**(`getMyStudyEligibility().signupTerms` — `is_term_enrollee` 와 같은 규칙)로 좁힌다.
 * 예비등록생도 특강을 신청하므로 `my_section_ids()`(수강 중만)로 좁히면 안 된다.
 */
/**
 * 내 기수의 특강. 기본은 **신청 자격이 있는 기수**(개강일~종강일 — signupTerms)만.
 * `{ upcoming: true }` 는 **개강 전 배정의 기수**까지 (내 시간표 — 2026-10-02 Alan "예비등록생 내 시간표에도 특강 날짜는 미리 보여줘").
 * 신청은 그래도 개강일부터다 — RLS `lecture_signup_open` 이 막고, 조회는 정책 "special_lectures: 수강생 조회"(is_term_assignee)가 연다.
 */
export async function getMyLectures(opts: { upcoming?: boolean } = {}) {
  const supabase = await createClient();
  // 신청 방식(special_lecture_ways)은 마이그레이션 20261016120000 에서 생겼다 — 못 읽으면(마이그레이션이 실패한 배포) 방식 없이 읽는다.
  // 그러면 특강 날짜는 내 시간표에 그대로 서고, 받는 방식이 없어 특강 신청 화면에는 서지 않는다 (신청도 DB 가 막는다)
  const cols = "id, term_id, date, content, kinds, signup, applied_count, notice, lecturer:lecturers(name), term:terms(year, month, enrollment_opens_at)";
  const read = async () => {
    const full = await supabase
      .from("special_lectures")
      .select(`${cols}, ways:special_lecture_ways(way, enabled, capacity, signup_condition, applied_count)`)
      .order("date", { ascending: true })
      .order("id", { ascending: true });
    if (!full.error) return (full.data ?? []).map((l) => ({ ...l, ways: sortByWay(l.ways ?? []) }));
    const { data } = await supabase.from("special_lectures").select(cols).order("date", { ascending: true }).order("id", { ascending: true });
    return (data ?? []).map((l) => ({ ...l, ways: [] as LectureWayRow[] }));
  };
  const [data, orders] = await Promise.all([read(), getMyOrders()]);
  const { signupTerms, opensOn } = await getMyStudyEligibility(orders);
  const terms = opts.upcoming ? new Set([...signupTerms, ...opensOn.keys()]) : signupTerms;
  return data.filter((l) => terms.has(l.term_id));
}
export type MyLecture = Awaited<ReturnType<typeof getMyLectures>>[number];

/**
 * 내가 신청한 특강 한 건 — 신청 방식 · 그 방식의 조건으로 올린 것 (후기 링크 · 인스타그램 팔로우). 조건이 없던 방식은 둘 다 null.
 * `staffTest` = 강사 · 관리자 계정의 시험 신청 — 신청 수 · 정원에 세지 않는다 (2026-10-16 Alan "강사가 테스트로 특강신청을 눌러본거는 집계에서 빼줘")
 */
export type MyLectureSignup = { way: string; reviewUrl: string | null; snsFollow: string | null; staffTest: boolean };

/**
 * 내가 신청한 특강 — 특강 id → 신청(방식 · 올린 YBM 수강후기 링크 · 인스타그램 새로 · 기존 팔로우).
 * **한 특강에 한 방식**이지만(2026-10-16 — 새 신청은 DB 가 막는다) 그 전에 방식 둘을 따로 신청해 둔 것이 남아 있을 수 있어 목록이다 (방식 순서).
 */
export async function getMyLectureSignups() {
  const user = await getSessionUser();
  const out = new Map<number, MyLectureSignup[]>();
  if (!user) return out;
  const supabase = await createClient();
  const withTest = await supabase.from("lecture_signups").select("lecture_id, way, review_url, sns_follow, staff_test").eq("user_id", user.id);
  let rows = withTest.data ?? [];
  if (withTest.error) {
    // 시험 신청 칸(staff_test — 마이그레이션 20261016130000)을 못 읽으면(배포 사이) 그 칸 없이, 방식 칸도 못 읽으면(마이그레이션 전) 현장으로 본다
    const full = await supabase.from("lecture_signups").select("lecture_id, way, review_url, sns_follow").eq("user_id", user.id);
    rows = full.error
      ? ((await supabase.from("lecture_signups").select("lecture_id, review_url, sns_follow").eq("user_id", user.id)).data ?? []).map((r) => ({ ...r, way: "onsite", staff_test: false }))
      : (full.data ?? []).map((r) => ({ ...r, staff_test: false }));
  }
  for (const r of sortByWay(rows)) {
    const list = out.get(r.lecture_id) ?? [];
    list.push({ way: r.way, reviewUrl: r.review_url, snsFollow: r.sns_follow, staffTest: r.staff_test });
    out.set(r.lecture_id, list);
  }
  return out;
}

/** 내가 신청한 특강 id 집합 */
export async function getMyLectureSignupIds() {
  return new Set((await getMyLectureSignups()).keys());
}

/**
 * **특강 자료실** — 내가 신청한 특강의 자료 (2026-10-30 Alan — "특강신청한 사람들이 특강 신청한 곳에 들어가면 볼 수 있는 자료실 … 신청한 사람들만 보이는 자료실").
 * 정책(`special_lecture_materials: 신청자·스태프 조회`)이 학생에게는 신청한 특강만 열지만 강사 · 관리자에게는 **전부** 열어서(등급 체계 10),
 * 부른 쪽이 준 **내가 신청한 특강 id**(`getMyLectureSignups` 의 키)로 한 번 더 좁힌다. 파일 행은 자료와 함께 임베드로 읽는다 (부모 자료가 보이면).
 * 표가 아직 없으면(배포 사이) 빈 Map — 특강 카드는 자료 칸 없이 선다.
 */
export async function getMyLectureMaterials(lectureIds: readonly number[]): Promise<Map<number, LectureMaterial[]>> {
  if (lectureIds.length === 0) return new Map();
  const supabase = await createClient();
  const { data } = await supabase
    .from("special_lecture_materials")
    .select("id, lecture_id, title, note, links, sort_order, created_at, updated_at, files:special_lecture_material_files(id, file_name, file_size, content_type, sort_order)")
    .in("lecture_id", [...lectureIds]);
  return groupLectureMaterials(data);
}

/** 반의 상시 불라방 링크 — **내 반만** (링크 정책도 스태프에게 전부 열려 있다 — 머리말) */
export async function getMyLiveLinks() {
  const supabase = await createClient();
  const [{ data: ids, error }, { data }] = await Promise.all([
    supabase.rpc("my_section_ids"),
    supabase
      .from("section_live_links")
      .select(`section_id, live_url, updated_at, section:class_sections(${SECTION_COLS})`)
      .order("section_id", { ascending: true }),
  ]);
  // 조회가 실패하면 좁히지 않는다 — RLS 는 그대로 막고 있다
  if (error || !ids) return data ?? [];
  const mine = new Set<number>(ids);
  return (data ?? []).filter((l) => mine.has(l.section_id));
}
export type MyLiveLink = Awaited<ReturnType<typeof getMyLiveLinks>>[number];

/** 카드의 입장 링크 하나 — 두 교시 반(방학달 통짜)은 교시마다 (2026-11-05) */
export type MyLiveLinkPart = { part: Part; label: string | null; timeBlock: string | null; url: string };

export type MyLiveCard = {
  sectionId: number;
  section: NonNullable<MyLiveLink["section"]>;
  /** 첫 입장 링크 (두 교시 반이면 앞 교시) — 예전 모양 그대로 */
  url: string;
  /** 입장 링크 전부 — 시간 단위 반은 하나, 두 교시 반은 끝나지 않은 교시마다 (2026-11-05 "각자 방송을 진행해") */
  links: MyLiveLinkPart[];
  /** today = 오늘 회차 링크 · next = 앞으로 올 회차 링크 · standing = 반의 상시 링크 */
  kind: "today" | "next" | "standing";
  seq?: number;
  date?: string;
  /** 내 반의 종강일 (그 기수에서 가장 늦은 것) — 이 뒤의 다음 수업은 내 것이 아니다 (2주완성은 앞 절반 마지막 날) */
  until?: string;
};

/**
 * 불라방 카드 — 회차 링크가 우선이다 (2026-09-18 Alan: 오전반 라이브 주소가 끝나면 그대로 다시보기가 되므로 링크는 회차마다 다르다).
 * 오늘 회차 링크 → 앞으로 올 가장 가까운 회차 링크 → 반의 상시 링크(Zoom 같은 고정 방) 순으로 하나만 고른다.
 * **끝난 수업의 회차 링크는 고르지 않는다** — 오늘 회차도 시간대가 끝나면(한국 시간, `sessionState` 가 past) 지난 회차다
 * (2026-10-19 Alan — "불라방은 시간대 끝나고 나면 … 계속 저렇게 남아있어. 지금은 불라방이 있는시간대가 아닌데 말이야").
 * 그전에는 날짜만 봐서 오후 다섯 시에도 그 날 10시 수업이 '오늘 N회차 라이브' 로 서고 입장 버튼이 녹화본으로 갔다.
 * 어느 반이 보이는지는 RLS(has_section_access)가 정한다.
 */
export async function getMyLiveCards(): Promise<MyLiveCard[]> {
  const supabase = await createClient();
  const now = nowKst();
  const today = now.date;
  // 링크는 **종강 전 반의 상시 링크 · 오늘부터의 회차 링크만** 읽는다 (2026-10-22 오류 점검) — 지난 회차 링크는 달마다 쌓이고(반 38개 × 회차 18)
  // 강사 · 관리자에게는 모든 반이 열려 있어 1,000줄(PostgREST 상한)을 넘으면 내 반의 오늘 링크가 조용히 빠질 수 있었다
  const [{ data: ids, error: idsError }, orders] = await Promise.all([supabase.rpc("my_section_ids"), getMyOrders()]);
  // **내 반만** — 링크 정책도 스태프에게 전부 열려 있다 (머리말). 조회가 실패하면 예전처럼 둔다
  const mine = idsError || !ids ? null : new Set<number>(ids);
  if (mine && mine.size === 0) return [];
  // **DB 에서 내 반으로 좁힌다** (2026-12-28 운영 — 다시보기가 같은 까닭으로 사라졌다, `getMyReplays`). 링크 표의 정책은 줄마다 권한 함수를 돌려,
  // 표 전체를 읽고 화면에서 거르면 링크가 쌓일수록 느려지고 시간 초과면 빈 목록이 된다. 내 반 id · 내 반의 오늘부터 회차 id 로 묻는다
  const standingCols = `section_id, live_url, updated_at, section:class_sections!inner(${SECTION_COLS})` as const;
  const perSessionCols = `session_date_id, part, live_url, session:session_dates!inner(id, seq, date, section_id, section:class_sections(${SECTION_COLS}))` as const;
  const readStanding = () => {
    const q = supabase.from("section_live_links").select(standingCols).gte("section.closes_at", today);
    return mine ? q.in("section_id", [...mine]) : q;
  };
  const readPerSession = async () => {
    if (!mine) return (await supabase.from("session_live_links").select(perSessionCols).gte("session.date", today)).data;
    const { data: upcomingIds } = await supabase.from("session_dates").select("id").in("section_id", [...mine]).gte("date", today);
    const sessionIds = (upcomingIds ?? []).map((r) => r.id);
    if (sessionIds.length === 0) return [];
    const { rows } = await readAllIn(sessionIds, (chunk, from, to, count) =>
      supabase
        .from("session_live_links")
        .select(perSessionCols, count ? { count: "exact" } : undefined)
        .in("session_date_id", chunk)
        // 기본 키가 (회차, 교시)다 — id 칸이 없다. 쪽을 나눠 읽으므로 줄마다 하나로 정해지게 둘 다 건다
        .order("session_date_id")
        .order("part")
        .range(from, to),
    );
    return rows;
  };
  const [{ data: standing }, perSession] = await Promise.all([readStanding(), readPerSession()]);
  // 내 반의 종강일 뒤 회차 링크는 내 것이 아니다 — 2주완성은 앞 절반 마지막 날까지 (품은 850 반은 그 달 끝까지 링크가 있다)
  const ends = myTermEnds(orders);
  const untilOf = (termId: number) => ends.get(termId);
  const cards = new Map<number, MyLiveCard>();
  // 화면이 그대로 링크로 세우는 값이라 http(s) 주소만 (2026-10-09 보안 검토 — 표에도 같은 check 가 있다, 마이그레이션 20261009110000)
  const isWebUrl = (u: string) => /^https?:\/\//i.test(u);
  for (const l of standing ?? [])
    if (l.section && isWebUrl(l.live_url) && (!mine || mine.has(l.section_id)))
      cards.set(l.section_id, {
        sectionId: l.section_id,
        section: l.section,
        url: l.live_url,
        links: [{ part: 1, label: null, timeBlock: l.section.time_block, url: l.live_url }],
        kind: "standing",
        until: untilOf(l.section.term_id),
      });
  const upcoming = (perSession ?? [])
    .filter((l) => {
      const sec = l.session?.section;
      if (!sec || !isWebUrl(l.live_url) || (mine && !mine.has(l.session!.section_id))) return false;
      // 끝난 수업은 지난 회차 — 오늘 회차도 시간대가 끝나면 (시간을 모르는 반은 그 날 내내 오늘 회차로 둔다).
      // 두 교시 반(방학달 통짜)은 그 교시의 시간으로 본다 — 앞 교시가 끝나면 앞 교시 링크만 빠진다 (2026-11-05)
      if (sessionState({ date: l.session!.date, time_block: partTimeBlock(sec, toPart(l.part)) }, now.date, now.minutes) === "past") return false;
      const until = untilOf(sec.term_id);
      return !until || l.session!.date <= until;
    })
    .sort((a, b) => a.session!.date.localeCompare(b.session!.date) || a.session!.seq - b.session!.seq || toPart(a.part) - toPart(b.part));
  for (const l of upcoming) {
    const s = l.session!;
    const prev = cards.get(s.section_id);
    const part = toPart(l.part);
    const link: MyLiveLinkPart = { part, label: partLabel(s.section!, part), timeBlock: partTimeBlock(s.section!, part), url: l.live_url };
    if (prev && prev.kind !== "standing") {
      // 같은 회차의 다른 교시 링크 — 한 카드에 함께 (앞 교시 · 뒤 교시). 더 먼 회차면 버린다
      if (prev.date === s.date && !prev.links.some((x) => x.part === part)) prev.links.push(link);
      continue;
    }
    cards.set(s.section_id, {
      sectionId: s.section_id,
      section: s.section!,
      url: l.live_url,
      links: [link],
      kind: s.date === today ? "today" : "next",
      seq: s.seq,
      date: s.date,
      until: untilOf(s.section!.term_id),
    });
  }
  return [...cards.values()].sort((a, b) => a.sectionId - b.sectionId);
}

/**
 * 다음 수업 — 아직 시작하지 않은 첫 회차를 section_id 별로. `until`(반 → 마지막 날)이 있으면 그 뒤 날짜는 세지 않는다 (2주완성 — 내 반 종강일 뒤는 내 수업이 아니다).
 * `blocks`(반 → 시간대 라벨)를 주면 **오늘 이미 시작한 회차는 건너뛴다** (2026-10-19 — 끝난 그 날 수업이 '다음 수업' 으로 남아 있었다). 시간을 모르면 그 날 내내 다음 수업이다.
 */
export async function getNextSessionBySection(
  sectionIds: number[],
  until: ReadonlyMap<number, string> = new Map(),
  blocks: ReadonlyMap<number, string | null> = new Map(),
) {
  if (sectionIds.length === 0) return new Map<number, { date: string; start_time: string | null; end_time: string | null; seq: number }>();
  const supabase = await createClient();
  const now = nowKst();
  const { data } = await supabase
    .from("session_dates")
    .select("section_id, seq, date, start_time, end_time")
    .in("section_id", sectionIds)
    .gte("date", now.date)
    .order("date", { ascending: true });
  const map = new Map<number, { date: string; start_time: string | null; end_time: string | null; seq: number }>();
  for (const s of data ?? []) {
    const end = until.get(s.section_id);
    if (map.has(s.section_id) || (end && s.date > end)) continue;
    if (sessionStarted({ date: s.date, time_block: blocks.get(s.section_id) ?? null }, now.date, now.minutes)) continue;
    map.set(s.section_id, s);
  }
  return map;
}

/**
 * 저녁 반(화목금 인강 · 월수금 현장) → **녹화본이 올라오는 오전 짝 반** (`public.term_recorded_pairs`).
 * **짝을 화면에서 계산하지 말 것** — 판정은 DB 한곳이다 (도메인 규칙 1 "저녁 반 학생의 다시보기").
 */
async function getMyRecordedPairs(termIds: (number | null)[]) {
  const out = new Map<number, number>();
  const ids = [...new Set(termIds.filter((t): t is number => typeof t === "number"))];
  if (ids.length === 0) return out;
  const supabase = await createClient();
  const rows = await Promise.all(ids.map((t) => supabase.rpc("term_recorded_pairs", { p_term_id: t })));
  for (const { data } of rows) for (const r of data ?? []) out.set(r.recorded_id, r.source_id);
  return out;
}

/**
 * 내 다시보기 — **내 반 + 저녁 반의 오전 짝 반**의 녹화본만.
 *
 * 정책 `replays: 수강생·스태프 조회` 는 `… or private.is_staff()` 라 **강사·관리자에게는 모든 반의 녹화본이 열린다** (머리말).
 * 관리자 화면에는 맞지만 `/my/replay` 에서 그대로 쓰면 **남의 반 녹화본이 내 화면에 선다.**
 *
 * **좁히는 집합은 RLS 가 여는 집합보다 넓게 잡는다** — 좁게 잡으면 진짜 학생이 볼 수 있는 녹화본이 사라진다.
 * `private.has_recorded_replay_access` 와 같은 것을 본다: 내 저녁 반의 오전 짝, 그 짝이 묶음 반이면 안의 시간 단위 반까지.
 */
export async function getMyReplays() {
  const supabase = await createClient();
  const cols = `id, video_url, published_at, part,
         session:session_dates(id, seq, date, start_time, end_time, section:class_sections(${SECTION_COLS}))` as const;
  // 내 반을 못 정하면 예전처럼 RLS 가 주는 대로 읽는다 — 근거 없이 지우면 진짜 학생의 녹화본이 사라진다 (RLS 는 그대로 막고 있다)
  const unnarrowed = async () => {
    const { data, error } = await supabase.from("replays").select(cols).order("published_at", { ascending: false });
    return { rows: data ?? [], failed: !!error };
  };
  const [{ data: ids, error: idsError }, sections] = await Promise.all([supabase.rpc("my_section_ids"), getMyAccessibleSections()]);
  if (idsError || !ids) return unnarrowed();
  if (ids.length === 0) return { rows: [] as Awaited<ReturnType<typeof unnarrowed>>["rows"], failed: false };
  if (sections.length === 0) return unnarrowed(); // 반을 못 읽었다 — 오전 짝을 알 수 없으니 좁히지 않는다

  const allowed = new Set<number>(ids);
  // 오전 짝과 묶음 관계도 함께 묻는다 — 짝이 없는 학생(오전 반)에게는 묶음 조회가 남지만, 짝을 받은 뒤 차례로 묻는 것보다 빠르다
  const termIds = sections.map((s) => s.term_id);
  const [pairs, includes] = await Promise.all([getMyRecordedPairs(termIds), getMySectionIncludes(termIds)]);
  const sources = sections.map((s) => pairs.get(s.id)).filter((id): id is number => typeof id === "number");
  for (const src of sources) {
    allowed.add(src);
    for (const inner of includes.get(src) ?? []) allowed.add(inner);
  }

  // **DB 에서 좁힌다** (2026-12-28 운영 — 12월 다시보기가 오후 4시부터 보였다 안 보였다 하다 통째로 사라졌다).
  // 예전에는 녹화본 표 전체(9월부터 모든 반)를 읽어 화면에서 걸렀다 — 정책이 줄마다 권한 함수를 돌려 녹화본이 쌓일수록 느려졌고,
  // 시간 초과로 실패하면 빈 목록이 되어 "이 날 녹화본이 아직 올라오지 않았어요" 로 보였다.
  // 이제 내 반의 회차 → 그 회차의 녹화본만 묻는다 (`session_date_id` 로 거르면 색인을 타고, 정책은 내 녹화본 몇 줄에만 돈다)
  const sessions = await readAllIn([...allowed], (chunk, from, to, count) =>
    supabase
      .from("session_dates")
      .select("id", count ? { count: "exact" } : undefined)
      .in("section_id", chunk)
      .order("id")
      .range(from, to),
  );
  if (!sessions.ok) return { rows: [] as Awaited<ReturnType<typeof unnarrowed>>["rows"], failed: true };
  if (sessions.rows.length === 0) return { rows: [] as Awaited<ReturnType<typeof unnarrowed>>["rows"], failed: false };
  const found = await readAllIn(
    sessions.rows.map((r) => r.id),
    (chunk, from, to, count) =>
      supabase
        .from("replays")
        .select(cols, count ? { count: "exact" } : undefined)
        .in("session_date_id", chunk)
        .order("id")
        .range(from, to),
  );
  const rows = found.rows
    .filter((r) => {
      const id = r.session?.section?.id;
      return typeof id === "number" && allowed.has(id);
    })
    .sort((a, b) => (b.published_at ?? "").localeCompare(a.published_at ?? ""));
  return { rows, failed: !found.ok };
}
export type MyReplay = Awaited<ReturnType<typeof getMyReplays>>["rows"][number];


export async function getMyTextbookOrders() {
  const user = await getSessionUser();
  if (!user) return [];
  const supabase = await createClient();
  const { data } = await supabase
    .from("textbook_orders")
    .select(
      `id, recipient_name, phone, postal_code, address, address_detail, quantity, memo, status, tracking_no, created_at,
       term_id, items, items_total, shipping_fee, total_amount, depositor_name, pay_to, received_at, delivery_method, pickup_date, pickup_time,
       transfer_path, transfer_at,
       section:class_sections(id, track, course:courses(name, program, target_score), term:terms(year, month))`,
    )
    .eq("user_id", user.id)
    .order("created_at", { ascending: false });
  return data ?? [];
}

/**
 * 불라방 교재를 주문할 수 있는 달 (2026-09-21) — 그 달 불라방 배정이 있고, 등록이 예비·수강 중이며, 종강 전.
 * **예비등록생도 들어간다** — 개강 전에 등업한 학생이 개강 전에 교재를 받아야 한다.
 * 달마다 한 번 주문한다 (주5일이면 두 반이 한 달에 묶인다). 판정은 DB 함수 create_textbook_order 가 한 번 더 한다.
 */
export async function getMyTextbookTerms(orders?: MyOrder[]) {
  const list = orders ?? (await getMyOrders());
  const today = todayKST();
  type Section = NonNullable<MyOrder["enrollments"][number]["section"]>;
  const byTerm = new Map<number, { termId: number; term: Section["term"]; sections: Section[]; levels: number[] }>();
  for (const o of list) {
    if (o.status !== "preliminary" && o.status !== "active") continue;
    for (const e of o.enrollments) {
      const s = e.section;
      if (e.status !== "active" || e.mode !== "live" || !s || today > s.closes_at) continue;
      const t = byTerm.get(s.term_id) ?? { termId: s.term_id, term: s.term, sections: [], levels: [] };
      if (!t.sections.some((x) => x.id === s.id)) t.sections.push(s);
      for (const lv of [s.course?.target_score, ...(s.course?.includes_levels ?? [])]) {
        if (typeof lv === "number" && !t.levels.includes(lv)) t.levels.push(lv);
      }
      byTerm.set(s.term_id, t);
    }
  }
  return [...byTerm.values()].sort((a, b) => (a.term?.year ?? 0) - (b.term?.year ?? 0) || (a.term?.month ?? 0) - (b.term?.month ?? 0));
}
export type MyTextbookTerm = Awaited<ReturnType<typeof getMyTextbookTerms>>[number];
export type MyTextbookOrder = Awaited<ReturnType<typeof getMyTextbookOrders>>[number];

/**
 * 스터디 자격 (DB 의 private.is_term_enrollee / has_term_access 와 같은 규칙 — **반의 개강일·종강일로** 가른다)
 *  - signupTerms: 그 달 반에 배정 + 종강 전 → 신청 가능 (예비등록생 포함)
 *  - accessTerms: 그중 개강일 ≤ 오늘 ≤ 종강일 → 비대면 자료·LC 음원 열람
 * 실제 권한은 RLS 가 판단하고, 이 값은 화면 안내용이다.
 */
export async function getMyStudyEligibility(orders?: MyOrder[]) {
  const list = orders ?? (await getMyOrders());
  const today = todayKST();
  const signupTerms = new Set<number>();
  const accessTerms = new Set<number>();
  const opensOn = new Map<number, string>(); // 예비등록생: 기수별 개강일
  // 기수마다 지금 수강 중인 내 반의 가장 늦은 종강일 — 그 뒤의 특강은 신청할 수 없다 (2주완성은 앞 절반, 2026-10-22 · DB private.lecture_in_my_term)
  const untilByTerm = new Map<number, string>();
  // 기수마다 내가 듣는 과목 — 단과 학생은 제 과목 특강만 신청한다 (2026-10-12 Alan, DB private.lecture_subjects_of 와 같은 반 · 같은 규칙)
  const subjectsByTerm = new Map<number, Set<Subject>>();
  for (const o of list) {
    for (const e of o.enrollments) {
      if (e.status !== "active" || !e.section || today > e.section.closes_at) continue;
      // 신청 자격도 개강일부터다 (2026-10-02 Alan — 예비등록생 제외, DB private.is_term_enrollee 와 같다). 개강 전 배정은 opensOn 에만 남긴다
      if (e.section.enrollment_opens_at <= today) {
        signupTerms.add(e.section.term_id);
        accessTerms.add(e.section.term_id);
        const until = untilByTerm.get(e.section.term_id);
        if (!until || e.section.closes_at > until) untilByTerm.set(e.section.term_id, e.section.closes_at);
        const subjects = subjectsByTerm.get(e.section.term_id) ?? new Set<Subject>();
        for (const s of sectionSubjects(e.section)) subjects.add(s);
        subjectsByTerm.set(e.section.term_id, subjects);
      } else opensOn.set(e.section.term_id, e.section.enrollment_opens_at);
    }
  }
  return { signupTerms, accessTerms, opensOn, subjectsByTerm, untilByTerm };
}

/** 내 스터디 신청 (기수·유형·시간대 포함) */
export const getMyStudySignups = cache(async () => {
  const user = await getSessionUser();
  if (!user) return [];
  const supabase = await createClient();
  const { data } = await supabase
    .from("study_signups")
    .select(
      // 레벨 · 변경 요청 칸은 2026-10-12 부터 (마이그레이션 20261012100000)
      `id, study_id, slot_id, created_at, level, requested_level, requested_slot_id, requested_at, request_result, request_decided_at,
       study:studies!study_signups_study_id_fkey(id, kind, status, notice, term_id, term:terms(id, year, month, enrollment_opens_at)),
       slot:study_slots!study_signups_slot_id_study_id_fkey(id, start_time, end_time, level)`,
    )
    .eq("user_id", user.id)
    .order("created_at", { ascending: false });
  return (data ?? []).filter((s) => s.study);
});
export type MyStudySignup = Awaited<ReturnType<typeof getMyStudySignups>>[number];

/** 스터디의 시간대(레벨 포함) — 모두에게 같은 공용 목록이라 좁히지 않는다 (단어 스터디의 레벨 변경 요청 칸이 고른다, 2026-10-12) */
export async function getStudySlots(studyIds: number[]) {
  if (studyIds.length === 0) return [];
  const supabase = await createClient();
  const { data } = await supabase.from("study_slots").select("id, study_id, start_time, end_time, capacity, applied_count, level").in("study_id", studyIds);
  return data ?? [];
}

/** 내가 받을 수 있는 비대면 자료 (RLS: 신청했고, 수강 중이고, 해당 날짜가 된 것만) */
/**
 * 내 비대면 자료 — **내가 신청한 스터디의, 날짜가 된 회차만.**
 * 정책 `study_materials: 신청자·스태프 조회` 의 스태프 갈래는 **모든 달 · 모든 스터디의 자료를 날짜도 안 보고** 연다 (머리말).
 * 여기서 좁히는 조건은 그 정책의 **학생 갈래와 같다** — 진짜 학생에게는 달라지는 것이 없다.
 */
export async function getMyStudyMaterials() {
  const signups = await getMyStudySignups();
  const studyIds = [...new Set(signups.map((g) => g.study_id))];
  if (studyIds.length === 0) return [];
  const supabase = await createClient();
  const { data } = await supabase
    .from("study_materials")
    .select("id, study_id, seq, level, date, title, note, file_name, file_size, content_type, updated_at")
    .in("study_id", studyIds)
    .lte("date", todayKST())
    .order("date", { ascending: false });
  // 내 레벨의 자료와 공통(0)만 — 정책의 학생 갈래와 같다 (2026-10-12). 레벨을 아직 안 고른 신청은 공통만
  const levelOf = new Map(signups.map((g) => [g.study_id, g.level]));
  return (data ?? []).filter((m) => materialVisibleTo(m.level, levelOf.get(m.study_id)));
}
export type MyStudyMaterial = Awaited<ReturnType<typeof getMyStudyMaterials>>[number];

/** 내 숙제 제출물과 사진 (최근 순). 레벨·과목으로 좁힐 수 있다 */
/**
 * **내가** 낸 숙제. `user_id` 로 좁힌다 — 정책 `homework_submissions: 본인·스태프 조회` 는
 * 스태프에게 **모든 학생의 제출**이 열려 있다 (머리말). 좁히지 않으면 `/my/homework` 의
 * 달력 `제출 N` 과 "지금까지 낸 숙제" 에 **남의 숙제가 레벨 가리지 않고** 선다.
 */
export async function getMyHomework(filter?: { level?: number; subject?: string }) {
  const user = await getSessionUser();
  if (!user) return [];
  const supabase = await createClient();
  // 전부 읽는다 (2026-10-29) — 예전에는 최근 60건만 읽어서, 속성반(하루 RC · LC × 두 레벨 = 넷)이면 한 달 안에도 앞쪽 수업일의 제출이
  // 달력의 `제출 N` 과 그 날 칸에서 사라졌고 '지금까지 낸 숙제 전체 보기' 도 60건에서 끊겼다. 1,000줄씩 나눠 읽는다
  const { rows } = await readAll((from, to, count) => {
    let q = supabase
      .from("homework_submissions")
      .select(
        "id, level, subject, class_date, question, feedback, status, created_at, checked_at, homework_files(id, file_name, file_size, content_type, created_at)",
        count ? { count: "exact" } : undefined,
      )
      .eq("user_id", user.id)
      .order("created_at", { ascending: false })
      .order("id", { ascending: false });
    if (filter?.level) q = q.eq("level", filter.level);
    if (filter?.subject) q = q.eq("subject", filter.subject);
    return q.range(from, to);
  });
  return rows;
}
export type MyHomework = Awaited<ReturnType<typeof getMyHomework>>[number];

/**
 * 숙제 제출률(마이페이지 카드, 2026-10-30)에 쓰는 내 숙제 — 수업일 · 레벨 · 과목만 (사진 · 질문 · 코멘트는 읽지 않는다).
 * **`user_id` 로 좁힌다** — 정책 `homework_submissions: 본인·스태프 조회` 는 스태프에게 모든 학생의 제출을 연다 (머리말). 1,000줄씩 나눠 읽는다
 */
export async function getMyHomeworkSlots() {
  const user = await getSessionUser();
  if (!user) return { rows: [] as { class_date: string | null; level: number; subject: string }[], ok: true };
  const supabase = await createClient();
  return readAll<{ class_date: string | null; level: number; subject: string }>((from, to, count) =>
    supabase
      .from("homework_submissions")
      .select("class_date, level, subject", count ? { count: "exact" } : undefined)
      .eq("user_id", user.id)
      .order("id")
      .range(from, to),
  );
}

/**
 * 숙제 미제출 알림을 받는가 — **기본은 받는다**, 숙제제출 화면에서 '알림 안 받기' 를 누른 학생만 거짓 (2026-10-15 Alan —
 * "숙제 미제출알림 신청하는거 반대로 부탁해! 알림 안받기를 신청하는걸로 하자").
 * **`user_id` 로 좁힌다** — 정책 `homework_missing_optouts: 본인·스태프·조교 조회` 는 강사 · 관리자 · 조교에게 모든 학생의 안 받기를 연다 (머리말).
 * 읽지 못하면 받는 것으로 본다 — 기본값이고, 끄는 버튼을 눌러 보면 그때 오류를 말한다.
 */
export async function getMyHomeworkAlert(): Promise<boolean> {
  const user = await getSessionUser();
  if (!user) return true;
  const supabase = await createClient();
  const { data, error } = await supabase.from("homework_missing_optouts").select("user_id").eq("user_id", user.id).maybeSingle();
  if (error) return true;
  return !data;
}

/**
 * 내 수강생 설문 (2026-10-28 Alan — OT 설문을 웹으로, 등업 직후 · 처음 한 번). 마이페이지 레이아웃이 "설문을 했나" 로 문을 정하고(`SurveyGate`),
 * 대시보드가 지금 점수 · 목표(`now_*`)를 맨 위 카드로 그린다. 요청 하나에 한 번만 읽는다 (cache — 레이아웃 · 화면이 함께 쓴다).
 * **`user_id` 로 좁힌다** — 정책 `student_surveys: 강사·관리자·본인 조회` 는 강사 · 관리자에게 모든 학생의 설문을 연다 (머리말).
 * 읽지 못하면 `error` — 문은 열어 둔다(설문을 했는지 모르면 막지 않는다 — 배포 사이 · 일시 오류에 학생이 사이트를 통째로 못 쓰면 안 된다).
 */
export const getMySurvey = cache(async () => {
  const user = await getSessionUser();
  if (!user) return { row: null, error: false };
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("student_surveys")
    .select("user_id, now_total, now_lc, now_rc, now_target, now_updated_at, created_at")
    .eq("user_id", user.id)
    .maybeSingle();
  return { row: error ? null : data, error: Boolean(error) };
});
export type MySurvey = NonNullable<Awaited<ReturnType<typeof getMySurvey>>["row"]>;

/**
 * 수업일마다 숙제 기한 날짜 = 같은 트랙의 다음 수업일 (DB `homework_due_dates` — 반 편성 달력, 기수를 넘어서도. 시각은 오후 5시).
 * 달력에 다음 수업일이 아직 없으면 null. 조회가 실패하면 null 을 돌려준다 — 화면은 기한 줄을 그리지 않는다 (틀린 기한을 적느니).
 */
export async function getHomeworkDueDates(dates: readonly string[]): Promise<Map<string, string | null> | null> {
  const unique = [...new Set(dates)];
  if (unique.length === 0) return new Map();
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("homework_due_dates", { p_dates: unique });
  if (error) return null;
  return new Map((data ?? []).map((r) => [r.class_date, r.due_date]));
}

/** 숙제업로드 1단계 레벨 목록 (lc_levels — 레벨을 더하면 여기서도 늘어난다) */
export async function getHomeworkLevels() {
  const supabase = await createClient();
  const { data } = await supabase.from("lc_levels").select("level").order("sort_order").order("level");
  return (data ?? []).map((l) => l.level);
}

/**
 * LC 음원듣기: 레벨 목록 + **내 LC 과정 칸의 교재**(레벨 × A/B — 그 교재를 쓰는 내 반이 있다) + **수업일이 지난 강의 음원만**
 * (2026-10-05 Alan — "LC음원듣기와 자료게시판도 수업날짜에 맞춰서 오픈 … 해당 날짜가 안되면 잠금이고, 해당날짜 수업이 진행되면 하나씩 오픈").
 * n강 칸 = 그 교재를 쓰는 내 반의 n회차 수업일(`roundDates`). RC 단과 학생은 LC 칸이 없어 빈 목록이다.
 * 정책은 학생에게 같은 범위만 열지만(`private.my_round_cells` · `my_open_rounds`) **강사·관리자에게는 전부**를 연다 (관리자 LC 음원 화면) —
 * 그래서 여기서 한 번 더 좁힌다 (머리말). `dates` 는 화면이 잠긴 강의 여는 날을 적는 데 쓴다.
 */
export async function getMyLcAudio() {
  const supabase = await createClient();
  // 교재와 그 음원을 **한 번에, 내 칸 · 수업일과 동시에** 받는다 (2026-10-09 화면 전환 속도 — 예전에는 칸 → 교재 → 음원을 차례로 물었다).
  // 교재는 전부 해야 여섯 권이고, 학생에게는 DB 가 내 칸 교재 · 열린 강 음원만 준다 — 거르는 일은 아래에서 한다
  const [{ data: levelRows }, sections, sessions, { data: bookRows }] = await Promise.all([
    supabase.from("lc_levels").select("level").order("sort_order").order("level"),
    getMyAccessibleSections(),
    getMySessions(),
    supabase.from("lc_books").select("id, level, book_set, title, description, cover_name, lesson_offset, updated_at, tracks:lc_audio_tracks(id, day, kind, label, sort_order, book_id)"),
  ]);
  const levels = (levelRows ?? []).map((l) => l.level);
  const cells = roundCells(sections);
  const dates = roundDates(sessions);
  const mine = cellLevels(cells, "lc");
  if (mine.length === 0) return { levels, cells, dates, books: [], tracks: [] };
  // 내 과정 칸의 교재만 — 같은 레벨이어도 내 반이 쓰지 않는 과정의 교재는 뺀다
  const mineRows = (bookRows ?? []).filter((b) => mine.includes(b.level) && cells.has(cellKey(b.level, "lc", b.book_set)));
  const books = mineRows.map((b) => ({ id: b.id, level: b.level, book_set: b.book_set, title: b.title, description: b.description, cover_name: b.cover_name, lesson_offset: b.lesson_offset, updated_at: b.updated_at }));
  const today = todayKST();
  // 그 강의 내 수업일이 오늘이거나 지난 음원만
  const tracks = mineRows.flatMap((b) => (b.tracks ?? []).filter((t) => isRoundOpen(dates.get(roundKey(b.level, "lc", b.book_set, t.day)), today)));
  return { levels, cells, dates, books, tracks };
}

/**
 * 수업자료실 (2026-10-05 Alan — "레벨별 구분과 RC, LC가 구분되어야해" → 같은 날 "자료게시판도 일정표 기반으로 오픈 … 해당 날짜가 안되면 잠금" ·
 * "수업자료실에 A/B 과정 전부다 나눠서 올릴 수 있도록 해야해! RC, LC전부다") — **내 과정 칸(레벨 × 과목 × A/B)의, 내 수업일이 지난 회차 자료만**.
 * 칸 · 회차 날짜는 `roundCells` · `roundDates` — DB 정책(`private.my_open_rounds`)과 같은 규칙이다. RC 단과 학생에게는 RC 칸만 있다.
 * 정책은 강사 · 관리자에게 모든 자료를 열어 주므로 학생 화면은 여기서 한 번 더 좁힌다 (CLAUDE.md 등급 체계 10).
 * 레벨 순서는 교재 레벨 목록(lc_levels) 그대로 — 그 목록을 못 읽으면 숫자 순서 (`materialAccess`).
 * `dates`(회차 → 내 수업일)는 화면이 일정표(열린 회차 · 다음 수업일)를 그리는 데 쓴다.
 */
/** 학생 수업자료실의 자료 한 건 — 수업자료실(class_materials) 자료와 강사 자료 게시판(teacher_folder_items) 자료가 같은 꼴로 섞인다 (2026-11-03) */
export type MyMaterialRow = {
  id: number;
  /** 화면 key — 두 표의 id 가 겹칠 수 있다 (`c12` · `t12`) */
  uid: string;
  level: number;
  subject: MaterialSubject;
  book_set: RoundSet;
  seq: number;
  title: string;
  note: string | null;
  links: MaterialLink[];
  sort_order: number;
  created_at: string;
  updated_at: string;
  files: MaterialFile[] | null;
  /** 파일 주소 — 수업자료실 `/files/class` · 강사 자료 게시판 `/files/teacher` */
  fileBase: "/files/class" | "/files/teacher";
};

export async function getMyClassMaterials() {
  const supabase = await createClient();
  const [{ data: levelRows }, sections, sessions] = await Promise.all([
    supabase.from("lc_levels").select("level").order("sort_order").order("level"),
    getMyAccessibleSections(),
    getMySessions(),
  ]);
  const cells = roundCells(sections);
  const dates = roundDates(sessions);
  const bySubject: Record<MaterialSubject, number[]> = { rc: cellLevels(cells, "rc"), lc: cellLevels(cells, "lc") };
  const access = materialAccess(bySubject, (levelRows ?? []).map((l) => l.level));
  const materials: MyMaterialRow[] = [];
  if (access.length === 0) return { access, dates, materials };

  // 강사 자료 게시판 (2026-11-03) — 내 기수 · 과정 칸에 쓰는 폴더. RLS 가 강사 · 관리자에게 모든 칸을 열어서 **내 칸으로 한 번 더 좁힌다** (등급 체계 10).
  // 못 읽으면(배포 사이 표가 없음 · 오류) 폴더가 없는 것으로 본다 — 그래도 DB 가 그 칸의 수업자료실 자료를 닫았으면 그 칸은 비어 보인다(넓게 보지 않는다)
  const termCells = new Set(sections.flatMap((s) => cellsOfSection(s).map((c) => termCellKey(s.term_id, c.level, c.subject, c.set))));
  const myTerms = [...new Set(sections.map((s) => s.term_id))];
  const [{ data }, { data: useRows }] = await Promise.all([
    supabase
      .from("class_materials")
      // 파일은 자료마다 0 ~ 20개 (class_material_files, 2026-10-06) — 자료가 보이는 사람에게만 내려온다 (조회 정책이 부모 자료를 본다).
      // 링크(links)는 자료 행의 칸이라 자료와 같은 날 함께 열린다 (같은 날 Alan "유튜브 링크를 … 여러개")
      .select("id, level, subject, book_set, seq, title, note, links, sort_order, created_at, updated_at, files:class_material_files(id, file_name, file_size, content_type, sort_order)")
      .in("level", [...new Set([...bySubject.rc, ...bySubject.lc])])
      .order("created_at", { ascending: false }),
    myTerms.length > 0
      ? supabase.from("teacher_folder_uses").select("folder_id, term_id, level, subject, book_set").in("term_id", myTerms)
      : Promise.resolve({ data: [] as { folder_id: number; term_id: number; level: number; subject: string; book_set: string }[] }),
  ]);
  const uses = (useRows ?? []).filter((u) => termCells.has(termCellKey(u.term_id, u.level, u.subject, u.book_set)));
  // 폴더를 쓰는 (기수 · 칸)은 그 달 **폴더 자료만** (Alan "그 달은 폴더 자료만") — 수업자료실 자료는 그 칸 밖의 회차 날짜로만 연다. DB 의 my_open_class_rounds 와 같다
  const { classDates, folderDates } = splitRoundDates(sessions, new Set(uses.map((u) => termCellKey(u.term_id, u.level, u.subject, u.book_set))));
  const today = todayKST();
  // 과정 · 회차가 정해지고, 그 회차의 내 수업일이 오늘이거나 지난 자료만 (과정 · 회차가 없는 옛 자료는 학생에게 보이지 않는다)
  for (const m of data ?? []) {
    if (!isMaterialSubject(m.subject) || !isRoundSet(m.book_set) || m.seq == null) continue;
    if (!isRoundOpen(classDates.get(roundKey(m.level, m.subject, m.book_set, m.seq)), today)) continue;
    materials.push({ ...m, subject: m.subject, book_set: m.book_set, seq: m.seq, links: materialLinks(m.links), uid: `c${m.id}`, fileBase: "/files/class" });
  }

  if (uses.length > 0) {
    // 폴더 자료 — 그 폴더를 쓰는 (기수 · 칸)에서 그 회차의 내 수업일이 오늘이거나 지났다. 레벨 · 과목 · 과정은 쓰는 달이 정한다
    const { data: items } = await supabase
      .from("teacher_folder_items")
      .select("id, folder_id, seq, title, note, links, sort_order, created_at, updated_at, files:teacher_folder_files(id, file_name, file_size, content_type, sort_order)")
      .in("folder_id", [...new Set(uses.map((u) => u.folder_id))]);
    const seen = new Set<string>();
    for (const u of uses) {
      if (!isMaterialSubject(u.subject) || !isRoundSet(u.book_set)) continue;
      for (const it of items ?? []) {
        if (it.folder_id !== u.folder_id) continue;
        if (!isRoundOpen(folderDates.get(termRoundKey(u.term_id, u.level, u.subject, u.book_set, it.seq)), today)) continue;
        const once = `${roundKey(u.level, u.subject, u.book_set, it.seq)}#${it.id}`;
        if (seen.has(once)) continue;
        seen.add(once);
        materials.push({
          id: it.id,
          uid: `t${it.id}`,
          level: u.level,
          subject: u.subject,
          book_set: u.book_set,
          seq: it.seq,
          title: it.title,
          note: it.note,
          links: materialLinks(it.links),
          sort_order: it.sort_order,
          created_at: it.created_at,
          updated_at: it.updated_at,
          files: it.files,
          fileBase: "/files/teacher",
        });
      }
    }
  }
  return { access, dates, materials };
}

/** 공지 목록 칸 — 첨부 파일은 개수만(목록 줄의 `파일 2개`), 링크는 그대로 (2026-10-13). 파일 행은 그 공지가 보일 때만 온다 (class_notice_files 정책) */
const NOTICE_LIST_COLS = "id, title, levels, subjects, links, author_name, created_at, updated_at, published, class_notice_files(id)";

/**
 * 수업자료실 공지 (2026-10-05) — **내 범위 공지만**: 지금 수강 중이고, 범위 공지면 내 과정 칸이 레벨 · 과목에 맞는다 (`noticeVisible`).
 * RLS 에만 맡기지 않는다 (등급 체계 10) — 정책이 강사 · 관리자에게 모든 공지를 연다. 최근 것부터
 */
export async function getMyClassNotices() {
  const supabase = await createClient();
  const [sections, { accessTerms }] = await Promise.all([getMyAccessibleSections(), getMyStudyEligibility()]);
  const cells = [...roundCells(sections)];
  const enrolled = accessTerms.size > 0;
  if (!enrolled) return [];
  // 내린 공지(published = false)는 학생에게 없다 (2026-10-06 Alan) — RLS 도 거르지만 스태프가 학생 모드로 볼 때를 위해 여기서도 (등급 체계 10)
  const { data } = await supabase.from("class_notices").select(NOTICE_LIST_COLS).eq("published", true).order("created_at", { ascending: false }).limit(200);
  return (data ?? [])
    .filter((n) => noticeVisible(scopeOf(n), cells, enrolled))
    .map((n) => ({ ...n, attach: noticeAttachLabel(n.class_notice_files?.length ?? 0, materialLinks(n.links)) }));
}

/** 공지 한 편 — 목록과 같은 규칙으로 내 범위가 아니면 null. 첨부 파일(순서대로) · 링크를 함께 (2026-10-13) */
export async function getMyClassNotice(id: number) {
  if (!Number.isInteger(id) || id <= 0) return null;
  const supabase = await createClient();
  const [sections, { accessTerms }] = await Promise.all([getMyAccessibleSections(), getMyStudyEligibility()]);
  const cells = [...roundCells(sections)];
  const { data } = await supabase
    .from("class_notices")
    .select("id, title, levels, subjects, links, author_name, created_at, updated_at, published, body, class_notice_files(id, file_name, file_size, content_type, sort_order)")
    .eq("id", id)
    .eq("published", true)
    .maybeSingle();
  if (!data || !noticeVisible(scopeOf(data), cells, accessTerms.size > 0)) return null;
  return { ...data, files: sortMaterialFiles(data.class_notice_files), links: materialLinks(data.links) };
}

/** 라벨 */
export const ORDER_STATUS_LABEL: Record<string, string> = {
  preliminary: "예비등록",
  active: "수강 중",
  expired: "만료",
};
// closed = 다른 수강증이 승인돼 닫힌 것 (2026-10-02) — 반려가 아니다
export const VERIFICATION_STATUS_LABEL = (result: string | null) =>
  result === "approved" ? "승인" : result === "rejected" ? "반려" : result === "closed" ? "닫힘" : "확인 중";

export function termLabel(term: { year: number; month: number } | null | undefined) {
  return term ? `${term.year}년 ${term.month}월` : "기수 미정";
}

/** "YYYY-MM-DD" 의 월 */
export function monthOf(date: string) {
  return Number(date.slice(5, 7));
}

/**
 * 대기 중인 계정 통합 신청 (2026-09-18 Alan) — **내 계정이 걸린 행만** (남길 쪽이든 비워질 쪽이든).
 * 내가 신청하지 않은 행이면 **이 계정에서 확인해야** 합쳐진다 (본인 확인).
 *
 * **RLS 에만 맡기지 않는다** (2026-09-24 전수조사 — 등급 체계 10). 정책 "merge: 당사자 조회" 는
 * 강사·관리자에게 **모든 학생의 신청**을 연다 — 관리자의 `/my` 에 남의 신청이 "계정 통합을 기다리고 있어요" 로 섰다.
 * `/my/account` · `/my/verify` · `/my` 가 모두 이 함수 하나로 읽는다.
 */
export async function getMyMergeRequests() {
  const user = await getSessionUser();
  if (!user) return [];
  const supabase = await createClient();
  // choice = 스태프가 두 계정을 확인하고 **학생이 남길 계정을 고르게** 한 것 (2026-10-02 Alan) — 어느 계정에서든 고를 수 있다
  const { data } = await supabase
    .from("account_merge_requests")
    .select("id, from_user, to_user, requested_by, status, created_at")
    .in("status", ["pending", "choice"])
    .or(`from_user.eq.${user.id},to_user.eq.${user.id}`)
    .order("created_at", { ascending: false });
  return data ?? [];
}

/**
 * 내 비대면 스터디 인증 (자료 id → 인증). 2026-09-18.
 * 2026-10-08 부터 강사 · 조교가 **확인 완료**(+ 코멘트)를 한다 (비대면스터디 인증 게시판 — 마이그레이션 20261008140000).
 * 그 칸을 못 읽으면(배포와 마이그레이션 사이) 예전 칸만 읽는다 — 그대로 비우면 낸 인증이 하나도 없는 것처럼 보인다.
 */
export async function getMyStudyCheckins() {
  const user = await getSessionUser();
  if (!user) return [];
  const supabase = await createClient();
  const full = await supabase
    .from("study_checkins")
    .select("id, material_id, created_at, status, checked_at, feedback, study_checkin_files(count)")
    .eq("user_id", user.id);
  if (!full.error) {
    return (full.data ?? []).map((c) => ({
      id: c.id,
      material_id: c.material_id,
      created_at: c.created_at,
      files: c.study_checkin_files?.[0]?.count ?? 0,
      checked: c.status === "checked",
      checked_at: c.checked_at,
      feedback: c.feedback,
    }));
  }
  const { data } = await supabase
    .from("study_checkins")
    .select("id, material_id, created_at, study_checkin_files(count)")
    .eq("user_id", user.id);
  return (data ?? []).map((c) => ({
    id: c.id,
    material_id: c.material_id,
    created_at: c.created_at,
    files: c.study_checkin_files?.[0]?.count ?? 0,
    checked: false,
    checked_at: null as string | null,
    feedback: null as string | null,
  }));
}

/** 선생님이 보낸 알림 (최근 100건). RLS 가 본인 것만 돌려준다 */
export async function getMyMessages() {
  const user = await getSessionUser();
  if (!user) return [];
  const supabase = await createClient();
  const { data } = await supabase
    .from("student_messages")
    .select("id, title, body, kind, related, sender_name, created_at, read_at")
    .eq("user_id", user.id)
    .order("created_at", { ascending: false })
    .limit(100);
  return data ?? [];
}

export async function getUnreadMessageCount() {
  const user = await getSessionUser();
  if (!user) return 0;
  const supabase = await createClient();
  const { count } = await supabase
    .from("student_messages")
    .select("id", { count: "exact", head: true })
    .eq("user_id", user.id)
    .is("read_at", null);
  return count ?? 0;
}
