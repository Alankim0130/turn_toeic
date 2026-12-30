import { describe, it, expect } from "vitest";
import { enrollmentLines, enrollmentPhases, orderClassLines, sectionChip, sectionSummary } from "./queries";
import { week5SectionIds, collapseWeek5 } from "@/lib/week5";

const term = { year: 2026, month: 9 };
const course = { name: "650+ 왕기초반", target_score: 650, program: "score" };

/** 같은 (기수·강좌·시간대)의 월수금 + 화목금 = 주5일 한 쌍 */
const mwf = { id: 1, term_id: 9, course_id: 65, track: "mwf", time_block: "10:00~12:10", start_time: null, term, course };
const ttf = { id: 2, term_id: 9, course_id: 65, track: "ttf", time_block: "10:00~12:10", start_time: null, term, course };
/** 화목금만 등록한 주3일 학생 */
const solo = { id: 3, term_id: 9, course_id: 75, track: "ttf", time_block: "11:10~12:10", start_time: null, term, course: { name: "750+ 유형마스터", target_score: 750, program: "score" } };

describe("sectionChip — 명단 카드의 반 배지", () => {
  it("레벨 숫자로 줄이고 트랙·시간을 붙여 쓴다", () => {
    expect(sectionChip(mwf)).toBe("9월 · 650+ · 월수금 10:00~12:10");
  });

  it("스파르타는 레벨 앞에 붙인다", () => {
    const s = { ...mwf, course: { name: "스파르타 650+ 중급속성", target_score: 650, program: "sparta" } };
    expect(sectionChip(s)).toBe("9월 · 스파르타 650+ · 월수금 10:00~12:10");
  });

  it("주5일이면 트랙 대신 주5일로 적는다 (2026-09-19 Alan)", () => {
    const week5 = week5SectionIds([mwf, ttf]);
    expect(sectionChip(mwf, week5)).toBe("9월 · 650+ · 주5일 10:00~12:10");
    expect(sectionChip(ttf, week5)).toBe("9월 · 650+ · 주5일 10:00~12:10");
  });

  it("한 트랙만 들으면 주3일이라 트랙 이름 그대로다", () => {
    const week5 = week5SectionIds([solo]);
    expect(sectionChip(solo, week5)).toBe("9월 · 750+ · 화목금 11:10~12:10");
  });

  it("레벨을 못 읽으면 강좌 이름을 그대로 쓴다 — 짐작하지 않는다", () => {
    const s = { ...mwf, course: { name: "특별반", target_score: null, program: "score" } };
    expect(sectionChip(s)).toBe("9월 · 특별반 · 월수금 10:00~12:10");
  });

  it("반이 없으면 반 미배정", () => {
    expect(sectionChip(null)).toBe("반 미배정");
  });

  // 2026-12-30 Alan — "650 + 750 수강생은 650 스파르타라고 이름을 맞춰줘 · 650 + 850은 750 스파르타 · 750 + 850은 850 스파르타"
  it("방학달 속성반은 쌤들이 부르는 이름(수강증의 목표 숫자)으로 — 합반 650 · 스파르타 650+ 는 750 · 스파르타 750+ 는 850", () => {
    const jan = { year: 2027, month: 1 };
    const base = { id: 1, track: "mwf", time_block: "12:30~17:00", term: jan };
    expect(sectionChip({ ...base, time_block: "10:00~14:40", course: { name: "스파르타 650+750 속성반", target_score: 650, program: "combo" } })).toBe("1월 · 650 스파르타 · 월수금 10:00~14:40");
    expect(sectionChip({ ...base, course: { name: "스파르타 650+ 중급속성", target_score: 650, program: "sparta" } })).toBe("1월 · 750 스파르타 · 월수금 12:30~17:00");
    expect(sectionChip({ ...base, course: { name: "스파르타 750+ 실전속성", target_score: 750, program: "sparta" } })).toBe("1월 · 850 스파르타 · 월수금 12:30~17:00");
    // 주5일 짝은 한 칩
    expect(sectionChip({ ...base, course: { name: "스파르타 650+ 중급속성", target_score: 650, program: "sparta" } }, new Set([1]))).toBe("1월 · 750 스파르타 · 주5일 12:30~17:00");
    // 달을 적지 않는 화면은 그 화면의 달을 넘긴다 (반에 기수를 싣지 않았을 때)
    expect(sectionChip({ id: 1, track: "ttf", time_block: "15:40~20:40", course: { name: "스파르타 750+ 실전속성", target_score: 750, program: "sparta" } }, undefined, { withTerm: false, month: 2 })).toBe(
      "850 스파르타 · 화목금 15:40~20:40",
    );
    // 평달 스파르타 · 방학달 점수보장반 · 2주완성은 예전 그대로
    expect(sectionChip({ ...base, term: { year: 2027, month: 3 }, time_block: "10:00~13:40", course: { name: "스파르타 650+ 중급속성", target_score: 650, program: "sparta" } })).toBe("3월 · 스파르타 650+ · 월수금 10:00~13:40");
    expect(sectionChip({ ...base, time_block: "10:00~11:00", course: { name: "650+ 왕기초반", target_score: 650, program: "score" } })).toBe("1월 · 650+ · 월수금 10:00~11:00");
    expect(sectionChip({ ...base, time_block: "15:40~17:00", course: { name: "850+ 2주완성", target_score: 850, program: "twoweek" } })).toBe("1월 · 850+ 2주완성 · 월수금 15:40~17:00");
  });


  // 스터디 신청자처럼 화면 전체가 한 기수인 곳 — 줄마다 `9월` 이 되풀이되면 레벨·시간이 뒤로 밀린다
  it("withTerm: false 면 달을 뺀다 (2026-09-19 Alan — 인증 표의 반)", () => {
    const week5 = week5SectionIds([mwf, ttf]);
    expect(sectionChip(mwf, week5, { withTerm: false })).toBe("650+ · 주5일 10:00~12:10");
    expect(sectionChip(solo, undefined, { withTerm: false })).toBe("750+ · 화목금 11:10~12:10");
    expect(sectionChip(null, undefined, { withTerm: false })).toBe("반 미배정");
  });
});

describe("명단 카드가 주5일 두 줄을 한 줄로 합친다", () => {
  const rows = [
    { id: 11, mode: "onsite", section: mwf },
    { id: 12, mode: "onsite", section: ttf },
    { id: 13, mode: "live", section: solo },
  ];

  it("주5일 짝은 월수금 줄만 남고, 주3일 줄은 그대로 남는다", () => {
    const week5 = week5SectionIds(rows.map((r) => r.section));
    const kept = collapseWeek5(rows, (r) => r.section, week5);
    expect(kept.map((r) => r.id)).toEqual([11, 13]);
    expect(kept.map((r) => sectionChip(r.section, week5))).toEqual([
      "9월 · 650+ · 주5일 10:00~12:10",
      "9월 · 750+ · 화목금 11:10~12:10",
    ]);
  });

  it("다른 학생의 반과는 짝이 되지 않는다 — 학생마다 따로 센다", () => {
    // 학생 A 는 월수금만, 학생 B 는 화목금만 → 둘 다 주3일이다
    expect(week5SectionIds([mwf]).size).toBe(0);
    expect(week5SectionIds([ttf]).size).toBe(0);
  });
});

describe("학생 관리 반 배정 — 주5일은 한 줄 (2026-10-02 Alan)", () => {
  const oct = { year: 2026, month: 10 };
  const sec = (id: number, track: string, extra: Partial<{ term_id: number; time_block: string; enrollment_opens_at: string; closes_at: string; term: { year: number; month: number } }> = {}) => ({
    id,
    term_id: 10,
    course_id: 65,
    track,
    time_block: "10:00~12:10",
    start_time: null,
    end_time: null,
    closes_at: "2026-11-01",
    term: oct,
    course: { name: "650+ 왕기초반" },
    ...extra,
  });

  it("월수금 + 화목금 두 배정이 `주5일` 한 줄이 되고, 그 줄이 두 배정을 함께 가진다 (해제도 둘 같이)", () => {
    const lines = enrollmentLines(
      [
        { id: 21, mode: "onsite", status: "active", section: sec(1, "mwf") },
        { id: 22, mode: "onsite", status: "active", section: sec(2, "ttf") },
      ],
      { withEnd: true },
    );
    expect(lines).toEqual([
      { key: "21-22", ids: [21, 22], week5: true, label: "10월 · 650+ 왕기초반 · 주5일 · 10:00~12:10 · 현장", opensAt: null, closesAt: "2026-11-01", statuses: ["active"] },
    ]);
  });

  it("화목금이 먼저 와도 월수금 줄로 선다 — 순서가 바뀌어도 같은 줄", () => {
    const lines = enrollmentLines([
      { id: 22, mode: "onsite", section: sec(2, "ttf") },
      { id: 21, mode: "onsite", section: sec(1, "mwf") },
    ]);
    expect(lines.map((l) => l.ids)).toEqual([[21, 22]]);
  });

  it("두 트랙의 수강 방식이 다르면 둘 다 적는다 — 한쪽만 적으면 없는 말이 된다", () => {
    const [line] = enrollmentLines([
      { id: 21, mode: "onsite", section: sec(1, "mwf") },
      { id: 22, mode: "live", section: sec(2, "ttf") },
    ]);
    expect(line.label).toBe("10월 · 650+ 왕기초반 · 주5일 · 10:00~12:10 · 현장 · 불라방");
  });

  it("주3일 · 다른 달은 트랙 그대로 한 줄씩 — 9월 월수금 + 10월 화목금은 주5일이 아니다", () => {
    const lines = enrollmentLines([
      { id: 31, mode: "onsite", section: sec(5, "mwf", { term_id: 9, closes_at: "2026-10-03" }) },
      { id: 32, mode: "onsite", section: sec(6, "ttf") },
    ]);
    expect(lines.map((l) => [l.ids, l.week5, l.closesAt])).toEqual([
      [[31], false, "2026-10-03"],
      [[32], false, "2026-11-01"],
    ]);
    expect(lines[1].label).toBe("10월 · 650+ 왕기초반 · 화목금 · 10:00~12:10 · 현장");
  });

  it("반이 지워진 배정도 한 줄로 남는다 (해제할 수 있게)", () => {
    expect(enrollmentLines([{ id: 41, mode: "onsite", section: null }])).toEqual([
      { key: "41", ids: [41], week5: false, label: "반 미배정", opensAt: null, closesAt: null, statuses: ["active"] },
    ]);
  });

  it("단계는 반의 개강일 · 종강일로 — 미리 배정된 다음 달 반은 예비등록, 종강 뒤는 만료 (2026-10-13 월 넘김 점검)", () => {
    const [oct10, nov11] = enrollmentLines([
      { id: 51, mode: "live", status: "active", section: sec(1, "mwf", { enrollment_opens_at: "2026-10-06", closes_at: "2026-11-03" }) },
      { id: 52, mode: "live", status: "active", section: sec(7, "mwf", { term_id: 11, term: { year: 2026, month: 11 }, enrollment_opens_at: "2026-11-04", closes_at: "2026-12-01" }) },
    ]);
    expect([oct10.opensAt, oct10.closesAt, nov11.opensAt, nov11.closesAt]).toEqual(["2026-10-06", "2026-11-03", "2026-11-04", "2026-12-01"]);
    // 10월 셋째 주 — 10월은 수강 중, 11월은 예비등록 (배정 행은 둘 다 active 지만 뜻이 다르다)
    expect(enrollmentPhases(oct10, "2026-10-20")).toEqual(["active"]);
    expect(enrollmentPhases(nov11, "2026-10-20")).toEqual(["preliminary"]);
    // 10월 종강일까지는 수강 중 · 다음 날 만료 / 11월 개강일부터 수강 중
    expect(enrollmentPhases(oct10, "2026-11-03")).toEqual(["active"]);
    expect(enrollmentPhases(oct10, "2026-11-04")).toEqual(["expired"]);
    expect(enrollmentPhases(nov11, "2026-11-04")).toEqual(["active"]);
    expect(enrollmentPhases(nov11, "2026-12-02")).toEqual(["expired"]);
  });

  it("단계 — 날짜를 모르는 줄 · active 가 아닌 배정은 그대로 둔다", () => {
    expect(enrollmentPhases({ opensAt: null, closesAt: null, statuses: ["active"] }, "2026-10-20")).toEqual(["active"]);
    expect(enrollmentPhases({ opensAt: "2026-10-06", closesAt: "2026-11-03", statuses: ["pending_section"] }, "2026-10-20")).toEqual(["pending_section"]);
    // 주5일 두 트랙이 같은 단계면 하나만
    expect(enrollmentPhases({ opensAt: "2026-11-04", closesAt: "2026-12-01", statuses: ["active", "active"] }, "2026-10-20")).toEqual(["preliminary"]);
  });

  it("sectionSummary 의 예전 부르기(방식 하나)는 그대로다", () => {
    expect(sectionSummary(sec(1, "mwf"), "live")).toBe("10월 · 650+ 왕기초반 · 월수금 · 10:00~12:10 · 불라방");
    expect(sectionSummary(sec(1, "mwf"), null)).toBe("10월 · 650+ 왕기초반 · 월수금 · 10:00~12:10");
  });

  it("sectionSummary — 방학달 속성반은 쌤들이 부르는 이름으로, 평달 · 과정을 읽지 않은 곳은 강좌 이름 그대로 (2026-12-30)", () => {
    const s = { track: "mwf", time_block: "12:30~17:00", term: { year: 2027, month: 1 } };
    expect(sectionSummary({ ...s, course: { name: "스파르타 650+ 중급속성", program: "sparta", target_score: 650 } }, "onsite", { week5: true })).toBe("1월 · 750 스파르타 · 주5일 · 12:30~17:00 · 현장");
    expect(sectionSummary({ ...s, time_block: "10:00~14:40", course: { name: "스파르타 650+750 속성반", program: "combo", target_score: 650 } }, "live")).toBe("1월 · 650 스파르타 · 월수금 · 10:00~14:40 · 불라방");
    expect(sectionSummary({ ...s, term: { year: 2027, month: 3 }, course: { name: "스파르타 650+ 중급속성", program: "sparta", target_score: 650 } }, null)).toBe("3월 · 스파르타 650+ 중급속성 · 월수금 · 12:30~17:00");
    expect(sectionSummary({ ...s, course: { name: "스파르타 650+ 중급속성" } }, null)).toBe("1월 · 스파르타 650+ 중급속성 · 월수금 · 12:30~17:00");
  });
});

describe("교재주문의 반 — 주문할 때 적어 둔 그 달 불라방 반 전부 (2026-10-27 Alan)", () => {
  // "750 주5일 60분이야. 근데 교재신청에는 월수금으로 교재신청이 들어가있어" — 주문이 대표 반(월수금) 하나만 적어 '월수금' 으로 보였다
  const oct = { year: 2026, month: 10 };
  const c750 = { name: "750+ 유형마스터", target_score: 750, program: "score", course_type: "full" };
  const s = (id: number, track: string, time_block: string, subject: string | null) => ({ id, term_id: 10, course_id: 75, track, time_block, start_time: null, subject, term: oct, course: c750 });

  it("주5일 60분은 한 줄 — 주5일로 적고 단과가 아니다 (월수금 RC · 화목금 LC)", () => {
    expect(orderClassLines([s(1, "mwf", "10:00~11:00", "lc"), s(2, "ttf", "10:00~11:00", "rc")])).toEqual([
      { key: "1-2", label: "10월 · 750+ · 주5일 10:00~11:00", single: null },
    ]);
  });

  it("화목금이 먼저 와도 월수금 줄로 — 순서가 바뀌어도 같은 줄", () => {
    expect(orderClassLines([s(2, "ttf", "10:00~11:00", "rc"), s(1, "mwf", "10:00~11:00", "lc")]).map((l) => l.label)).toEqual(["10월 · 750+ · 주5일 10:00~11:00"]);
  });

  it("주3일 60분은 트랙 그대로 · 단과 이름표", () => {
    expect(orderClassLines([s(1, "mwf", "10:00~11:00", "lc")])).toEqual([{ key: "1", label: "10월 · 750+ · 월수금 10:00~11:00", single: "LC단과" }]);
  });

  it("단과 두 장(다른 시간)은 두 줄 — 주5일로 묶지 않는다", () => {
    const lines = orderClassLines([s(1, "mwf", "10:00~11:00", "lc"), s(4, "ttf", "11:10~12:10", "lc")]);
    expect(lines.map((l) => [l.label, l.single])).toEqual([
      ["10월 · 750+ · 월수금 10:00~11:00", "LC단과"],
      ["10월 · 750+ · 화목금 11:10~12:10", "LC단과"],
    ]);
  });

  it("120분 묶음 반은 과목 칸이 비어 단과 이름표가 없다", () => {
    expect(orderClassLines([s(3, "mwf", "10:00~12:10", null)])).toEqual([{ key: "3", label: "10월 · 750+ · 월수금 10:00~12:10", single: null }]);
  });
});
