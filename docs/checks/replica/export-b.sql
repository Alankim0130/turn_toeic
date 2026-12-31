with t as (select id from public.terms where year = 2027 and month = 1),
v as (
  select v.id, v.user_id, v.result, v.source, v.matched_section, v.requested_section_ids, v.parsed, v.ocr_raw ->> 'text' as text
    from public.enrollment_verifications v
   where v.id in (
           select o.verification_id
             from public.enrollment_orders o
             join public.enrollments e on e.order_id = o.id
             join public.class_sections s on s.id = e.section_id
            where s.term_id = (select id from t) and o.verification_id is not null)
      or (v.result is null and v.created_at > now() - interval '14 days')
),
g as (
  select v.*, row_number() over (partition by v.parsed ->> 'program', v.parsed ->> 'level', v.parsed -> 'time' ->> 'timeBlock', v.parsed ->> 'weekly', v.parsed ->> 'mode', (v.result is null) order by v.id desc) as rn
    from v
)
select jsonb_agg(jsonb_build_object(
         'id', g.id, 'user', g.user_id, 'result', g.result, 'source', g.source, 'matched', g.matched_section, 'requested', g.requested_section_ids,
         'p', g.parsed - 'warnings' - 'gates' - 'capturedAt' - 'capturedOn',
         'text', case when g.rn = 1 then g.text end) order by g.id) as j
  from g;
