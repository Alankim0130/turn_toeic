import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { parseReceipt } from "./receipt";
import { includedOverlapError, isSpartaReceipt, receiptClassError, spartaOverlapError, type PickedSection, type ReceiptClass } from "./sparta-assignment";

/**
 * 2026-12-30 Alan — 틀리게 들어갈 수 있는 경우 셋(다른 속성반 + 시간 반 · 한 트랙만 · 이름으로 고른 반)을 보고 "잘못들어가면 안되잖아".
 * 2027년 1월 운영 시간표 모양: 650 · 750 시간 반(10:00 · 11:10 · 12:30 · 13:40), 850 15:40~17:00,
 * 합반 10:00~14:40(650 스파르타) · 스파르타 650+ 12:30~17:00(750 스파르타 = 650반 + 850반) · 스파르타 750+ 12:30~17:00(850 스파르타 = 750반 + 850반).
 */
const JAN = { month: 1 };
const MAR = { month: 3 };
const C = {
  s650: { id: 1, name: "650+ 왕기초반", program: "score", target_score: 650 },
  s750: { id: 2, name: "750+ 유형마스터", program: "score", target_score: 750 },
  s850: { id: 3, name: "850+ 문제마스터", program: "score", target_score: 850 },
  sp650: { id: 4, name: "스파르타 650+ 중급속성", program: "sparta", target_score: 650 },
  sp750: { id: 5, name: "스파르타 750+ 실전속성", program: "sparta", target_score: 750 },
  combo: { id: 6, name: "스파르타 650+750 속성반", program: "combo", target_score: 650 },
};
let seq = 0;
const sec = (course: (typeof C)[keyof typeof C], track: "mwf" | "ttf", time_block: string, term = JAN, term_id = 143): PickedSection => ({ id: ++seq, term_id, track, time_block, term, course });
const both = (course: (typeof C)[keyof typeof C], time_block: string, term = JAN) => [sec(course, "mwf", time_block, term), sec(course, "ttf", time_block, term)];

/** 1월 실물 모양 수강증 (지어낸 이름) */
const receipt = (lines: string[]): ReceiptClass => {
  const p = parseReceipt(["현재시간 2026-12-26 12:51:19", "01월 과정", "역전토익 [종합반]", ...lines, "수강생 김민수", "수강센터 부산 서면센터", "강사 이혜영 .이영수", "강의실 온라인 강의"].join("\n"));
  return { program: p.program, level: p.level, levels: p.levels, spartaPair: p.spartaPair ?? null, comboChain: p.comboChain ?? false, weekly: p.weekly };
};
const R650 = receipt(["650 목표", "레벨 중급속성", "수강요일 [4주-01/04] 주5일 프리미어반", "(650+750) (월18회 라이브방송)", "수강시간 10:00~14:40"]);
const R750 = receipt(["750 목표", "레벨 실전속성", "수강요일 [4주-01/04] 주5일 프리미어반", "(650+850) (월18회 라이브방송)", "수강시간 12:30~17:00"]);
const R850 = receipt(["850 목표", "수강요일 [4주-01/04] 주5일 프리미어반 (750+850) (월18회)", "수강시간 12:30~17:00"]);
const PLAIN = receipt(["650 목표", "레벨 650+", "수강요일 [4주-01/04] 주5일 (월18회 라이브방송)", "수강시간 10:00~12:10"]);

describe("속성반과 겹치는 다른 반은 함께 배정하지 않는다 (spartaOverlapError)", () => {
  it("속성반 한 반(주5일 두 트랙)만이면 통과", () => {
    expect(spartaOverlapError(both(C.sp650, "12:30~17:00"))).toBeNull();
    expect(spartaOverlapError(both(C.combo, "10:00~14:40"))).toBeNull();
  });

  it("캡처의 모양 — 다른 속성반 + 650 시간 반 + 850 반은 막는다 (책이 열 권 나오는 배정)", () => {
    const picked = [...both(C.sp750, "12:30~17:00"), ...both(C.s650, "12:30~13:30"), ...both(C.s650, "13:40~14:40"), ...both(C.s850, "15:40~17:00")];
    const err = spartaOverlapError(picked);
    expect(err).toContain("850 스파르타 월수금 12:30~17:00");
    expect(err).toContain("속성반 한 반에만");
  });

  it("속성반 + 그 속성반이 품는 시간 반도 막는다 — 품는 시간은 저절로 열린다", () => {
    expect(spartaOverlapError([...both(C.sp650, "12:30~17:00"), sec(C.s850, "mwf", "15:40~17:00")])).not.toBeNull();
    expect(spartaOverlapError([...both(C.combo, "10:00~14:40"), sec(C.s650, "ttf", "10:00~11:00")])).not.toBeNull();
  });

  it("시간이 겹치는 두 속성반(다른 레벨 · 다른 시간대)도 막는다", () => {
    expect(spartaOverlapError([sec(C.sp650, "mwf", "12:30~17:00"), sec(C.sp750, "mwf", "12:30~17:00")])).not.toBeNull();
    expect(spartaOverlapError([sec(C.sp650, "mwf", "12:30~17:00"), sec(C.sp650, "mwf", "15:40~20:40")])).not.toBeNull();
  });

  it("겹치지 않는 시간 · 다른 트랙 · 다른 달 · 속성반이 없는 배정은 보지 않는다", () => {
    expect(spartaOverlapError([sec(C.sp650, "mwf", "12:30~17:00"), sec(C.s650, "mwf", "18:30~19:30")])).toBeNull();
    expect(spartaOverlapError([sec(C.sp650, "mwf", "12:30~17:00"), sec(C.s650, "ttf", "12:30~13:30")])).toBeNull();
    expect(spartaOverlapError([sec(C.sp650, "mwf", "12:30~17:00"), sec(C.s650, "mwf", "12:30~13:30", { month: 2 }, 144)])).toBeNull();
    // 점수보장반끼리(120분 묶음 + 시간 반 등)는 이 규칙이 보지 않는다
    expect(spartaOverlapError([sec(C.s650, "mwf", "10:00~12:10"), sec(C.s650, "mwf", "10:00~11:00")])).toBeNull();
  });
});

describe("속성반 수강증은 그 수강증의 속성반 한 반에만 (receiptClassError)", () => {
  it("판독 — 1월 실물 모양 세 장", () => {
    expect(R650).toMatchObject({ program: "combo", level: 650, comboChain: true, weekly: 5 });
    expect(R750).toMatchObject({ program: "sparta", level: 750, spartaPair: 650, weekly: 5 });
    expect(R850).toMatchObject({ program: "sparta", level: 850, spartaPair: 750, weekly: 5 });
    expect([R650, R750, R850].every(isSpartaReceipt)).toBe(true);
    expect(isSpartaReceipt(PLAIN)).toBe(false);
  });

  it("수강증이 말하는 속성반 두 트랙이면 통과 — 650 스파르타 = 합반 · 750 스파르타 = 스파르타 650+ · 850 스파르타 = 스파르타 750+", () => {
    expect(receiptClassError(R650, both(C.combo, "10:00~14:40"))).toBeNull();
    expect(receiptClassError(R750, both(C.sp650, "12:30~17:00"))).toBeNull();
    expect(receiptClassError(R850, both(C.sp750, "12:30~17:00"))).toBeNull();
  });

  it("이름이 같은 다른 속성반은 막는다 — `750 목표 실전속성 (650+850)` 을 750 실전속성(750반 + 850반) 반에 넣지 않는다", () => {
    const err = receiptClassError(R750, both(C.sp750, "12:30~17:00"));
    expect(err).toContain("650+850");
    expect(err).toContain("850 스파르타");
    expect(receiptClassError(R850, both(C.sp650, "12:30~17:00"))).not.toBeNull();
    expect(receiptClassError(R650, both(C.sp650, "12:30~17:00"))).not.toBeNull();
  });

  it("속성반 수강증인데 시간 반을 하나씩 고르면 막는다 (캡처의 650 스파르타 학생 — 시간 반 여덟)", () => {
    const hours = [...both(C.s650, "10:00~11:00"), ...both(C.s650, "11:10~12:10"), ...both(C.s750, "12:30~13:30"), ...both(C.s750, "13:40~14:40")];
    expect(receiptClassError(R650, hours)).toContain("속성반 반을 골라 주세요");
  });

  it("속성반 + 다른 반을 함께 고르면 막는다", () => {
    expect(receiptClassError(R750, [...both(C.sp650, "12:30~17:00"), sec(C.s650, "mwf", "18:30~19:30")])).toContain("한 반에만");
    expect(receiptClassError(R750, [...both(C.sp650, "12:30~17:00"), ...both(C.sp650, "15:40~20:40")])).toContain("한 반에만");
  });

  it("주5일 수강증에 한 트랙만 고르면 막는다 (책이 절반만 나오는 배정) · 주3일 수강증에 두 트랙도", () => {
    expect(receiptClassError(R750, [sec(C.sp650, "mwf", "12:30~17:00")])).toContain("주5일 수강증");
    expect(receiptClassError({ ...R750, weekly: 3 }, both(C.sp650, "12:30~17:00"))).toContain("주3일 수강증");
    expect(receiptClassError({ ...R750, weekly: 3 }, [sec(C.sp650, "ttf", "12:30~17:00")])).toBeNull();
  });

  it("괄호 짝을 못 읽었으면 목표 숫자로 — 방학달은 쌤들이 부르는 이름의 숫자, 평달은 강좌 레벨", () => {
    const noPair750: ReceiptClass = { program: "sparta", level: 750, levels: [750], spartaPair: null, comboChain: false, weekly: 5 };
    // 1월: 750 목표 = 750 스파르타 = 스파르타 650+ 강좌
    expect(receiptClassError(noPair750, both(C.sp650, "12:30~17:00"))).toBeNull();
    expect(receiptClassError(noPair750, both(C.sp750, "12:30~17:00"))).not.toBeNull();
    expect(receiptClassError({ ...noPair750, level: 650, levels: [650] }, both(C.combo, "10:00~14:40"))).toBeNull();
    // 3월(평달): 750 목표 실전속성 = 스파르타 750+ 강좌
    expect(receiptClassError(noPair750, both(C.sp750, "10:00~13:40", MAR))).toBeNull();
    expect(receiptClassError(noPair750, both(C.sp650, "10:00~13:40", MAR))).not.toBeNull();
    // 목표 숫자가 여럿이거나 못 읽었으면 강좌는 가리지 않는다 (속성반 한 반 · 트랙만 본다)
    expect(receiptClassError({ ...noPair750, level: null, levels: [] }, both(C.sp750, "12:30~17:00"))).toBeNull();
    expect(receiptClassError({ ...noPair750, levels: [650, 750] }, both(C.sp750, "12:30~17:00"))).toBeNull();
  });

  it("속성반이 아닌 수강증에 속성반을 고르면 막고, 보통 수강증 · 판독 결과가 없으면 보지 않는다", () => {
    expect(receiptClassError(PLAIN, both(C.sp650, "12:30~17:00"))).toContain("속성반 수강증으로 읽히지 않았는데");
    expect(receiptClassError(PLAIN, both(C.s650, "10:00~12:10"))).toBeNull();
    expect(receiptClassError(null, both(C.sp750, "12:30~17:00"))).toBeNull();
    expect(receiptClassError(R750, [])).toBeNull();
  });
});

/**
 * 2026-12-31 — 1월 운영 자료로 현장 학생의 출석을 돌려 보다 찾았다: 750 12:30~14:40 묶음 반 수강증을 승인하며 묶음 반과 그 안의 두 시간 반을 함께 골라
 * 한 학생의 하루 수업이 셋(15일 → 45회)이었다. 출석 도장은 직접 배정된 반마다 하나라 하루에 세 번 찍어야 한다. 품는 관계는 DB 가 준다.
 */
describe("품는 반과 그 안의 반은 함께 배정하지 않는다 (includedOverlapError)", () => {
  const pack = sec(C.s750, "mwf", "12:30~14:40");
  const h1 = sec(C.s750, "mwf", "12:30~13:30");
  const h2 = sec(C.s750, "mwf", "13:40~14:40");
  const packT = sec(C.s750, "ttf", "12:30~14:40");
  const h1T = sec(C.s750, "ttf", "12:30~13:30");
  const sparta = sec(C.sp650, "mwf", "12:30~17:00");
  const s850 = sec(C.s850, "mwf", "15:40~17:00");
  // DB `term_section_includes` 가 주는 모양 — 반 → 그 반이 품는 반
  const includes = new Map<number, number[]>([
    [pack.id, [h1.id, h2.id]],
    [packT.id, [h1T.id]],
    [sparta.id, [s850.id]],
  ]);

  it("운영에서 본 모양 — 묶음 반 + 그 안의 시간 반 (두 트랙) 은 막는다", () => {
    const err = includedOverlapError([h2, h1, pack, h1T, packT], includes);
    expect(err).toContain("750+ 유형마스터 월수금 12:30~14:40 반이");
    expect(err).toContain("품는 반 하나에만 배정해요");
    expect(err).toContain("출석을 반마다 따로 찍어야 해요");
    expect(includedOverlapError([pack, h1], includes)).not.toBeNull();
    // 속성반 + 품는 850 반도 (속성반 규칙이 먼저 잡지만 여기서도 같은 답)
    expect(includedOverlapError([sparta, s850], includes)).not.toBeNull();
  });

  it("묶음 반만(주5일 두 트랙) · 시간 반만(60분 둘) · 품지 않는 다른 반과는 통과", () => {
    expect(includedOverlapError([pack, packT], includes)).toBeNull();
    expect(includedOverlapError([h1, h2, h1T], includes)).toBeNull();
    // 월수금 묶음 + 화목금 시간 반 — 다른 트랙이라 품지 않는다
    expect(includedOverlapError([pack, h1T], includes)).toBeNull();
    expect(includedOverlapError([pack, s850], includes)).toBeNull();
    expect(includedOverlapError([pack, h1], new Map())).toBeNull();
    expect(includedOverlapError([], includes)).toBeNull();
  });

  it("세 곳이 다 본다 — 승인 · 배정 수정 · 학생 관리의 반 배정. 품는 관계를 못 읽으면 배정하지 않는다", () => {
    const read = (p: string) => readFileSync(join(process.cwd(), p), "utf8");
    const src = read("src/app/admin/verifications/actions.ts");
    const approve = src.slice(src.indexOf("export async function approveVerification"), src.indexOf("export async function rejectVerification"));
    expect(approve).toContain("const includes = await readTermIncludes(admin, pickedSections.map((s) => s.term_id));");
    expect(approve).toContain('if (!includes) return { error: "고른 반을 확인하지 못했어요. 새로고침한 뒤 다시 시도해 주세요." };');
    expect(approve).toContain("const nested = includedOverlapError(pickedSections, includes);");
    expect(approve.indexOf("includedOverlapError(")).toBeLessThan(approve.indexOf("approveVerificationWith("));
    const update = src.slice(src.indexOf("export async function updateEnrollment"), src.indexOf("export async function setAutoVerify"));
    expect(update).toContain("includedOverlapError([moved as PickedSection, ...sameTerm], includes)");
    expect(update.indexOf("includedOverlapError(")).toBeLessThan(update.indexOf('.update({ section_id: sectionId, mode, status: "active" })'));
    const assign = read("src/app/admin/students/actions.ts");
    const body = assign.slice(assign.indexOf("export async function assignSections"), assign.indexOf("export async function removeEnrollment"));
    expect(body).toContain("const includes = await readTermIncludes(admin, termIds);");
    expect(body).toContain("includedOverlapError([...(sections as PickedSection[]), ...already], includes)");
    expect(body.indexOf("includedOverlapError(")).toBeLessThan(body.indexOf('.from("enrollment_orders")'));
    // 읽기 오류를 "품는 반 없음" 으로 판정하지 않는다
    const lib = read("src/lib/term-includes.ts");
    expect(lib).toContain("if (error || !data) return null;");
    // 출석 도장은 직접 배정된 반마다 — 이 검사가 필요한 까닭 (바뀌면 이 검사도 다시 본다)
    const sql = read("supabase/migrations/20261211110000_attendance_grace_cross.sql");
    expect(sql).toContain("and not exists (");
    expect(sql).toContain("where st.student_id = v_uid and st.section_id = x.section_id and st.class_date = v_today)");
  });
});

describe("승인 · 배정 수정 · 반 배정이 이 규칙을 쓴다", () => {
  const read = (p: string) => readFileSync(join(process.cwd(), p), "utf8");
  it("수강증 승인 — 겹치는 반은 늘 막고, 수강증과 다른 반은 확인 체크로만 넘긴다. 강사 · 관리자 계정은 보지 않는다", () => {
    const src = read("src/app/admin/verifications/actions.ts");
    const body = src.slice(src.indexOf("export async function approveVerification"), src.indexOf("export async function rejectVerification"));
    expect(body).toContain("if (!hiddenFromRoster(owner?.role)) {");
    // 조교에게도 열린 액션이라 등급은 `getProfileNames` 로 읽는다 (profiles 를 직접 읽지 않는다 — `roles.test.ts`)
    expect(body).toContain("getProfileNames(await createClient(), [ver.user_id])");
    expect(body).toContain("const overlap = spartaOverlapError(pickedSections);");
    expect(body).toContain('formData.get("confirm_class") === "on" ? null : receiptClassError(receiptClassOf(ver.ocr_raw, ver.parsed), pickedSections)');
    expect(body).toContain('if (mismatch) return { error: mismatch, confirm: "class" };');
    // 검사가 승인 본체보다 먼저다
    expect(body.indexOf("spartaOverlapError(")).toBeLessThan(body.indexOf("approveVerificationWith("));
    expect(read("src/app/admin/verifications/[id]/DecisionForms.tsx")).toContain('name="confirm_class"');
  });

  it("배정 수정 · 학생 관리의 반 배정 — 그 달 배정 전부로 겹침을 본다", () => {
    const src = read("src/app/admin/verifications/actions.ts");
    const update = src.slice(src.indexOf("export async function updateEnrollment"), src.indexOf("export async function setAutoVerify"));
    expect(update).toContain("spartaOverlapError([moved as PickedSection, ...sameTerm])");
    expect(update.indexOf("spartaOverlapError(")).toBeLessThan(update.indexOf(".update({ section_id: sectionId, mode, status: \"active\" })"));
    const assign = read("src/app/admin/students/actions.ts");
    const body = assign.slice(assign.indexOf("export async function assignSections"), assign.indexOf("export async function removeEnrollment"));
    expect(body).toContain("if (!hiddenFromRoster(target.role)) {");
    expect(body).toContain("spartaOverlapError([...(sections as PickedSection[]), ...already])");
    expect(body.indexOf("spartaOverlapError(")).toBeLessThan(body.indexOf('.from("enrollment_orders")'));
  });
});
