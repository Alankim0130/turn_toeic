-- 2027년 1월 850(15:40~17:00, 80분) — 쌤들 답을 시간표에 넣는다 (2026-12-04 Alan — 이영수 쌤 답을 보내며
-- "1월방학 반편성을 거의다 해놨는데, 850반 15:40-17:00 반에 대해서 쌤들한테 정보를 쫌 물어봐서 답변을 받았어. 거기에 맞춰서 수정부탁해")
--   ① 과정: **A 하나만** ("A반 하나만 진행합니다!!")
--   ② 과목: **월수금 RC · 화목금 LC** ("네 맞습니다 월수금 rc/ 화목금 lc 입니다") — 80분 한 시간 줄(시간 단위, `kindOf`)이라 트랙마다 과목이 하나다.
-- 시간표 설정 화면에서 그 줄에 A · 월수금 RC · 화목금 LC 를 고르고 저장한 것과 같다 (`fieldsFor` — 시간 단위 줄은 통짜 칸을 비운다).
-- 그 달 반은 트리거 `private.tg_timetable_month_sync` 가 따라 바꾼다 — 담당 강사 · 학생 LC 교재 · 불라방 · 출석이 반의 칸을 읽는다.
-- 이 작업 환경은 운영 DB 로 못 나가서 데이터 마이그레이션으로 넣는다 (20261123100000 · 20261123110000 과 같은 길).
-- 쌤들 답이 정답이라 그 줄에 무엇이 들어 있든 이 값으로 맞춘다. 그 줄(2027년 1월 · 점수보장반 · 850 · 15:40~17:00)이 없으면 건너뛰고,
-- 이미 같으면 고치지 않는다. 실패해도 배포를 막지 않는다.

do $jan_850$
declare
  v_rows int;
begin
  update public.timetable_slots t
     set book_set = 'A', subject_mwf = 'rc', subject_ttf = 'lc',
         first_mwf = null, first_ttf = null, second_start = null
   where t.year = 2027 and t.month = 1
     and t.program = 'score' and t.level = 850
     and t.start_time = '15:40' and t.end_time = '17:00'
     and (t.book_set, t.subject_mwf, t.subject_ttf, t.first_mwf, t.first_ttf, t.second_start)
         is distinct from ('A'::text, 'rc'::text, 'lc'::text, null::text, null::text, null::time);
  get diagnostics v_rows = row_count;
  raise notice '2027년 1월 850 15:40~17:00 줄 %개를 A · 월수금 RC · 화목금 LC 로 맞춤', v_rows;
exception when others then
  raise notice '2027년 1월 850 줄은 바꾸지 못함: % (%)', sqlerrm, sqlstate;
end
$jan_850$;
