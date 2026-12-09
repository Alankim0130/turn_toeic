/**
 * **숙제 · 비대면 인증 파일 보관 기간 — 30일** (2026-12-09 Alan "저장하는거는 한달이 지나면 삭제해버리자").
 *
 * 숙제 사진 · 숙제 음성 · 비대면 스터디 인증 사진은 올린 날로부터 30일이 지나면 **파일만** 지운다 (`/api/cron/purge-student-files`, 매일 새벽).
 * **기록은 남는다** — 제출 · 점검 · 코멘트 · 인증 · 확인 · 제출률 · 미제출 셈은 그대로이고, 파일 줄(`homework_files` · `study_checkin_files`)도
 * 지우지 않고 `purged_at` 만 적는다. 그래서 "사진 3장" 같은 개수는 그대로 보이고 사진 자리에는 `PURGED_NOTE` 가 뜬다.
 *
 * **화면 · 파일 주소는 `purged_at` 이 아니라 올린 시각으로 가른다** (`isPastRetention`) — 크론과 같은 날짜 기준이라 판정이 어긋나지 않고,
 * 새 칸을 읽지 않으므로 배포 사이(앱이 마이그레이션보다 먼저 뜬 몇 분)에도 목록이 깨지지 않는다. `purged_at` 은 크론이 어디까지 지웠는지 적는 칸이다.
 * 30일이 막 지난 파일은 그날 새벽 크론이 돌기 전까지 저장소에 남아 있지만 화면은 이미 "지웠어요" 다 — 약속한 기간보다 오래 보여 주지 않는 쪽이다.
 *
 * **까닭**: 저장 공간 — 2026-12 실측 64GB 가 이 두 가지로 한 달 70~90GB 씩 늘 참이었다(방학 600명). 점검은 며칠 안에 끝나므로 30일이면 충분하다.
 * 지우지 않는 것: 수업자료 · LC 음원 · 교재 표지 · 강사 · 직원 게시판 · 이체 캡처 · 프로필 사진. 수강증은 따로 60일(`receipt-retention.ts`).
 */

/** 올린 지 이 날수가 지나면 지운다. **학생 · 강사 화면 문구(`PURGED_NOTE`)와 개인정보처리방침의 날수와 같아야 한다** */
export const STUDENT_FILE_RETENTION_DAYS = 30;

/** 지운 파일 자리에 보이는 말 (Alan 이 정한 문구) */
export const PURGED_NOTE = "보관 기간 30일이 지나 지웠어요";

/** 이 시각보다 **전에** 올라온 파일이 삭제 대상이다 */
export function studentFilePurgeCutoff(now: Date = new Date()): string {
  return new Date(now.getTime() - STUDENT_FILE_RETENTION_DAYS * 24 * 60 * 60 * 1000).toISOString();
}

/** 보관 기간이 지난 파일인가 — 화면은 사진 · 음성 대신 `PURGED_NOTE` 를, 파일 주소는 410 을 준다. 크론의 기준(`studentFilePurgeCutoff`)과 같다 */
export function isPastRetention(createdAt: string | null | undefined, now: Date = new Date()): boolean {
  if (!createdAt) return false;
  const t = Date.parse(createdAt);
  return Number.isFinite(t) && t < Date.parse(studentFilePurgeCutoff(now));
}
