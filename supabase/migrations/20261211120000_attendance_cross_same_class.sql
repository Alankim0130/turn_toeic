-- 교차수강을 "같은 수업의 다른 시간" 으로 좁힌다 (2026-12-11 — 20261211110000 고침).
--
-- 20261211110000 은 같은 강좌(course_id)면 다 교차수강 칸으로 봤다. 그런데 강좌 = (레벨, 과정 종류)라 650 점수보장반의
-- 10:00~11:00(RC) · 11:10~12:10(LC) 두 시간과 10:00~12:10 한달완성 반이 모두 같은 강좌다 (`sectionInsertOf`). 그래서
--  - 10:00 RC 반 학생이 수업을 다 놓치고 11:01 에 찍으면 옆 시간 LC 반으로 **지각도 아닌 출석**이 됐다 (10:59 에 오면 지각인데)
--  - 11:10 LC 반 학생이 09:40 에 찍으면 RC 시간으로 출석이 되고 자기 수업 전에 가도 됐다
--  - RC · LC 단과 둘을 들으면 10:05 에 한 번 찍고 10:06 에 또 찍어 두 반이 다 출석이 됐다 (그전에는 '이미 출석')
-- Alan 이 말한 것은 "650반은 오전에 있지만 저녁에도 있잖아? 그럼 저녁수업시간에 교차수강으로" — 같은 수업을 다른 때 듣는 것이다.
-- 그래서 교차수강 칸은 **같은 기수 · 같은 강좌 · 같은 과목(통짜 반은 앞 교시 과목도) · 같은 길이 · 시간이 겹치지 않는 반**만
-- (옆 시간은 과목이 달라서, 한달완성 반은 길이가 달라서 빠진다).
-- (그날 저녁 같은 레벨 수업이 다른 과목이면 교차수강이 되지 않는다 — Alan 이 그것도 넣으라면 과목 조건을 뺀다.)

create or replace function private.attendance_cross_sessions(p_uid uuid, p_date date)
returns table (section_id bigint, label text, starts timestamp, ends timestamp, via_label text)
language sql
stable
security definer
set search_path = ''
as $$
  -- section_id · label = **내 반**(도장이 찍히는 곳), starts · ends · via_label = 그날 와서 듣는 같은 수업의 다른 시간 반
  select distinct
         own.id,
         concat_ws(' ', c.name, case own.track when 'mwf' then '월수금' else '화목금' end, own.time_block),
         p_date + private.time_block_start(x.time_block),
         p_date + private.time_block_end(x.time_block),
         concat_ws(' ', c.name, case x.track when 'mwf' then '월수금' else '화목금' end, x.time_block)
    from private.attendance_sessions(p_uid, p_date) mine
    join public.class_sections own on own.id = mine.section_id
    join public.courses c on c.id = own.course_id
    join public.class_sections x
      on x.term_id = own.term_id
     and x.course_id = own.course_id
     and x.id <> own.id
     and x.time_block is distinct from own.time_block
     -- 같은 수업 — 같은 과목 · 통짜 반은 앞 교시 과목까지 · 같은 길이 (60분 반은 60분 반, 120분 반은 120분 반)
     and x.subject is not distinct from own.subject
     and x.first_subject is not distinct from own.first_subject
     and private.time_block_end(x.time_block) - private.time_block_start(x.time_block)
       = private.time_block_end(own.time_block) - private.time_block_start(own.time_block)
     -- 다른 때 — 내 반 시간과 겹치지 않는다
     and (private.time_block_start(x.time_block) > private.time_block_end(own.time_block)
          or private.time_block_end(x.time_block) < private.time_block_start(own.time_block))
    join public.session_dates d on d.section_id = x.id and d.date = p_date
   where not x.recorded
     and p_date between x.enrollment_opens_at and x.closes_at
     and private.time_block_start(x.time_block) is not null
     and private.time_block_end(x.time_block) is not null
$$;
comment on function private.attendance_cross_sessions(uuid, date) is
  '교차수강 칸 (2026-12-11 Alan): 그날 내 현장 반과 같은 기수 · 같은 강좌 · 같은 과목 · 같은 길이인 다른 때의 반 수업 시간 — 거기 와서 찍으면 내 반 출석. attendance_scan 만 부른다';
revoke all on function private.attendance_cross_sessions(uuid, date) from public, anon, authenticated;
