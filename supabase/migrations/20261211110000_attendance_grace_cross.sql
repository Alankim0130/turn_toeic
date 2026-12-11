-- 출석 규칙 둘 (2026-12-11 Alan):
--  1. **수업 시작 10분까지는 출석** — "10분까지는 지각으로 잡지말고 출석으로 허용부탁해". late = 찍은 시각 > 시작 + 10분 (그전에는 시작 뒤 1초라도).
--     이번 달(12월) 이미 지각으로 적힌 것 중 시작 10분 안에 찍은 것도 출석으로 고친다 ("이번 달 것도 고치기") — 아래 3.
--  2. **교차수강** — "같은 레벨수업이 있을때만 인정해주면 될 것 같아. 850반은 한 타임밖에 없으니 출석, 지각을 바로 적용하고
--     650반은 오전에 있지만 저녁에도 있잖아? 그럼 저녁수업시간에 교차수강으로 올 수 있으니 그때 오면 출석인정, 10분이후면 지각".
--     내 반 수업 시간이 아니면, 그날 **같은 기수 · 같은 강좌(= 같은 레벨 · 같은 과정 종류)** 의 다른 반 수업 시간(시작 30분 전 ~ 끝)에 찍어도
--     **내 반**에 출석이 찍힌다. 지각은 그 온 수업의 시작 + 10분 기준. 같은 강좌 반이 하루 한 타임뿐이면(850) 교차수강 칸이 없어 예전 그대로다.
--     내 반이 먼저다 — 내 반 시간 안이면 늘 내 반 기준. 하루에 한 번만 찍힌다(이미 찍었으면 "이미 출석").
--     인강 날(recorded) 반 · 개강일~종강일 밖 반 · 시간을 못 읽는 반은 교차수강 칸이 되지 않는다. 기록(attendance_events.note)에 `교차수강: 그 반` 을 남긴다.

-- ─── 1. 교차수강 칸 — 그날 내 반과 같은 기수 · 같은 강좌의 다른 반 수업 ───
create or replace function private.attendance_cross_sessions(p_uid uuid, p_date date)
returns table (section_id bigint, label text, starts timestamp, ends timestamp, via_label text)
language sql
stable
security definer
set search_path = ''
as $$
  -- section_id · label = **내 반**(도장이 찍히는 곳), starts · ends · via_label = 그날 와서 듣는 같은 강좌 다른 반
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
    join public.session_dates d on d.section_id = x.id and d.date = p_date
   where not x.recorded
     and p_date between x.enrollment_opens_at and x.closes_at
     and private.time_block_start(x.time_block) is not null
     and private.time_block_end(x.time_block) is not null
$$;
comment on function private.attendance_cross_sessions(uuid, date) is
  '교차수강 칸 (2026-12-11 Alan): 그날 내 현장 반과 같은 기수 · 같은 강좌의 다른 반 수업 시간 — 거기 와서 찍으면 내 반 출석. attendance_scan 만 부른다';
revoke all on function private.attendance_cross_sessions(uuid, date) from public, anon, authenticated;

-- ─── 2. 찍기 — 10분까지 출석 · 교차수강 ───
create or replace function public.attendance_scan(p_token text, p_method text default 'qr')
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid     uuid := (select auth.uid());
  v_now     timestamptz := now();
  v_kst     timestamp := now() at time zone 'Asia/Seoul';
  v_today   date := private.today_kst();
  v_in      text := upper(regexp_replace(coalesce(p_token, ''), '[^0-9A-Za-z]', '', 'g'));
  v_method  text := 'poster';  -- p_method 는 예전 호출과 모양을 맞추려고 남겨 둔 것 — 쓰지 않는다
  v_target  record;
  v_stamped record;
  v_next    timestamp;
  v_id      bigint;
  v_late    boolean;
begin
  if v_uid is null then
    return jsonb_build_object('action', 'login_required');
  end if;

  -- 맞지 않는 QR 을 10분에 10번 찍으면 잠시 막는다 (옛 종이를 계속 찍거나 주소를 지어내 보는 것)
  if (select count(*) from public.attendance_events ev
       where ev.student_id = v_uid and ev.kind = 'reject' and ev.result = 'bad_token' and ev.created_at > v_now - interval '10 minutes') >= 10 then
    return jsonb_build_object('action', 'too_many');
  end if;

  -- 인쇄용 QR 토큰 하나만 받는다 (새로 만들기 전까지 바뀌지 않는다)
  if v_in = '' or v_in is distinct from (select p.token from private.attendance_poster p where p.id) then
    insert into public.attendance_events (student_id, kind, method, result) values (v_uid, 'reject', v_method, 'bad_token');
    return jsonb_build_object('action', 'bad_token');
  end if;

  -- 오늘 교실에 올 반이 없으면 왜 없는지 알려 준다
  if not exists (select 1 from private.attendance_sessions(v_uid, v_today)) then
    return jsonb_build_object('action',
      case
        when exists (
          select 1 from public.enrollments e
            join public.enrollment_orders o on o.id = e.order_id
            join public.session_dates d on d.section_id = e.section_id and d.date = v_today
           where e.student_id = v_uid and e.status = 'active' and o.status = 'active' and e.mode = 'live') then 'live_student'
        when exists (
          select 1 from public.enrollments e
            join public.enrollment_orders o on o.id = e.order_id
            join public.class_sections s on s.id = e.section_id
            join public.session_dates d on d.section_id = s.id and d.date = v_today
           where e.student_id = v_uid and e.status = 'active' and o.status = 'active' and s.recorded) then 'recorded_day'
        when exists (select 1 from public.enrollment_orders o where o.user_id = v_uid and o.status = 'preliminary') then 'not_started'
        else 'no_class_today'
      end);
  end if;

  -- 찍을 반: 수업 시작 30분 전 ~ 끝, 아직 도장이 없는 반 중 가장 이른 것 (하루에 반이 둘이면 — 단과 둘 — 반마다 한 번).
  -- **내 반이 먼저**, 내 반 시간이 아니면 그날 같은 강좌(같은 레벨)의 다른 반 수업 시간 — 교차수강 (2026-12-11 Alan "650반은 오전에 있지만 저녁에도 있잖아?
  -- 그럼 저녁수업시간에 교차수강으로 올 수 있으니 그때 오면 출석인정, 10분이후면 지각"). 도장은 늘 **내 반**에 찍힌다 — 시각 · 지각은 그 온 수업 기준
  select x.section_id, x.label, x.starts, x.ends, x.via_label
    into v_target
    from (
      select a.section_id, a.label, a.starts, a.ends, null::text as via_label, 0 as pri
        from private.attendance_sessions(v_uid, v_today) a
      union all
      select b.section_id, b.label, b.starts, b.ends, b.via_label, 1
        from private.attendance_cross_sessions(v_uid, v_today) b
    ) x
   where v_kst between x.starts - interval '30 minutes' and x.ends
     and not exists (
       select 1 from public.attendance_stamps st
        where st.student_id = v_uid and st.section_id = x.section_id and st.class_date = v_today)
   order by x.pri, x.starts
   limit 1;
  if not found then
    -- 그 시간의 반에 이미 도장이 있으면 "이미 출석" — 찍은 시각 · 상태를 함께 (끝나고 30분까지는 이 말로 — "시간이 지났어요" 는 틀린 말이다)
    -- 교차수강 시간(그날 같은 강좌 다른 반)에 다시 찍어도 내 반 도장이 있으면 "이미 출석"
    select x.label, st.status, coalesce(st.late, false) as late, to_char(st.check_in_at at time zone 'Asia/Seoul', 'HH24:MI') as at
      into v_stamped
      from (
        select a.section_id, a.label, a.starts, a.ends from private.attendance_sessions(v_uid, v_today) a
        union all
        select b.section_id, b.label, b.starts, b.ends from private.attendance_cross_sessions(v_uid, v_today) b
      ) x
      join public.attendance_stamps st on st.student_id = v_uid and st.section_id = x.section_id and st.class_date = v_today
     where v_kst between x.starts - interval '30 minutes' and x.ends + interval '30 minutes'
     order by x.starts desc
     limit 1;
    if found then
      return jsonb_build_object('action', 'already_done', 'label', v_stamped.label, 'status', v_stamped.status, 'late', v_stamped.late, 'at', v_stamped.at);
    end if;
    -- 다음에 찍을 수 있는 때 — 내 반이든 교차수강 반이든, 아직 도장이 없는 내 반의 것만 (오전을 놓쳤으면 저녁 같은 강좌 시간을 알려 준다)
    select min(x.starts) into v_next
      from (
        select a.section_id, a.starts from private.attendance_sessions(v_uid, v_today) a
        union all
        select b.section_id, b.starts from private.attendance_cross_sessions(v_uid, v_today) b
      ) x
     where x.starts - interval '30 minutes' > v_kst
       and not exists (
         select 1 from public.attendance_stamps st
          where st.student_id = v_uid and st.section_id = x.section_id and st.class_date = v_today);
    if v_next is not null then
      return jsonb_build_object('action', 'too_early', 'opens', to_char(v_next - interval '30 minutes', 'HH24:MI'));
    end if;
    return jsonb_build_object('action', 'class_over');
  end if;

  -- 수업 시작 **10분까지는 출석**, 그 뒤면 1초라도 지각 (2026-12-11 Alan "10분까지는 지각으로 잡지말고 출석으로 허용").
  -- 교차수강이면 그 온 수업의 시작 기준이다 (2026-10-10 ~ 12-11 은 시작 뒤 1초라도 지각이었다)
  v_late := v_kst > v_target.starts + interval '10 minutes';
  insert into public.attendance_stamps (student_id, section_id, class_date, status, check_in_at, late, method)
  values (v_uid, v_target.section_id, v_today, 'present', v_now, v_late, v_method)
  on conflict (student_id, section_id, class_date) do nothing
  returning id into v_id;
  if v_id is null then
    return jsonb_build_object('action', 'already_done', 'label', v_target.label);
  end if;
  insert into public.attendance_events (student_id, section_id, class_date, kind, method, result, note)
  values (v_uid, v_target.section_id, v_today, 'enter', v_method, case when v_late then 'late' else 'check_in' end,
          case when v_target.via_label is not null then '교차수강: ' || v_target.via_label end);

  return jsonb_build_object('action', 'check_in', 'label', v_target.label, 'at', to_char(v_kst, 'HH24:MI'),
                            'late', v_late, 'starts', to_char(v_target.starts, 'HH24:MI'), 'ends', to_char(v_target.ends, 'HH24:MI'),
                            'via', v_target.via_label);
end;
$$;
comment on function public.attendance_scan(text, text) is
  '출석 QR 포스터(인쇄용 토큰)로 한 번 찍으면 출석. 수업 시작 30분 전 ~ 끝, 시작 10분 뒤부터 지각 (2026-12-11 — 그전에는 시작 뒤 1초라도). 내 반 시간이 아니면 그날 같은 강좌 다른 반 수업 시간에 찍어도 내 반 출석(교차수강, 지각은 그 수업 기준) (2026-12-11)';

revoke all on function public.attendance_scan(text, text) from public, anon;
grant execute on function public.attendance_scan(text, text) to authenticated;

-- ─── 3. 이번 달(12월) 이미 지각으로 적힌 것 중 시작 10분 안에 찍은 것은 출석으로 (Alan "이번 달 것도 고치기") ───
-- 찍은 출석(present)만 — 선생님이 정한 것(manual · absent)은 손대지 않는다(manual 은 이미 지각이 없다). 교차수강은 이 날 전에 없었으므로 내 반 시작 기준이다.
-- 2026-12-01 전의 지각은 그때 규칙대로 둔다 (2026-10-10 에 7분 → 1초로 바꿀 때도 지난 날을 되돌려 세지 않았다)
update public.attendance_stamps st
   set late = false,
       updated_at = now()
  from public.class_sections s
 where s.id = st.section_id
   and st.late
   and st.status = 'present'
   and st.check_in_at is not null
   and st.class_date >= date '2026-12-01'
   and private.time_block_start(s.time_block) is not null
   and (st.check_in_at at time zone 'Asia/Seoul') <= st.class_date + private.time_block_start(s.time_block) + interval '10 minutes';
