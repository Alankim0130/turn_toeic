import { describe, expect, it } from "vitest";
import { collapseIncludedSections } from "./included-sections";

/**
 * 2027년 1월 모양 (2026-12-30 학생명단 캡처) — 반 id 는 지어낸 것.
 * 품는 관계는 DB 가 주는 값 그대로 넣는다 (`term_section_includes` — 합반은 오전 650 · 오후 750, 스파르타는 겹치는 시간 반).
 */
type S = { id: number; name: string; track: "mwf" | "ttf" };
const sec = (id: number, name: string, track: "mwf" | "ttf"): S => ({ id, name, track });
// 월수금 1xx · 화목금 2xx
const H = {
  mwf: { a650: sec(101, "650 10:00", "mwf"), b650: sec(102, "650 11:10", "mwf"), c650: sec(103, "650 12:30", "mwf"), d650: sec(104, "650 13:40", "mwf"), c750: sec(113, "750 12:30", "mwf"), d750: sec(114, "750 13:40", "mwf"), h850: sec(121, "850 15:40", "mwf") },
  ttf: { a650: sec(201, "650 10:00", "ttf"), b650: sec(202, "650 11:10", "ttf"), c650: sec(203, "650 12:30", "ttf"), d650: sec(204, "650 13:40", "ttf"), c750: sec(213, "750 12:30", "ttf"), d750: sec(214, "750 13:40", "ttf"), h850: sec(221, "850 15:40", "ttf") },
};
const COMBO = { mwf: sec(131, "합반 10:00~14:40", "mwf"), ttf: sec(231, "합반 10:00~14:40", "ttf") };
const S650 = { mwf: sec(141, "스파르타 650+ 12:30~17:00", "mwf"), ttf: sec(241, "스파르타 650+ 12:30~17:00", "ttf") };
const S750 = { mwf: sec(151, "스파르타 750+ 12:30~17:00", "mwf"), ttf: sec(251, "스파르타 750+ 12:30~17:00", "ttf") };
const PKG650 = sec(161, "650 10:00~12:10", "mwf");
const includes = new Map<number, number[]>([
  [COMBO.mwf.id, [H.mwf.a650.id, H.mwf.b650.id, H.mwf.c750.id, H.mwf.d750.id]],
  [COMBO.ttf.id, [H.ttf.a650.id, H.ttf.b650.id, H.ttf.c750.id, H.ttf.d750.id]],
  [S650.mwf.id, [H.mwf.c650.id, H.mwf.d650.id, H.mwf.h850.id]],
  [S650.ttf.id, [H.ttf.c650.id, H.ttf.d650.id, H.ttf.h850.id]],
  [S750.mwf.id, [H.mwf.c750.id, H.mwf.d750.id, H.mwf.h850.id]],
  [S750.ttf.id, [H.ttf.c750.id, H.ttf.d750.id, H.ttf.h850.id]],
  [PKG650.id, [H.mwf.a650.id, H.mwf.b650.id]],
]);
const containers = [COMBO.mwf, COMBO.ttf, S650.mwf, S650.ttf, S750.mwf, S750.ttf];

let seq = 0;
const row = (section: S | null, mode = "live") => ({ id: ++seq, mode, section });
const run = (rows: ReturnType<typeof row>[], inc: ReadonlyMap<number, readonly number[]> = includes) =>
  collapseIncludedSections(rows, inc, containers, (c, covered) => ({ ...covered[0], id: -c.id, section: c })).map((r) => r.section?.name ?? "반 미배정");

describe("학생 카드의 반 줄 — 함께 듣는 반은 한 줄로 (2026-12-30 Alan \"등급표시가 너무 정신없어\")", () => {
  it("합반이 품는 시간 반 여덟 개에 직접 배정된 학생(650 스파르타)은 합반 두 줄(주5일 한 칩)만 남는다", () => {
    const rows = [H.mwf.d750, H.ttf.d750, H.mwf.c750, H.ttf.c750, H.mwf.b650, H.ttf.b650, H.mwf.a650, H.ttf.a650].map((s) => row(s));
    expect(run(rows)).toEqual(["합반 10:00~14:40", "합반 10:00~14:40"]);
  });

  it("속성반 + 그 속성반이 품는 시간 반에 함께 배정된 학생은 속성반만 남는다 (750 스파르타 = 스파르타 650+ 반)", () => {
    const rows = [S650.mwf, S650.ttf, H.mwf.h850, H.ttf.h850, H.mwf.d650, H.ttf.d650, H.mwf.c650, H.ttf.c650].map((s) => row(s, "onsite"));
    expect(run(rows)).toEqual(["스파르타 650+ 12:30~17:00", "스파르타 650+ 12:30~17:00"]);
  });

  it("다른 속성반에 잘못 붙은 채 제 시간 반에 직접 배정된 학생은 두 속성반이 다 보인다 — 배정이 어긋난 것을 가리지 않는다", () => {
    // 캡처의 모양: 스파르타 750+ (750반 + 850반) 에 붙어 있고 650 12:30 · 13:40 · 850 에 직접 배정
    const rows = [S750.mwf, S750.ttf, H.mwf.h850, H.ttf.h850, H.mwf.d650, H.ttf.d650, H.mwf.c650, H.ttf.c650].map((s) => row(s, "onsite"));
    expect(run(rows).sort()).toEqual(["스파르타 650+ 12:30~17:00", "스파르타 650+ 12:30~17:00", "스파르타 750+ 12:30~17:00", "스파르타 750+ 12:30~17:00"]);
  });

  it("품는 반 중 하나라도 빠지면 묶지 않는다 — 듣지 않는 시간까지 듣는다고 적지 않는다", () => {
    const rows = [H.mwf.a650, H.mwf.b650, H.mwf.c750].map((s) => row(s));
    expect(run(rows)).toEqual(["650 10:00", "650 11:10", "750 12:30"]);
  });

  it("묶일 줄들의 수강 방식(현장 · 불라방)이 섞였으면 묶지 않는다", () => {
    const rows = [row(H.mwf.a650, "live"), row(H.mwf.b650, "live"), row(H.mwf.c750, "onsite"), row(H.mwf.d750, "live")];
    expect(run(rows)).toHaveLength(4);
  });

  it("묶음 반(120분) + 그 안의 시간 반에 함께 배정됐으면 묶음 반만 — 묶음 반은 배정이 없으면 만들어 내지 않는다", () => {
    expect(run([row(PKG650), row(H.mwf.a650), row(H.mwf.b650)])).toEqual(["650 10:00~12:10"]);
    // 시간 반 둘에만 배정된 학생(60분 둘)은 그대로 — 속성반만 2번 규칙으로 줄이 된다
    expect(run([row(H.mwf.a650), row(H.mwf.b650)])).toEqual(["650 10:00", "650 11:10"]);
  });

  it("보통 학생 · 반 없는 배정은 그대로이고, 품는 관계를 읽지 못한 달은 아무것도 묶지 않는다", () => {
    const rows = [row(H.mwf.a650), row(null)];
    expect(run(rows)).toEqual(["650 10:00", "반 미배정"]);
    const eight = [H.mwf.d750, H.mwf.c750, H.mwf.b650, H.mwf.a650].map((s) => row(s));
    expect(run(eight, new Map())).toHaveLength(4);
  });

  it("묶은 줄은 수강 방식을 이어받고 id 가 음수다 (배정이 아니라 줄의 key)", () => {
    const rows = [H.mwf.a650, H.mwf.b650, H.mwf.c750, H.mwf.d750].map((s) => row(s, "live"));
    const out = collapseIncludedSections(rows, includes, containers, (c, covered) => ({ ...covered[0], id: -c.id, section: c }));
    expect(out).toEqual([{ id: -COMBO.mwf.id, mode: "live", section: COMBO.mwf }]);
  });
});
