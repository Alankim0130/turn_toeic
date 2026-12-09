import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { landingMonth, landingTerms } from "./landing-month";

/** 랜딩 시간표(신규생 안내)의 달 (2026-12-10 Alan — "오늘부터 1월 방학등록이야. 신규생안내는 1월달로 해줘") */

const DEC = { id: 12, year: 2026, month: 12, enrollment_opens_at: "2026-12-01", closes_at: "2026-12-31" };
const JAN = { id: 1, year: 2027, month: 1, enrollment_opens_at: "2027-01-04", closes_at: "2027-01-31" };
const FEB = { id: 2, year: 2027, month: 2, enrollment_opens_at: "2027-02-01", closes_at: "2027-02-28" };

describe("보여 줄 달", () => {
  it("12월 수업 중 · 1월 반이 모집 중이면 1월 — 아니면 12월", () => {
    const { current, next } = landingTerms([DEC, JAN, FEB], "2026-12-10");
    expect(current).toEqual({ y: 2026, m: 12 });
    expect(next?.id).toBe(1);
    expect(landingMonth(current, next, true)).toEqual({ ym: { y: 2027, m: 1 }, recruiting: true });
    expect(landingMonth(current, next, false)).toEqual({ ym: { y: 2026, m: 12 }, recruiting: false });
  });

  it("1월이 되면 기준이 1월 — 2월 반이 아직 안 열렸으면 1월, 열리면 2월 (해를 넘겨도)", () => {
    const { current, next } = landingTerms([DEC, JAN, FEB], "2027-01-05");
    expect(current).toEqual({ y: 2027, m: 1 });
    expect(next?.id).toBe(2);
    expect(landingMonth(current, next, false).ym).toEqual({ y: 2027, m: 1 });
    expect(landingMonth(current, next, true).ym).toEqual({ y: 2027, m: 2 });
  });

  it("12월 종강 뒤 1월 개강 전(1/1~1/3)은 1월 기수 — 달력의 달이 아니라 기수로", () => {
    expect(landingTerms([DEC, JAN], "2027-01-02").current).toEqual({ y: 2027, m: 1 });
  });

  it("다음 달 기수가 없으면 지금 달 · 기수가 하나도 없으면 오늘이 든 달", () => {
    const { current, next } = landingTerms([DEC], "2026-12-10");
    expect(next).toBeNull();
    expect(landingMonth(current, next, true).ym).toEqual({ y: 2026, m: 12 });
    expect(landingTerms([], "2026-12-10").current).toEqual({ y: 2026, m: 12 });
  });

  it("랜딩 시간표가 이 규칙을 쓴다 — 다음 달 반은 '모집 중'(open)만 센다, 읽지 못하면 지금 달", () => {
    const s = readFileSync("src/components/landing/Schedule.tsx", "utf8");
    expect(s).toContain('.eq("term_id", next.id).eq("status", "open")');
    expect(s).toContain("nextRecruiting = !error && (count ?? 0) > 0;");
    expect(s).toContain("지금 ${shown.m}월 수강생을 모집하고 있어요.");
  });
});
