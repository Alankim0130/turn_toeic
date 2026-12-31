-- 방송 링크 · 다시보기를 모든 시간 반에 넣는다 (오늘까지의 회차). 학생마다 어느 것이 보이는지 본다
insert into public.session_live_links (session_date_id, live_url, source)
  select sd.id, 'https://www.youtube.com/watch?v=L' || sd.id, 'youtube'
    from public.session_dates sd join public.class_sections s on s.id = sd.section_id join public.courses c on c.id = s.course_id
   where c.program = 'score' and s.book_set is not null and not s.recorded and sd.date <= private.today_kst()
  on conflict do nothing;
insert into public.replays (session_date_id, video_url, published_at)
  select sd.id, 'https://www.youtube.com/watch?v=R' || sd.id, now()
    from public.session_dates sd join public.class_sections s on s.id = sd.section_id join public.courses c on c.id = s.course_id
   where c.program = 'score' and s.book_set is not null and not s.recorded and s.live_to_replay and sd.date <= private.today_kst()
     and not exists (select 1 from public.replays r where r.session_date_id = sd.id);
create schema if not exists t;
grant usage on schema t to authenticated;
-- 가상의 신규 학생: 가입(트리거가 프로필을 만든다) → 반 배정(앱의 assignSections · 수강증 승인과 같은 줄) → 개강했으면 수강생으로
create or replace function t.add_student(p_name text, p_sections bigint[], p_mode text) returns uuid language plpgsql as $$
declare v_id uuid := gen_random_uuid(); v_opens date; v_closes date; v_status text; v_order bigint;
begin
  insert into auth.users (id, email, raw_app_meta_data, raw_user_meta_data) values (v_id, v_id::text || '@example.test', '{"provider":"email"}', jsonb_build_object('name', p_name));
  select min(enrollment_opens_at), max(closes_at) into v_opens, v_closes from public.class_sections where id = any(p_sections);
  v_status := case when v_opens <= private.today_kst() then 'active' else 'preliminary' end;
  insert into public.enrollment_orders (user_id, months, status, activates_on, access_until) values (v_id, 1, v_status, v_opens, v_closes) returning id into v_order;
  insert into public.enrollments (order_id, student_id, section_id, status, mode) select v_order, v_id, x, 'active', p_mode from unnest(p_sections) x;
  if v_status = 'active' then update public.profiles set role = 'student' where id = v_id and role in ('member', 'alumni'); end if;
  return v_id;
end $$;
-- 로그인한 학생이 실제로 보는 것 (RLS 그대로). 반 id 목록으로 돌려준다
create or replace function t.report() returns jsonb language sql security invoker as $$
  select jsonb_build_object(
    'role', (select p.role from public.profiles p where p.id = auth.uid()),
    'sections', to_jsonb(public.my_section_ids()),
    'live', (select coalesce(jsonb_agg(distinct sd.section_id), '[]') from public.session_live_links l join public.session_dates sd on sd.id = l.session_date_id),
    'replay', (select coalesce(jsonb_agg(distinct sd.section_id), '[]') from public.replays r join public.session_dates sd on sd.id = r.session_date_id),
    'lc', (select coalesce(jsonb_object_agg(x.k, x.v), '{}') from (select b.level || ' ' || b.book_set as k, jsonb_agg(distinct a.day order by a.day) as v from public.lc_audio_tracks a join public.lc_books b on b.id = a.book_id group by 1) x),
    'lc_books', (select coalesce(jsonb_agg(b.level || ' ' || b.book_set order by b.level, b.book_set), '[]') from public.lc_books b),
    'session_sections', (select coalesce(jsonb_agg(distinct sd.section_id), '[]') from public.session_dates sd)
  ) $$;
grant execute on function t.report() to authenticated;
