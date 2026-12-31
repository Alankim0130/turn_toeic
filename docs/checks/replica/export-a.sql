with t as (select * from public.terms where year = 2027 and month = 1),
sec as (select s.* from public.class_sections s where s.term_id = (select id from t)),
enr as (select e.id, e.student_id, e.section_id, e.mode, e.order_id from public.enrollments e where e.section_id in (select id from sec) and e.status = 'active'),
ord as (select o.id, o.user_id, o.status, o.activates_on, o.access_until, o.verification_id, o.months from public.enrollment_orders o where o.id in (select order_id from enr))
select jsonb_build_object(
 'term', (select to_jsonb(t) from t),
 'courses', (select jsonb_agg(to_jsonb(c) order by c.id) from public.courses c),
 'sections', (select jsonb_agg(jsonb_build_array(s.id,s.course_id,s.bundle_id,s.track,s.start_time,s.end_time,s.time_block,s.enrollment_opens_at,s.closes_at,s.target_sessions,s.instructor_id,s.capacity,s.tuition,s.status,s.live_tuition,s.book_set,s.recorded,s.live_to_replay,s.subject,s.first_subject,s.second_start) order by s.id) from sec s),
 'class_dates', (select jsonb_agg(jsonb_build_array(d.date, d.track) order by d.date, d.track) from public.term_class_dates d where d.term_id = (select id from t)),
 'sessions', (select jsonb_object_agg(x.section_id, x.v) from (select sd.section_id, jsonb_build_array(count(*), min(sd.date), max(sd.date)) as v from public.session_dates sd where sd.section_id in (select id from sec) group by sd.section_id) x),
 'staff', (select jsonb_agg(jsonb_build_object('id', p.id, 'name', p.name, 'role', p.role, 'subject', p.subject, 'test_role', p.test_role)) from public.profiles p where p.role in ('instructor','admin','assistant') and p.merged_into is null),
 'students', (select jsonb_agg(jsonb_build_object('id', p.id, 'name', p.name, 'role', p.role, 'test_role', p.test_role)) from public.profiles p where p.id in (select student_id from enr) and p.role not in ('instructor','admin','assistant')),
 'enrollments', (select jsonb_agg(jsonb_build_array(e.id, e.student_id, e.section_id, e.mode, e.order_id) order by e.id) from enr e),
 'orders', (select jsonb_agg(jsonb_build_array(o.id, o.user_id, o.status, o.activates_on, o.access_until, o.verification_id, o.months) order by o.id) from ord o),
 'lc_books', (select jsonb_agg(jsonb_build_array(b.id, b.level, b.book_set, b.lesson_offset, (select jsonb_object_agg(d.day, d.n) from (select a.day, count(*) n from public.lc_audio_tracks a where a.book_id = b.id group by a.day) d)) order by b.id) from public.lc_books b),
 'lc_levels', (select jsonb_agg(to_jsonb(l)) from public.lc_levels l),
 'textbook_items', (select jsonb_agg(jsonb_build_array(i.id, i.level, i.subject, i.book_set, i.name, i.price, i.active) order by i.id) from public.textbook_items i),
 'flags', (select jsonb_agg(to_jsonb(f)) from public.feature_flags f),
 'section_live_links', (select count(*) from public.section_live_links l where l.section_id in (select id from sec)),
 'lecturers', (select jsonb_agg(to_jsonb(l)) from public.lecturers l)
) as j;
