import { describe, expect, it } from "vitest";
import { parseReceipt } from "./receipt";
import { matchSections } from "./match-sections";
import { decideVerification } from "./verify-decision";
import { autoApproveBlockers } from "./auto-approve";
import { heldReady } from "./held-receipt";
import type { EnrollSection } from "./enroll-options";

/**
 * **2027년 1월 방학 자동 등업 미리 보기** (2026-12-08 Alan — "지금 방학으로 들어가게 되면 새로운 반이 열리게 되잖아? 거기에 맞는 자동등업이 제대로
 * 이뤄져야하는데, 이걸 알아볼려면, 반개설이 되어야하지?"). 운영 DB 의 반을 열지 않고, **실제 1월 시간표 모양**(마이그레이션 20261123100000 ·
 * 20261123110000 · 20261204100000 — 650 · 750 은 시간 줄 둘 + 한달완성 줄, 저녁은 화목금 인강, 850 은 80분 15:40~17:00)의 반을 놓고
 * 12월에 올린 1월 수강증이 **받아 두기 → 반 대조 → 자동 승인 조건**을 지나는지 본다. 12월 반이 함께 열려 있어도 1월 수강증은 12월 반에 붙지 않는다.
 * 수강증 글은 실물 꼴(배지 `NN월 과정` · `[4주-MM/DD]` · `수강시간`)을 따른 가짜다 — 실명은 쓰지 않는다.
 * 실물 1월 수강증의 수강시간 글자가 시간표와 다르면(예: 850 이 15:00~17:00 으로 찍힘) 자동 등업이 안 되고 검토로 간다 — 아래 마지막 묶음.
 */

const DEC = { year: 2026, month: 12 };
const JAN = { year: 2027, month: 1 };
const course = (id: number, target: number) => ({ id, name: `${target}`, program: "score", target_score: target });
const C650 = course(1, 650);
const C750 = course(2, 750);
const C850 = course(3, 850);

let seq = 0;
const SECTIONS: EnrollSection[] = [];
const add = (term: typeof JAN, c: typeof C650, time_block: string, subjects: { mwf: string | null; ttf: string | null }) => {
  for (const track of ["mwf", "ttf"] as const) SECTIONS.push({ id: ++seq, track, time_block, term, course: c, subject: subjects[track] });
};
const NONE = { mwf: null, ttf: null };

// 12월(평달, 지금 수업 중) — 1월 수강증이 이 반에 붙으면 안 된다
for (const c of [C650, C750]) {
  add(DEC, c, "10:00~11:00", { mwf: "rc", ttf: "lc" });
  add(DEC, c, "11:10~12:10", { mwf: "lc", ttf: "rc" });
  add(DEC, c, "10:00~12:10", NONE);
}
add(DEC, C850, "12:30~13:40", { mwf: "rc", ttf: "lc" });

// 1월(방학달) — 2027년 겨울 시간표
for (const c of [C650, C750]) {
  for (const [first, second, pack] of [
    ["10:00~11:00", "11:10~12:10", "10:00~12:10"],
    ["12:30~13:30", "13:40~14:40", "12:30~14:40"],
    ["18:30~19:30", "19:40~20:40", "18:30~20:40"],
  ]) {
    add(JAN, c, first, { mwf: "rc", ttf: "lc" });
    add(JAN, c, second, { mwf: "lc", ttf: "rc" });
    add(JAN, c, pack, NONE);
  }
}
add(JAN, C850, "15:40~17:00", { mwf: "rc", ttf: "lc" });

const pair = (term: typeof JAN, c: typeof C650, tb: string) =>
  ["mwf", "ttf"].map((t) => SECTIONS.find((s) => s.term === term && s.track === t && s.course === c && s.time_block === tb)!.id);
const one = (term: typeof JAN, c: typeof C650, tb: string, track: "mwf" | "ttf") =>
  SECTIONS.find((s) => s.term === term && s.track === track && s.course === c && s.time_block === tb)!.id;

/** 12월 10일에 캡처한 1월 수강증 (가짜 이름) */
const receipt = (lines: string[]) =>
  parseReceipt(["현재시간 2026-12-10 10:12:30", ...lines, "수강생 김민수", "수강센터 부산 서면센터", "강사 이영수 .이혜영"].join("\n"));
const CLEAN = { duplicateImage: false, staleCapture: false, sameCapture: false, alreadyEnrolled: [] as number[], decidedBefore: null };
const TODAY = "2026-12-10";

/** 1월 반이 열린 뒤 — 판정 → 대조 → 자동 승인 조건 (이름이 가입 실명과 같고 다른 신호가 없을 때) */
function run(lines: string[]) {
  const p = receipt(lines);
  const decision = decideVerification(p, [DEC, JAN], TODAY);
  const match = matchSections(p, SECTIONS);
  const matched = match.result.kind === "match" ? match.result : null;
  const blockers = autoApproveBlockers({ parsed: p, nameMatches: true, flags: CLEAN, matched: !!matched, periodUnclear: matched?.periodUnclear === true, monthUnclear: matched?.monthUnclear === true });
  return { p, decision, result: match.result, blockers };
}

describe("1월 반이 아직 없을 때 (12월 10일 등록 시작) — 받아 뒀다가 반이 열리면 다시 맞춘다", () => {
  const p = receipt(["01월 과정", "역전토익 [종합반]", "650 목표", "강의실 온라인 강의", "수강요일 [4주-01/04] 주5일 (월18회 라이브방송)", "수강시간 10:00~12:10"]);

  it("12월 반만 열려 있으면 1월 수강증은 거절도 12월 배정도 아니고 '받아 두기'", () => {
    expect(p.courseMonth).toBe(1);
    expect(decideVerification(p, [DEC], TODAY)).toMatchObject({ kind: "upcoming", month: 1 });
  });

  it("1월 650 반이 열리면 다시 맞출 때가 된다 — 750 반만 열렸으면 계속 기다린다", () => {
    const stored = { level: p.level, program: p.program };
    expect(heldReady(1, stored, SECTIONS.filter((s) => s.term === DEC))).toBe(false);
    expect(heldReady(1, stored, SECTIONS.filter((s) => s.term === DEC || s.course === C750))).toBe(false);
    expect(heldReady(1, stored, SECTIONS)).toBe(true);
  });
});

describe("1월 반이 열린 뒤 — 시간표 모양마다 1월 반에 자동 등업 (12월 반에는 안 붙는다)", () => {
  it("650 한달완성(2시간) 10:00~12:10 주5일 불라방 — 1월 한달완성 두 반", () => {
    const r = run(["01월 과정", "역전토익 [종합반]", "650 목표", "강의실 온라인 강의", "수강요일 [4주-01/04] 주5일 (월18회 라이브방송)", "수강시간 10:00~12:10"]);
    expect(r.decision.kind).toBe("review");
    expect(r.result).toEqual({ kind: "match", sectionIds: pair(JAN, C650, "10:00~12:10"), term: "2027-01" });
    expect(r.blockers).toEqual([]);
  });

  it("750 한 시간 12:30~13:30 주3일 월수금 현장 — 1월 월수금 그 시간 반 하나", () => {
    const r = run(["01월 과정", "역전토익 [종합반]", "750 목표", "강의실 본관 701호", "수강요일 [4주-01/04] 월수금 (월9회)", "수강시간 12:30~13:30"]);
    expect(r.result).toEqual({ kind: "match", sectionIds: [one(JAN, C750, "12:30~13:30", "mwf")], term: "2027-01" });
    expect(r.blockers).toEqual([]);
  });

  it("650 저녁 18:30~20:40 주5일 (월수금 현강 + 화목금 인강) — 1월 저녁 한달완성 두 반", () => {
    const r = run(["01월 과정", "역전토익 [종합반]", "650 목표", "강의실 본관 701호", "수강요일 [4주-01/04] 주5일 (월18회) 월수금(현강)+화목금(인강)", "수강시간 18:30~20:40"]);
    expect(r.result).toEqual({ kind: "match", sectionIds: pair(JAN, C650, "18:30~20:40"), term: "2027-01" });
    expect(r.blockers).toEqual([]);
  });

  it("850 80분 15:40~17:00 주5일 불라방 — 1월 850 두 반 (월수금 RC · 화목금 LC)", () => {
    const r = run(["01월 과정", "역전토익 [종합반]", "850 목표", "강의실 온라인 강의", "수강요일 [4주-01/04] 주5일 (월18회 라이브방송)", "수강시간 15:40~17:00"]);
    expect(r.result).toEqual({ kind: "match", sectionIds: pair(JAN, C850, "15:40~17:00"), term: "2027-01" });
    expect(r.blockers).toEqual([]);
  });

  it("배지를 못 읽어도 수강요일 줄의 개강일(01/04)로 1월이다 — 12월 같은 시각 반에 붙지 않는다", () => {
    const r = run(["역전토익 [종합반]", "650 목표", "강의실 온라인 강의", "수강요일 [4주-01/04] 주5일 (월18회 라이브방송)", "수강시간 10:00~11:00"]);
    expect(r.p.courseMonth).toBeNull();
    expect(r.p.startMonth).toBe(1);
    expect(r.result).toEqual({ kind: "match", sectionIds: pair(JAN, C650, "10:00~11:00"), term: "2027-01" });
  });

  it("12월 수강증은 그대로 12월 반에 붙는다 (1월 반이 열려 있어도)", () => {
    const r = run(["12월 과정", "역전토익 [종합반]", "650 목표", "강의실 온라인 강의", "수강요일 [4주-12/02] 주5일 (월18회 라이브방송)", "수강시간 10:00~12:10"]);
    expect(r.result).toEqual({ kind: "match", sectionIds: pair(DEC, C650, "10:00~12:10"), term: "2026-12" });
  });
});

describe("자동 등업이 안 되고 검토로 가는 것 — 1월 실물 수강증이 오면 볼 것", () => {
  it("850 수강시간이 15:00~17:00 으로 찍히면(화목금 15:00~15:30 문제 풀이 포함) 맞는 반이 없어 검토로 간다", () => {
    const r = run(["01월 과정", "역전토익 [종합반]", "850 목표", "강의실 온라인 강의", "수강요일 [4주-01/04] 주5일 (월18회 라이브방송)", "수강시간 15:00~17:00"]);
    expect(r.result.kind).toBe("none");
    expect(r.blockers).toContain("no_match");
  });

  it("1월 시간표에 없는 속성반 수강증은 맞는 반이 없어 검토로 간다 — 1월에 열면 그 반을 시간표에 넣고 열어야 한다", () => {
    const r = run(["01월 과정", "역전토익 [종합반] 프리미어반", "650 목표 중급속성", "강의실 본관 701호", "수강요일 [4주-01/04] 주5일 (월18회) 프리미어반", "수강시간 12:30~16:50"]);
    expect(r.p.program).toBe("sparta");
    expect(r.result.kind).toBe("none");
  });
});
