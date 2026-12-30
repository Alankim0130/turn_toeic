import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * 저녁 시간을 품는 속성반 학생의 다시보기 (2026-12-30 Alan — "그 반도 저녁 화목반은 온라인 수업이잖아?").
 *
 * 1월 스파르타 15:40~20:40 = 850 15:40 + 저녁 650(750) 18:30 · 19:40 (월수금 현장 · 화목금 인강). 일반 저녁반 학생은 같은 과정 · 과목의
 * 가장 이른 낮 반(10:00 · 11:10) 녹화본을 보는데, 속성반 학생에게는 같은 강좌의 더 이른 속성반(12:30~17:00)이 품는 12:30 · 13:40 녹화본이 열렸다 —
 * 학생 화면(`getMyReplays`)이 찾는 오전 짝은 정책이 막았다. 이제 품는 저녁 반의 낮 짝을 연다.
 * 실제 함수로는 1월 모양의 작은 DB 에서 돌려 봤다 (속성반 저녁 주5일 → 650 10:00 · 11:10 두 트랙 · 실전속성 화목금 → 750 10:00 · 11:10 ·
 * 저녁 묶음 · 저녁 한 시간 · 낮 속성반 · 오전 반 · 합반은 그대로 · 짝 16 → 12). 여기서는 마이그레이션과 화면이 그 규칙을 쓰는지 못박는다.
 */
const read = (p: string) => readFileSync(join(process.cwd(), p), "utf8");
const sql = read("supabase/migrations/20261230120000_sparta_evening_replay_source.sql");
const fn = (name: string) => {
  const start = sql.indexOf(`create or replace function ${name}`);
  return sql.slice(start, sql.indexOf("$$;", start));
};

describe("저녁 시간을 품는 속성반 학생은 일반 저녁반처럼 오전 수업 녹화본을 본다", () => {
  it("낮 짝은 점수보장반(시간 반 · 묶음 반)에만 있다 — 속성반 · 합반 · 2주완성은 자신의 짝을 갖지 않는다", () => {
    const body = fn("private.recorded_source_section");
    expect(body).toContain("join public.courses ec on ec.id = e.course_id");
    expect(body).toContain("and ec.program = 'score'");
    // 나머지 짝 규칙은 그대로다 — 같은 강좌 · 트랙 · 과정 · 과목 · 묶음 여부의 가장 이른 낮 반
    expect(body).toContain("and private.is_evening_section(e.id)");
    expect(body).toContain("and not private.is_evening_section(m.id)");
    expect(body).toContain("and m.book_set is not distinct from e.book_set");
    expect(body).toContain("and m.subject is not distinct from e.subject");
    expect(body).toContain("and private.is_package_section(m.id) = private.is_package_section(e.id)");
    expect(body).toMatch(/order by m\.time_block\s+limit 1/);
  });

  it("권한 — 내 반이 품는 저녁 반의 낮 짝(과 그 짝이 품는 반)도 연다. 점수보장반이 아닌 반에 배정된 줄에서만 본다 (정책이 줄마다 부른다)", () => {
    const body = fn("private.has_recorded_replay_access");
    // 예전 갈래는 그대로 — 내 저녁 반의 낮 짝, 그 짝이 묶음 반이면 안의 시간 반까지
    expect(body).toContain("private.recorded_source_section(s.id) = p_section_id");
    expect(body).toContain("or private.section_includes(private.recorded_source_section(s.id), p_section_id)");
    // 새 갈래
    expect(body).toContain("sc.program <> 'score'");
    expect(body).toContain("and private.is_evening_section(c.id)");
    expect(body).toContain("and private.section_includes(s.id, c.id)");
    expect(body).toContain("private.recorded_source_section(c.id) = p_section_id");
    // 등급 · 로그인한 사람 · 개강일~종강일 조건은 그대로다
    expect(body).toContain("private.user_role() in ('student', 'instructor', 'admin', 'assistant')");
    expect(body).toContain("where en.student_id = (select auth.uid())");
    expect(body).toContain("and o.status = 'active'");
    expect(body).toContain("and private.today_kst() between s.enrollment_opens_at and s.closes_at");
    expect(body).toContain("security definer");
  });

  it("학생 화면은 열리는 반(품는 반 포함)마다 짝을 찾는다 — 속성반이 품는 저녁 반의 오전 짝이 조회에 든다", () => {
    const q = read("src/app/my/_lib/queries.ts");
    const body = q.slice(q.indexOf("export async function getMyReplays"), q.indexOf("export type MyReplay"));
    // 내 반 = my_section_ids() (직접 배정 + 품는 반) — 그 반마다 term_recorded_pairs 의 짝을 더한다
    expect(body).toContain('supabase.rpc("my_section_ids"), getMyAccessibleSections()');
    expect(body).toContain("const sources = sections.map((s) => pairs.get(s.id))");
    expect(body).toContain("for (const inner of includes.get(src) ?? []) allowed.add(inner);");
  });
});
