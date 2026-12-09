-- 숙제 · 비대면 인증 파일 30일 보관 (2026-12-09 Alan "저장하는거는 한달이 지나면 삭제해버리자").
--
-- 숙제 사진 · 숙제 음성 · 비대면 인증 사진은 올린 지 30일이 지나면 **파일만** 지운다 — 앱의 `/api/cron/purge-student-files` 가
-- 저장소 API 로 지운 뒤 이 칸에 지운 시각을 적는다 (storage.objects 행만 지우면 실제 파일이 남으므로 DB 크론이 아니라 앱에서 한다).
-- 줄은 남는다 — 제출 · 점검 · 인증 · 확인 · 제출률 · 미제출 셈과 "사진 3장" 같은 개수가 그대로다. 화면은 이 칸을 보고 "보관 기간 30일이 지나 지웠어요" 를 띄운다.

alter table public.homework_files add column if not exists purged_at timestamptz;
alter table public.study_checkin_files add column if not exists purged_at timestamptz;

comment on column public.homework_files.purged_at is
  '저장소 파일을 지운 시각 — 올린 지 30일이 지나면 앱 크론(/api/cron/purge-student-files)이 지우고 적는다 (2026-12-09 Alan). 줄 · 기록은 남는다';
comment on column public.study_checkin_files.purged_at is
  '저장소 파일을 지운 시각 — 올린 지 30일이 지나면 앱 크론(/api/cron/purge-student-files)이 지우고 적는다 (2026-12-09 Alan). 줄 · 기록은 남는다';

-- 학생이 직접 넣는 표 — insert 는 칸 단위로 (정책이 보지 않는 칸을 열어 두지 않는다, CLAUDE.md 보안).
-- 표 전체 insert 를 그대로 두면 학생이 purged_at 을 채워 넣어 강사 화면에 멀쩡한 사진을 "지웠어요" 로 보이게 할 수 있다.
-- 앱이 넣는 칸은 이 다섯뿐이다 (`submitHomework` · `submitStudyCheckin`). id · created_at 은 기본값.
revoke insert on public.homework_files from authenticated;
grant insert (submission_id, file_path, file_name, file_size, content_type) on public.homework_files to authenticated;
revoke insert on public.study_checkin_files from authenticated;
grant insert (checkin_id, file_path, file_name, file_size, content_type) on public.study_checkin_files to authenticated;

-- 지울 차례를 찾는 색인 — 아직 안 지운 것만, 오래된 것부터
create index if not exists homework_files_purge_idx on public.homework_files (created_at) where purged_at is null;
create index if not exists study_checkin_files_purge_idx on public.study_checkin_files (created_at) where purged_at is null;
