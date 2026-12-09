import type { Metadata } from "next";
import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { cn, formatDate } from "@/lib/utils";
import { PageHeader } from "@/components/ui/PageHeader";
import { Icon } from "@/components/ui/Icon";
import { EmptyState } from "@/components/ui/EmptyState";
import { FilterTabs } from "@/components/admin/FilterTabs";
import { HomeworkList, type HomeworkRow } from "@/components/admin/homework/HomeworkList";
import { classDayLabel, HOMEWORK_SUBJECTS, type HomeworkSubject, homeworkFileKind, homeworkFilesLabel, homeworkLabel, isSubject, SUBJECT_LABEL } from "@/lib/homework";
import { isStaff, requireCrew } from "@/lib/auth";
import { getProfileNames, getStaffPhones, type PersonName } from "../_lib/profile-names";
import { earlySubmissionIds } from "./_lib/early";
import { isPastRetention } from "@/lib/student-file-retention";

export const metadata: Metadata = { title: "숙제점검", robots: { index: false } };

const LIMIT = 300;

/** 목록 · 검색이 함께 읽는 칸 */
const SELECT =
  "id, user_id, level, subject, class_date, question, feedback, status, created_at, checked_at, checked_by, homework_files(id, file_name, content_type, created_at)";

type Submission = {
  id: number;
  user_id: string;
  level: number | null;
  subject: string | null;
  class_date: string | null;
  question: string | null;
  feedback: string | null;
  status: string;
  created_at: string;
  checked_at: string | null;
  checked_by: string | null;
  homework_files: { id: number; file_name: string; content_type: string | null; created_at: string }[] | null;
};

/** 검색어 — 앞뒤 빈칸을 떼고 40자까지 (DB 함수 `homework_student_search` 와 같은 상한) */
const searchTerm = (raw: string | undefined) => (raw ?? "").trim().slice(0, 40);

export default async function HomeworkAdminPage({ searchParams }: { searchParams: Promise<{ level?: string; subject?: string; done?: string; q?: string }> }) {
  // 조교도 점검한다 (2026-10-03 Alan "숙제점검"). 레이아웃이 조교를 통과시키므로 화면마다 막는다 — 그 밖의 등급은 여기서 튕긴다
  const me = await requireCrew();
  /** 조교에게는 학생 전화번호를 넘기지 않는다 — 점검에 필요 없고, 학생명단을 조교에게서 뺀 까닭이 개인정보다 (2026-10-03 Alan) */
  const showPhone = isStaff(me.profile.role);
  const sp = await searchParams;
  const supabase = await createClient();
  /**
   * **상태는 줄이 아니라 체크박스다** (2026-09-22 Alan — "버튼채우기가 검은색이고 3개가 연속으로 있으니 너무 정신없어").
   * 상태는 `점검 대기` · `점검 완료` 둘뿐이라 세 번째 칸(`전체`)은 그 둘의 합일 뿐이었고, 버튼 줄이 셋이면
   * 어디를 먼저 봐야 할지 없이 전부 소리친다. 지금은 **기본이 미점검**이고 체크 한 번으로 점검완료까지 함께 본다.
   */
  const done = sp.done === "1";
  /**
   * **학생 이름 검색** (2026-10-30 Alan — "숙제점검에서 학생이름이 검색가능하도록 해줘!"). 이름의 일부로 찾고(`문라` → 문라경),
   * 찾으면 그 학생의 숙제를 **과목 · 레벨 · 점검 상태와 상관없이 다** 보여 준다 — 학생이 "냈는데 없어졌어요" 할 때 어느 날짜로 들어갔는지 본다.
   * 조교도 쓰는 화면이라 이름은 이름 · 등급만 주는 DB 함수로 찾는다 (조교는 profiles 를 못 읽는다 — 등급 체계 9-2)
   */
  const q = searchTerm(sp.q);
  /** 검색해도 보던 과목 · 레벨 · 점검완료 포함은 그대로 들고 다닌다 — 검색을 지우면 그 칸으로 돌아온다 (주소에 있던 값만) */
  const carry = { subject: sp.subject, level: sp.level, done: sp.done };
  /** 머리 — `미제출 알림` 은 보던 레벨을 들고 간다 (목록은 고른 레벨, 검색은 주소에 있던 레벨) */
  const header = (lv: number | null) => (
    <PageHeader
      icon="homework"
      title="숙제점검"
      description="정규 수업 숙제입니다. 강사(과목) → 레벨로 좁힌 뒤, 학생 줄을 누르면 숙제 사진을 넘겨 보고 음성 파일을 들으면서 코멘트를 달아 점검완료할 수 있어요. 학생 이름으로도 찾을 수 있어요."
    >
      {/* 누가 안 냈는지 · 한 번에 알림 (2026-10-08 Alan "숙제제출 리스트 … 안한사람은 일괄선택해서 알림메시지도") — 메뉴 `숙제 미제출 알림` 줄(같은 날 "응 메뉴에 넣어줘")과 같은 곳, 보던 레벨을 들고 간다 */}
      <Link href={`/admin/homework/missing${lv ? `?level=${lv}` : ""}`} className="btn-secondary">
        <Icon name="bell" size={18} />
        미제출 알림
      </Link>
    </PageHeader>
  );
  const searchForm = (
    <form method="get" action="/admin/homework" role="search" className="mb-4 flex max-w-md gap-2">
      {Object.entries(carry).map(([k, v]) => (v ? <input key={k} type="hidden" name={k} value={v} /> : null))}
      {/* key — 검색을 지우거나 바꿔 화면만 옮겨 가도 칸이 지금 검색어로 다시 선다 (물음표 뒤만 바뀌는 이동) */}
      <input
        key={q}
        type="search"
        name="q"
        defaultValue={q}
        maxLength={40}
        placeholder="학생 이름으로 찾기"
        aria-label="학생 이름 검색"
        enterKeyHint="search"
        className="input min-w-0 flex-1 !py-2"
      />
      <button type="submit" className="btn-secondary shrink-0 !py-2">
        검색
      </button>
    </form>
  );

  if (q) {
    // 이름 · 등급만 주는 함수 — 강사 · 관리자 · 조교만, 숙제를 냈거나 반에 배정된 적이 있는 사람, 50명까지 (마이그레이션 20261030100000)
    const { data: found, error: findError } = await supabase.rpc("homework_student_search", { p_q: q });
    const ids = (found ?? []).map((f) => f.user_id);
    const { data: subs, error: subsError } = ids.length
      ? await supabase.from("homework_submissions").select(SELECT).in("user_id", ids).order("created_at", { ascending: false }).order("id", { ascending: false }).limit(LIMIT)
      : { data: [] as Submission[], error: null };
    const list: Submission[] = subs ?? [];
    const [names, phones, early] = await Promise.all([
      getProfileNames(supabase, list.flatMap((s) => [s.user_id, s.checked_by])),
      showPhone ? getStaffPhones(supabase, list.map((s) => s.user_id)) : Promise.resolve(new Map<string, string>()),
      // 수업 전에 낸 숙제 — 날짜를 잘못 골랐을 숙제에 표시를 단다 (`_lib/early.ts`)
      earlySubmissionIds(supabase, list),
    ]);
    const rows = toRows(list, names, phones, showPhone, early);
    const foundNames = (found ?? []).map((f) => f.name || "이름 없음");
    const clear = new URLSearchParams(Object.entries(carry).flatMap(([k, v]) => (v ? [[k, v]] : [])));

    return (
      <>
        {header(sp.level && /^\d+$/.test(sp.level) ? Number(sp.level) : null)}
        {searchForm}

        <div className="mb-4 flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
          <p className="min-w-0 text-sm font-bold text-ink-soft">
            &lsquo;{q}&rsquo; 검색 · 숙제 <span className="text-ink tabular-nums">{rows.length}</span>건
            {foundNames.length > 0 && (
              <span className="font-semibold text-mist">
                {" "}
                · 찾은 학생 {foundNames.length}명: {foundNames.slice(0, 10).join(", ")}
                {foundNames.length > 10 && ` 외 ${foundNames.length - 10}명`}
              </span>
            )}
          </p>
          <Link href={`/admin/homework${clear.size ? `?${clear}` : ""}`} className="shrink-0 text-sm font-bold text-brand-600 transition hover:text-brand-700">
            검색 지우기
          </Link>
        </div>

        {early.size > 0 && (
          <p className="mb-4 rounded-xl2 border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
            <b>수업 전에 낸 숙제 {early.size}건</b> — 그 수업 날짜가 오기 전(또는 그 날 수업 시작 전)에 낸 숙제예요. 지난 수업 숙제를 이 날짜로 잘못 냈을 수 있어요 —
            그러면 원래 수업은 &lsquo;안 냄&rsquo; 으로 보여 미제출 알림이 가요. 점검 전이면 학생이 &lsquo;제출 취소&rsquo; 뒤 원래 수업 날짜로 다시 낼 수 있어요.
          </p>
        )}

        {findError || subsError ? (
          <EmptyState icon="homework" title="검색하지 못했어요" description="잠시 후 다시 시도해 주세요. 테스트 등급을 켠 동안에는 검색되지 않아요." />
        ) : ids.length === 0 ? (
          <EmptyState icon="homework" title={`“${q}” 이름의 학생이 없어요`} description="이름의 일부로도 찾을 수 있어요. 숙제를 냈거나 반에 배정된 학생만 찾아요." />
        ) : rows.length === 0 ? (
          <EmptyState icon="homework" title="낸 숙제가 없어요" description={`찾은 학생(${foundNames.slice(0, 3).join(", ")}${foundNames.length > 3 ? " …" : ""})이 아직 숙제를 내지 않았어요.`} />
        ) : (
          <>
            <HomeworkList rows={rows} />
            {rows.length >= LIMIT && <p className="mt-4 text-center text-xs text-mist">최근 {LIMIT}건만 보여요. 이름을 더 길게 적어 좁혀 주세요.</p>}
          </>
        )}
      </>
    );
  }

  const { data: levelRows } = await supabase.from("lc_levels").select("level").order("sort_order").order("level");
  const levels = (levelRows ?? []).map((l) => l.level);
  /**
   * **`모든 레벨` · `RC · LC 전체` 칸은 없다** (2026-09-22 Alan — "'전체' '모든레벨' 이 버튼은 없애줘" ·
   * "RC, LC 전체는 아직도 있어"). 그래서 늘 한 과목 · 한 레벨을 보고 있다.
   * 그 대신 **칸마다 미점검 건수를 적는다** — 650 을 보는 동안 750 에 숙제가 쌓여도 숫자가 보이면 놓치지 않는다.
   * 숫자가 없으면 "점검할 숙제가 없어요" 가 이 칸에만 해당하는 말인데 전부 끝난 것처럼 읽혀 **조용히 빠뜨린다.**
   * 레벨 목록을 못 읽으면(levels 가 비면) 레벨로 거르지 않고 그 줄도 그리지 않는다 (FilterTabs).
   */
  const level = levels.includes(Number(sp.level)) ? Number(sp.level) : (levels[0] ?? null);
  /**
   * **강사별로 가른다 = 과목으로 가른다** (2026-09-22 Alan 요청 "강사별로 나눌수 있게 해줘").
   * 역전토익은 강사가 둘이고 **과목이 고정**이라(`profiles.subject`: 이혜영 lc · 이영수 rc)
   * "강사" 축과 "과목" 축이 같은 집합이다 — 줄을 하나 더 만들면 같은 목록이 두 군데 생기므로
   * 과목 탭에 **강사 이름을 붙이고**(`RC · 이영수`), 강사가 처음 들어오면 **자기 과목부터** 보여 준다.
   * 이름은 DB 에서 읽는다 (작업 원칙 4 — 코드에 강사 이름을 적지 않는다).
   * 관리자(알런)는 과목이 없어 첫 과목부터 본다 — 전체를 한 번에 보는 칸은 더 이상 없다.
   */
  const mySubject = me.profile.subject && isSubject(me.profile.subject) ? me.profile.subject : null;
  const subject: HomeworkSubject = (sp.subject && isSubject(sp.subject) ? sp.subject : null) ?? mySubject ?? HOMEWORK_SUBJECTS[0];
  const defaulted = !sp.subject;

  // 레벨·과목 필터를 공통으로 걸고, 탭 숫자는 따로 센다
  const scoped = <T extends { eq: (col: string, v: string | number) => T }>(q: T) => {
    let r = q;
    if (level) r = r.eq("level", level);
    return r.eq("subject", subject);
  };
  /** 탭 숫자 = **그 칸에 남은 미점검 건수** (다른 축은 지금 보고 있는 값 그대로) */
  const pending = (opts: { subject?: HomeworkSubject; level?: number | null }) => {
    let q = supabase.from("homework_submissions").select("id", { count: "exact", head: true }).eq("status", "submitted");
    if (opts.subject) q = q.eq("subject", opts.subject);
    if (opts.level) q = q.eq("level", opts.level);
    return q;
  };

  let listQuery = scoped(
    supabase
      .from("homework_submissions")
      .select(SELECT),
  );
  if (!done) listQuery = listQuery.eq("status", "submitted");

  const [{ data: subs }, checkedCount, { data: instructors }, levelCounts, subjectCounts] = await Promise.all([
    listQuery.order("created_at", { ascending: false }).limit(LIMIT),
    scoped(supabase.from("homework_submissions").select("id", { count: "exact", head: true }).eq("status", "checked")),
    // 과목 탭의 강사 이름 — 이름 · 과목만 주는 함수로 (조교는 profiles 를 못 읽는다, 2026-10-03)
    supabase.rpc("subject_instructors"),
    Promise.all(levels.map(async (l) => [l, (await pending({ subject, level: l })).count ?? 0] as const)),
    Promise.all(HOMEWORK_SUBJECTS.map(async (s) => [s, (await pending({ subject: s, level })).count ?? 0] as const)),
  ]);
  // 제출한 학생 · 점검한 사람의 이름은 이름 · 등급만 주는 함수로 (`profile-names.ts`). 번호는 강사 · 관리자 화면에서만 읽는다
  const [names, phones] = await Promise.all([
    getProfileNames(supabase, (subs ?? []).flatMap((s) => [s.user_id, s.checked_by])),
    showPhone ? getStaffPhones(supabase, (subs ?? []).map((s) => s.user_id)) : Promise.resolve(new Map<string, string>()),
  ]);
  const byLevel = new Map(levelCounts);
  const bySubject = new Map(subjectCounts);
  // 이 조회가 실패해도 탭은 그대로 뜬다 — 이름만 빠진다 (강사 가입 전에도 화면이 살아 있어야 한다)
  const nameOf = new Map((instructors ?? []).flatMap((i) => (i.subject && i.name ? [[i.subject, i.name] as const] : [])));
  const subjectTab = (s: HomeworkSubject) => (nameOf.get(s) ? `${SUBJECT_LABEL[s]} · ${nameOf.get(s)}` : SUBJECT_LABEL[s]);

  const waiting = level ? (byLevel.get(level) ?? 0) : (bySubject.get(subject) ?? 0);
  const finished = checkedCount.count ?? 0;

  const rows = toRows(subs ?? [], names, phones, showPhone);

  const keep = { level: level ? String(level) : undefined, subject, done: done ? "1" : undefined };

  return (
    <>
      {header(level)}
      {searchForm}

      {/* **과목이 먼저, 그 안에서 레벨** (2026-09-19 Alan — "RC와 LC가 구분되어 있고 과목안에서도 레벨까지만 구분이 되면 좋겠어").
          날짜로는 나누지 않는다 — 날짜는 학생이 찾는 길이고, 강사는 과목 × 레벨로 훑는다.
          **무게를 달리한다** — 과목은 채운 세그먼트, 레벨은 테두리 알약 (줄이 둘 다 꽉 차면 정신없다) */}
      <FilterTabs
        basePath="/admin/homework"
        paramKey="subject"
        current={subject}
        keep={{ level: keep.level, done: keep.done }}
        tabs={HOMEWORK_SUBJECTS.map((s) => ({ value: s, label: subjectTab(s), count: bySubject.get(s) ?? 0 }))}
      />
      <FilterTabs
        basePath="/admin/homework"
        paramKey="level"
        current={level ? String(level) : ""}
        keep={{ subject: keep.subject, done: keep.done }}
        variant="outline"
        tabs={levels.map((l) => ({ value: String(l), label: `${l}`, count: byLevel.get(l) ?? 0 }))}
      />

      {/* 몇 건을 보고 있는지 + 점검완료까지 함께 볼지 (첫토익과 같은 자리) */}
      <div className="mb-4 flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <p className="text-sm font-bold text-ink-soft">
          미점검 <span className="text-ink tabular-nums">{waiting}</span>건{done && <span className="text-mist"> · 점검완료 {finished}건</span>}
        </p>
        <Link
          href={`/admin/homework?subject=${subject}${level ? `&level=${level}` : ""}${done ? "" : "&done=1"}`}
          className="flex items-center gap-2 text-sm font-bold text-ink-soft transition hover:text-brand-600"
        >
          <span
            aria-hidden
            className={cn("flex size-5 items-center justify-center rounded-md border-2 transition", done ? "border-brand-500 bg-brand-500 text-white" : "border-line bg-paper")}
          >
            {done && (
              <svg viewBox="0 0 24 24" className="h-3.5 w-3.5 fill-none stroke-current stroke-[3.5]">
                <path d="m5 13 5 5L19 7" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            )}
          </span>
          점검완료 포함
          <span className="sr-only">{done ? " — 지금 켜짐, 누르면 끕니다" : " — 지금 꺼짐, 누르면 켭니다"}</span>
        </Link>
      </div>

      {/* 기본값으로 걸린 필터는 **말해 준다** — 안 그러면 반대 과목 숙제가 사라진 것처럼 보인다 */}
      {defaulted && (
        <p className="-mt-2 mb-4 text-xs text-mist">
          {subjectTab(subject)} 숙제부터 보여 주고 있어요. 위에서 과목·레벨을 바꿀 수 있고, 칸의 숫자가 그쪽에 남은 미점검 건수예요.
        </p>
      )}

      {rows.length === 0 ? (
        <EmptyState
          icon="homework"
          title={done ? "해당하는 숙제가 없어요" : "점검할 숙제가 없어요"}
          description="수강생이 숙제업로드에서 사진 · 음성 파일을 올리면 여기에 모여요. 다른 과목·레벨 칸의 숫자도 확인해 보세요."
        />
      ) : (
        <>
          <HomeworkList rows={rows} />
          {rows.length >= LIMIT && <p className="mt-4 text-center text-xs text-mist">최근 {LIMIT}건만 보여요. 과목·레벨로 좁혀 주세요.</p>}
        </>
      )}
    </>
  );
}

/**
 * 목록 한 줄에 들어갈 글자는 **서버가 다 만든다** (클라이언트에서 날짜 문구를 다시 짓지 않는다).
 * `early` — 수업 전에 낸 숙제 (이름 검색에서만 센다, `_lib/early.ts`)
 */
function toRows(
  subs: readonly Submission[],
  names: Map<string, PersonName>,
  phones: Map<string, string>,
  showPhone: boolean,
  early: ReadonlySet<number> = new Set(),
): HomeworkRow[] {
  return subs.map((s) => {
    const files = [...(s.homework_files ?? [])].sort((a, b) => a.created_at.localeCompare(b.created_at) || a.id - b.id);
    // 올린 지 30일이 지난 파일은 지웠다 (2026-12-09 Alan, `student-file-retention.ts`) — 개수(`sub` · `meta`)는 그대로, 보기 · 듣기에서만 뺀다
    const kept = files.filter((f) => !isPastRetention(f.created_at));
    // 사진(넘겨 보기) · 음성(플레이어, 2026-10-07) · 그 밖(옛 첨부, 링크) — 가르는 곳은 `homeworkFileKind` 한곳이다
    const ofKind = (k: ReturnType<typeof homeworkFileKind>) => kept.filter((f) => homeworkFileKind(f.content_type) === k).map((f) => ({ id: f.id, name: f.file_name }));
    const at = formatDate(s.created_at, { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" });
    const parts = [s.class_date ? `${classDayLabel(s.class_date)} 수업` : null, homeworkFilesLabel(files) || null].filter(Boolean) as string[];
    const checked = s.status === "checked";
    const checker = s.checked_by ? names.get(s.checked_by)?.name : undefined;
    return {
      id: s.id,
      name: names.get(s.user_id)?.name || "이름 없음",
      phone: showPhone ? (phones.get(s.user_id) ?? null) : null,
      label: s.level != null && s.subject ? homeworkLabel(s.level, s.subject) : null,
      sub: parts.join(" · ") || "올린 파일 없음",
      at,
      meta: [
        ...parts,
        `${at} 제출`,
        checked ? `점검완료${checker ? ` · ${checker}` : ""}${s.checked_at ? ` · ${formatDate(s.checked_at, { month: "numeric", day: "numeric" })}` : ""}` : null,
      ]
        .filter(Boolean)
        .join(" · "),
      checked,
      question: s.question,
      feedback: s.feedback,
      photos: ofKind("photo"),
      audios: ofKind("audio"),
      files: ofKind("other"),
      purged: files.length - kept.length,
      early: early.has(s.id),
    };
  });
}
