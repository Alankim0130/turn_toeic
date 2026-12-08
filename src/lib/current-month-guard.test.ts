import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { inTerm } from "./term-window";
import { matchSections, type MatchInput } from "./match-sections";

/**
 * 다음 달을 준비하다 이번 달을 고치지 않는다 (2026-12-08 Alan — 1월 등록 준비를 맡기며 "저번에 이렇게 수정하는데 현재달에 영향을 미친것 같은데,
 * 절대로 안돼! 이번달에도 수업을 진행하고 있고, 학생들이 이용중이니깐").
 * 시간표 설정은 이번 달로 열리고, 줄을 고치면 그 달 반이 바로 따라간다 — 수업 중인 달은 저장마다 체크를 한 번 더 받는다.
 */
describe("시간표 설정 — 수업 중인 달은 체크해야 저장된다", () => {
  const dec = { id: 12, year: 2026, month: 12, enrollment_opens_at: "2026-12-02", closes_at: "2026-12-31" };
  const jan = { id: 1, year: 2027, month: 1, enrollment_opens_at: "2027-01-04", closes_at: "2027-01-31" };

  it("12월 기수는 개강일~종강일 동안 수업 중 · 1월 기수는 개강 전이라 아니다", () => {
    expect(inTerm("2026-12-10", dec)).toBe(true);
    expect(inTerm("2026-12-10", jan)).toBe(false);
    expect(inTerm("2027-01-04", jan)).toBe(true);
    expect(inTerm("2027-01-01", dec)).toBe(false);
  });

  it("저장 액션은 시간표 줄을 읽기 전에 수업 중인 달의 체크를 본다 · 기수를 못 읽으면 저장하지 않는다", () => {
    const actions = readFileSync("src/app/admin/timetable/actions.ts", "utf8");
    const fn = actions.slice(actions.indexOf("export async function saveTimetableSlot"), actions.indexOf("export async function deleteTimetableSlot"));
    expect(fn).toMatch(/if \(termError\) done\(month, \{ error:/);
    expect(fn).toMatch(/liveTerm && inTerm\(todayKST\(\), liveTerm\) && str\(formData, "confirm_live"\) !== "on"/);
    expect(fn.indexOf('"confirm_live"')).toBeLessThan(fn.indexOf("loadGroup("));
  });

  it("화면은 수업 중인 달에 경고를 띄우고 줄 저장 · 새 시간대 폼마다 체크 칸(required)을 둔다", () => {
    const page = readFileSync("src/app/admin/timetable/page.tsx", "utf8");
    expect(page).toMatch(/const live = !!term && inTerm\(today, term\);/);
    expect(page).toMatch(/지금 수업 중인 달이에요/);
    expect(page).toMatch(/<input type="checkbox" name="confirm_live" required/);
    expect(page.match(/\{live && <LiveConfirm \/>\}/g)?.length).toBe(2);
  });
});

describe("수강증 — 650+750 합반 속성반 수강증을 650 중급속성 반에 넣지 않는다", () => {
  const sections = [
    { id: 1, track: "mwf", time_block: "12:30~17:00", term: { year: 2027, month: 1 }, course: { target_score: 650, program: "sparta" } },
    { id: 2, track: "ttf", time_block: "12:30~17:00", term: { year: 2027, month: 1 }, course: { target_score: 650, program: "sparta" } },
  ];
  const input = (levels: number[]): MatchInput => ({
    level: levels[0],
    levels,
    courseLevel: null,
    program: "sparta",
    weekly: 5,
    tracks: ["mwf", "ttf"],
    time: { timeBlock: "12:30~17:00" } as MatchInput["time"],
    courseMonth: 1,
    startMonth: null,
    weeks: 4,
  });

  it("레벨이 650 · 750 둘이면 사람이 본다 · 하나이거나 650 + 850 이면 예전처럼 맞춘다", () => {
    expect(matchSections(input([650, 750]), sections as never).result).toMatchObject({ kind: "ambiguous" });
    expect(matchSections(input([650]), sections as never).result).toMatchObject({ kind: "match", sectionIds: [1, 2] });
    expect(matchSections(input([650, 850]), sections as never).result).toMatchObject({ kind: "match", sectionIds: [1, 2] });
  });
});
