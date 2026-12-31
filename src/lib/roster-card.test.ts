import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { cardEnrollments } from "./roster-card";

/**
 * 2027-01-01 Alan — 학생명단 카드에 지난 달 반 줄이 쌓인 캡처(10월 · 11월 · 12월 · 1월)를 보내며
 * "깔끔하게 이번달만 표시되도록 하고 이전기록은 학생을 클릭했을 때 볼 수 있도록 하면 좋겠어".
 */
const row = (id: number, term_id: number, closes_at: string) => ({ id, section: { term_id, closes_at } });
const OCT = [row(1, 140, "2026-10-30"), row(2, 140, "2026-10-30")];
const NOV = [row(3, 141, "2026-11-27"), row(4, 141, "2026-11-27")];
const DEC = [row(5, 142, "2026-12-30"), row(6, 142, "2026-12-30")];
const JAN = [row(7, 143, "2027-01-31"), row(8, 143, "2027-01-31")];
const ids = (rows: { id: number }[]) => rows.map((r) => r.id);

describe("학생명단 카드의 반 줄 — 아직 종강하지 않은 반만, 없으면 가장 최근 달만", () => {
  it("캡처의 모양 — 10 · 11 · 12월은 끝났고 1월은 개강 전: 1월 줄만 남는다", () => {
    expect(ids(cardEnrollments([...OCT, ...NOV, ...DEC, ...JAN], "2027-01-01"))).toEqual([7, 8]);
  });

  it("이번 달 수업 중 + 다음 달 미리 배정 — 둘 다 적는다 (지난 달은 뺀다)", () => {
    expect(ids(cardEnrollments([...NOV, ...DEC, ...JAN], "2026-12-20"))).toEqual([5, 6, 7, 8]);
    // 종강일 당일은 아직 그 달이다
    expect(ids(cardEnrollments([...NOV, ...DEC], "2026-12-30"))).toEqual([5, 6]);
  });

  it("종강한 반뿐이면 가장 최근 달만 (졸업생 · 지난 달 시험 배정) — 그 달의 반은 다", () => {
    expect(ids(cardEnrollments([...OCT, ...NOV, ...DEC], "2027-01-01"))).toEqual([5, 6]);
    // 2주완성(먼저 끝난다)과 한 달 반이 같은 달이면 둘 다
    expect(ids(cardEnrollments([row(9, 142, "2026-12-14"), ...DEC, ...NOV], "2027-01-01"))).toEqual([9, 5, 6]);
  });

  it("배정이 없으면 빈 줄 · 반이 지워진 배정뿐이면 그대로", () => {
    expect(cardEnrollments([], "2027-01-01")).toEqual([]);
    const orphan = [{ id: 1, section: null }];
    expect(cardEnrollments(orphan, "2027-01-01")).toEqual(orphan);
    // 반이 있는 배정이 하나라도 있으면 지워진 반의 줄은 적지 않는다
    expect(ids(cardEnrollments([{ id: 1, section: null }, ...JAN], "2027-01-01"))).toEqual([7, 8]);
  });

  it("학생명단 카드가 이 규칙을 쓴다 — 모든 탭 · 검색에서 같다. 지난 이력은 학생 화면의 반 배정에 다 있다", () => {
    const page = readFileSync(join(process.cwd(), "src/app/admin/students/page.tsx"), "utf8");
    expect(page).toContain("const allEnroll = cardEnrollments(enrollByUser.get(p.id) ?? [], today);");
    // 탭마다 다르게 거르던 예전 줄로 되돌리지 않는다
    expect(page).not.toContain('tab === "active" || tab === "preliminary" ? !!e.section && e.section.closes_at >= today : true');
    // 학생 화면은 그 학생의 배정을 전부 읽어 한 줄씩 그린다 (달로 거르지 않는다)
    const detail = readFileSync(join(process.cwd(), "src/app/admin/students/[id]/page.tsx"), "utf8");
    expect(detail).toContain('.eq("student_id", id)');
    expect(detail).toContain("const lines = enrollmentLines(enrollments ?? [], { withEnd: true });");
  });
});
