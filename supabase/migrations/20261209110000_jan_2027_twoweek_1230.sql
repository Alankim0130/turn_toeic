-- 2027년 1월 시간표의 짝 없는 850 2주완성 12:30~14:40 줄을 지운다 (2026-12-09 Alan — "850 2주완성이 왜 12:30-14:40이 나왔지? 이건 없어 지워줘")
--
-- 수업 도우미 챗봇을 운영에서 시험하다 보였다 — 1월 850 은 15:40~17:00 한 반뿐인데(20261204100000) 시간표에 2주완성이 12:30~14:40 · 15:40~17:00 두 줄 있었다.
-- 2주완성은 같은 레벨 수업의 앞 절반이라 850 수업 시간과 짝이다. 방학 기본 시간표의 850 시간(여름 12:30~14:40)에 딸려 들어온 줄이
-- 850 수업 줄만 바뀐 뒤 남은 것으로 보인다 — 운영 DB 를 이 작업 환경에서 못 봐서 정확한 순서는 모른다.
--
-- 지우는 것: 2027년 1월 · 2주완성 · 850 · 12:30~14:40 줄 하나와, 그 시간으로 열린 1월 2주완성 반(배정된 수강생이 없을 때만 — 반 삭제 화면과 같은 조건).
--   - 같은 시간에 1월 850 수업 줄이 있으면(짝이 있으면) 지우지 않는다.
--   - 그 반에 배정된 수강생이 한 명이라도 있으면 아무것도 지우지 않고 알린다 — 강사가 반 편성에서 정리한다.
--   - 1월(다음 달) 것만 — 12월(지금 수업 중) 반 · 시간표는 건드리지 않는다.
--   - 줄이 없으면 아무 일도 하지 않고, 실패하면 통째로 없던 일로 — 배포를 막지 않는다.

do $jan_twoweek_1230$
declare
  v_term     bigint;
  v_label    text := '12:30~14:40';
  v_sections bigint[] := '{}';
  v_enrolled int := 0;
  v_rows     int;
begin
  if exists (
    select 1 from public.timetable_slots s
     where s.year = 2027 and s.month = 1 and s.level = 850 and s.program = 'score'
       and s.start_time >= '12:30' and s.end_time <= '14:40'
  ) then
    raise notice '2027년 1월 850 12:30~14:40 수업 줄이 있어 2주완성 줄을 남긴다';
    return;
  end if;

  select t.id into v_term from public.terms t where t.year = 2027 and t.month = 1;
  if v_term is not null then
    select coalesce(array_agg(cs.id), '{}') into v_sections
      from public.class_sections cs
      join public.courses c on c.id = cs.course_id
     where cs.term_id = v_term
       and cs.time_block = v_label
       and c.program = 'twoweek' and c.target_score = 850;

    select count(*) into v_enrolled from public.enrollments e where e.section_id = any (v_sections);
    if v_enrolled > 0 then
      raise notice '2027년 1월 850 2주완성 12:30~14:40 반에 배정된 수강생 %명 — 지우지 않음', v_enrolled;
      return;
    end if;

    delete from public.class_sections cs where cs.id = any (v_sections);
  end if;

  delete from public.timetable_slots s
   where s.year = 2027 and s.month = 1 and s.level = 850 and s.program = 'twoweek'
     and s.start_time = '12:30' and s.end_time = '14:40';
  get diagnostics v_rows = row_count;
  raise notice '2027년 1월 850 2주완성 12:30~14:40 — 반 %개 · 시간표 줄 %개 지움', cardinality(v_sections), v_rows;
exception when others then
  raise notice '2027년 1월 850 2주완성 12:30~14:40 은 지우지 못함: % (%)', sqlerrm, sqlstate;
end
$jan_twoweek_1230$;
