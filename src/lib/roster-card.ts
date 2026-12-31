/**
 * 학생명단 **카드에 적는 반** (2027-01-01 Alan — 관리자 계정 카드에 10월 · 11월 · 12월 · 1월 반 줄이 쌓인 캡처를 보내며
 * "수강이력이 너무 많이 나와있어서 보기 쫌 그런데 깔끔하게 이번달만 표시되도록 하고 이전기록은 학생을 클릭했을 때 볼 수 있도록 하면 좋겠어").
 *
 * - **아직 종강하지 않은 반만** 적는다 — 지금 듣는 달과, 미리 배정된 곧 올 달 (등록생 · 예비등록생 탭이 2026-09-22 부터 쓰던 규칙을 모든 탭 · 이름 검색으로 넓혔다).
 *   달력의 월이 아니라 **반의 종강일**로 가른다 (도메인 규칙 2 — 10월 기수가 9/30 에 개강할 수 있다).
 * - 그런 반이 하나도 없으면(졸업생 · 지난 달 시험 배정만 있는 강사 · 관리자) **가장 최근 기수의 반만** — 마지막으로 어느 반을 들었는지는 카드에서 보인다.
 * - 지난 이력은 지우는 것이 아니다 — 학생을 누르면 나오는 화면의 `반 배정` 에 전부 있다.
 * 반이 지워진 배정(`section` 없음)뿐이면 그대로 돌려준다 — 근거 없이 줄을 감추지 않는다.
 */
export function cardEnrollments<E extends { section: { term_id: number | null; closes_at: string } | null }>(rows: readonly E[], today: string): E[] {
  const withSection = rows.filter((e) => !!e.section);
  if (withSection.length === 0) return [...rows];
  const live = withSection.filter((e) => e.section!.closes_at >= today);
  if (live.length > 0) return live;
  // 종강한 반뿐 — 가장 늦게 끝난 반의 기수
  const last = withSection.reduce((a, b) => (b.section!.closes_at > a.section!.closes_at ? b : a));
  return withSection.filter((e) => e.section!.term_id === last.section!.term_id);
}
