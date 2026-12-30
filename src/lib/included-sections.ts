/**
 * 학생 한 명의 반을 늘어놓을 때 **함께 듣는 반을 한 줄로** (2026-12-30 Alan — 학생명단 카드를 보며
 * "지금 학생관리에서 보면 등급표시가 너무 정신없어. 깔끔하게 딱 표시 부탁해").
 *
 * 겪은 것: 1월 속성반 학생이 속성반이 아니라 **그 반이 품는 시간 반들에 직접 배정**돼 있었다 (수동 등업신청에서 듣는 시간을 하나씩 고른 것).
 * 650 스파르타(650반 + 750반) 학생 카드에 `750+ 13:40` · `750+ 12:30` · `650+ 11:10` · `650+ 10:00` 넷이,
 * 750 스파르타 학생 카드에 속성반 + `850+ 15:40` + `650+ 13:40` + `650+ 12:30` 넷이 섰다.
 *
 * **표시만** 바꾼다 — 배정(`enrollments`)과 권한은 그대로다. 품는 관계는 DB 가 준 것(`term_section_includes`)을 쓰고 여기서 따로 계산하지 않는다:
 *  1. 내 다른 반이 품는 반은 숨긴다 (속성반 + 그 속성반이 품는 850 시간 → 속성반 한 줄. 묶음 반 + 그 안의 시간 반도 같다).
 *  2. 속성반에 배정되지는 않았지만 **그 속성반이 품는 반 전부에 직접 배정**돼 있으면 그 속성반 한 줄로 적는다 (듣는 수업이 그 속성반과 같다).
 *     품는 반 중 하나라도 빠졌거나 그 줄들의 수강 방식(현장 · 불라방)이 섞였으면 묶지 않는다 — 없는 말을 적지 않는다.
 * 품는 관계를 읽지 못한 달은 `includes` 에 없어 그대로 다 보인다 (읽기 오류를 "품는 반 없음" 으로 줄여 적지 않는다 — 더 보일 뿐이다).
 * 순수 함수라 테스트로 굳힌다 (`included-sections.test.ts`).
 */

export type IncludedRow<S extends { id: number }> = { id: number; mode: string | null; section: S | null };

/**
 * @param rows        학생의 배정 (반을 함께 읽은 것)
 * @param includes    반 → 그 반이 품는 반 id (DB `term_section_includes`)
 * @param containers  그 달들의 속성반(스파르타 · 합반) 반 — 배정이 없어도 2번 규칙으로 줄이 될 수 있는 반
 * @param virtual     2번 규칙의 줄 만들기 — 속성반과 그 자리에 있던 배정들(수강 방식은 하나로 같다)
 */
export function collapseIncludedSections<S extends { id: number }, E extends IncludedRow<S>>(
  rows: readonly E[],
  includes: ReadonlyMap<number, readonly number[]>,
  containers: readonly S[],
  virtual: (container: S, covered: readonly E[]) => E,
): E[] {
  const direct = new Map<number, E>();
  for (const r of rows) if (r.section) direct.set(r.section.id, r);
  const hidden = new Set<number>();

  // 1. 내 다른 반이 품는 반
  for (const id of direct.keys()) {
    for (const inner of includes.get(id) ?? []) if (inner !== id && direct.has(inner)) hidden.add(inner);
  }

  // 2. 품는 반 전부에 직접 배정된 속성반
  const added: E[] = [];
  for (const c of containers) {
    if (direct.has(c.id)) continue;
    const inner = includes.get(c.id) ?? [];
    if (inner.length === 0 || !inner.every((id) => direct.has(id))) continue;
    const covered = inner.map((id) => direct.get(id)!);
    if (new Set(covered.map((r) => r.mode)).size !== 1) continue;
    added.push(virtual(c, covered));
    for (const id of inner) hidden.add(id);
  }

  return [...rows.filter((r) => !r.section || !hidden.has(r.section.id)), ...added];
}
