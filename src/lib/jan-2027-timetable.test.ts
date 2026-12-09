import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";

/**
 * 2027년 1월 시간표의 짝 없는 850 2주완성 12:30~14:40 줄 지우기 (2026-12-09 Alan — "850 2주완성이 왜 12:30-14:40이 나왔지? 이건 없어 지워줘").
 * 1월 850 은 15:40~17:00 한 반뿐이다(20261204100000). 운영 DB 를 못 보므로 마이그레이션이 **좁게 · 안전하게** 지우는지 글로 본다
 * (로컬 Postgres 에서 수강생 없음 · 수강생 있음 · 지울 수 없는 참조 · 같은 시간 850 수업 줄 네 경우를 돌려 봤다).
 */
const sql = readFileSync("supabase/migrations/20261209110000_jan_2027_twoweek_1230.sql", "utf8");
const body = sql
  .split("\n")
  .filter((l) => !l.trim().startsWith("--"))
  .join("\n");

describe("1월 850 2주완성 12:30~14:40 지우기", () => {
  it("2027년 1월 · 2주완성 · 850 · 12:30~14:40 줄만 — 12월(지금 수업 중) · 2월은 건드리지 않는다", () => {
    expect(body).toContain("delete from public.timetable_slots s\n   where s.year = 2027 and s.month = 1 and s.level = 850 and s.program = 'twoweek'\n     and s.start_time = '12:30' and s.end_time = '14:40';");
    expect(body).toContain("where t.year = 2027 and t.month = 1");
    expect(body).not.toMatch(/2026|month = 2|month = 12/);
  });

  it("같은 시간에 850 수업 줄이 있으면(짝이 있으면) 지우지 않는다", () => {
    expect(body).toMatch(/if exists \([\s\S]*program = 'score'[\s\S]*start_time >= '12:30' and s\.end_time <= '14:40'[\s\S]*return;/);
  });

  it("그 시간 1월 2주완성 반은 배정된 수강생이 없을 때만 함께 지운다 (반 삭제 화면과 같은 조건)", () => {
    const check = body.indexOf("from public.enrollments e where e.section_id = any (v_sections)");
    const del = body.indexOf("delete from public.class_sections cs where cs.id = any (v_sections)");
    expect(check).toBeGreaterThan(0);
    expect(del).toBeGreaterThan(check);
    expect(body).toMatch(/if v_enrolled > 0 then[\s\S]*return;/);
    expect(body).toContain("c.program = 'twoweek' and c.target_score = 850");
  });

  it("실패하면 통째로 없던 일로 — 배포를 막지 않는다", () => {
    expect(body).toMatch(/exception when others then\s+raise notice/);
  });
});
