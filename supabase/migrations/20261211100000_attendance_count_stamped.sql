-- 출석 셈 — 찍은 수업은 바로 센다 · 지각도 출석 (2026-12-11 Alan 캡처 — "지각은 출석으로 안나와. 이러면 안되겠지? 지각도 출석이라는 표시를 하게 해줘").
--
-- 수업 중에 지각으로 찍었는데 출석률 카드가 "끝난 수업 5회 중 0회 출석" · 내 출석 띠가 "출석 도장 0개" 였다 — 셈이 **끝난 수업만** 봐서
-- 찍은 수업이 수업이 끝날 때까지 빠졌다(지각은 시작 뒤에 찍으니 늘 그렇다). 이제 끝났거나 이미 찍은(처리된) 수업을 센다.
-- 분모(past)에도 같이 들어가므로 출석률은 100% 를 넘지 않는다. 안 찍은 수업은 여전히 끝나야 결석이다.
-- 앱의 같은 셈(`countDays` · `streakOf`, src/lib/attendance-board.ts)도 함께 바꿨다. 지각은 처음부터 출석(present)으로 셌다 — 화면이 지각 도장을 출석처럼 그린다.
-- 함수 모양(돌려주는 칸)은 그대로라 create or replace 다.

create or replace function public.my_attendance_summary()
returns table (
  term_id bigint, year integer, month integer, opens date, closes date,
  total integer, past integer, present integer, late integer, absent integer, missing integer
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid   uuid := (select auth.uid());
  v_today date := private.today_kst();
  v_now   timestamp := now() at time zone 'Asia/Seoul';
begin
  if v_uid is null then
    return;
  end if;
  return query
  with enr as (
    -- 반에 들어온 날(배정일, KST)부터 — 개강 뒤에 등록했으면 등록 전 수업은 내 수업이 아니다. 시간 없는 반은 찍을 수 없어 뺀다
    select distinct s.id as section_id, s.term_id, s.time_block, s.closes_at,
           greatest(s.enrollment_opens_at, (e.created_at at time zone 'Asia/Seoul')::date) as counts_from
      from public.enrollments e
      join public.class_sections s on s.id = e.section_id
     where e.student_id = v_uid
       and e.status = 'active'
       and e.mode = 'onsite'
       and not s.recorded
       and v_today between s.enrollment_opens_at and s.closes_at
       and private.time_block_end(s.time_block) is not null
  ),
  days as (
    select en.term_id, en.section_id, en.closes_at, d.date,
           d.date + private.time_block_end(en.time_block) <= v_now as done
      from enr en
      join public.session_dates d on d.section_id = en.section_id
     where d.date between en.counts_from and en.closes_at
  )
  -- 종강 = 내가 배정된 반의 종강일 (2026-10-13 — 2주완성 반은 그 달 수업일 앞 절반의 마지막 날이다. 다른 반은 기수 종강일과 같다)
  select t.id, t.year, t.month, t.enrollment_opens_at, max(dy.closes_at),
         count(*)::int,
         -- 셈은 **끝났거나 이미 처리된 수업** (2026-12-11 Alan — 지각으로 찍었는데 "0회 출석" 이었다). 찍는 순간 출석이 정해지므로
         -- 수업 중이어도 찍은(처리된) 수업은 센다. 분모(past)에도 같이 들어가 출석률이 100% 를 넘지 않는다. 안 찍은 수업은 끝나야 결석이다
         (count(*) filter (where dy.done or st.status is not null))::int,
         (count(*) filter (where st.status in ('present', 'manual')))::int,
         (count(*) filter (where (dy.done or st.status is not null) and st.late))::int,
         (count(*) filter (where st.status = 'absent'))::int,
         (count(*) filter (where dy.done and st.id is null))::int
    from days dy
    join public.terms t on t.id = dy.term_id
    left join public.attendance_stamps st
      on st.student_id = v_uid and st.section_id = dy.section_id and st.class_date = dy.date
   group by t.id, t.year, t.month, t.enrollment_opens_at
   order by t.enrollment_opens_at;
end;
$$;

comment on function public.my_attendance_summary() is
  '내 출석률 (학생 본인). 지금 기수의 내 현장 반 수업일 — 끝났거나 이미 찍은(처리된) 수업 중 출석(present · manual, 지각 포함) · 지각 · 결석 · 미출석 (2026-12-11 — 그전에는 끝난 수업만 세어 수업 중에 찍은 출석이 0회로 보였다). closes = 내 반의 종강일 (2026-10-13 — 2주완성은 앞 절반)';

revoke all on function public.my_attendance_summary() from public, anon;
grant execute on function public.my_attendance_summary() to authenticated;
